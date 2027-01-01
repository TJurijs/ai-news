import { createServer, get } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { once } from "node:events";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { publicAddress, publicUrl } from "./network";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

/** Keep one Chromium process across hot reloads and simultaneous requests.
 * Each publisher gets an isolated, short-lived context without saved logins. */
const shared = globalThis as typeof globalThis & { __newsBrowser?: Promise<Browser> };
function getBrowser() {
  if (!shared.__newsBrowser) {
    shared.__newsBrowser = chromium.launch({ headless: true, timeout: 10000 }).then((browser) => {
      browser.once("disconnected", () => { shared.__newsBrowser = undefined; });
      return browser;
    }).catch((error) => {
      shared.__newsBrowser = undefined;
      throw error;
    });
  }
  return shared.__newsBrowser;
}

const BLOCKED_HOSTS =
  /doubleclick|googletagmanager|google-analytics|googlesyndication|scorecardresearch|taboola|outbrain|adsystem|amazon-adsystem|criteo|quantserve|hotjar|segment\.(io|com)/i;

/**
 * Playwright route handlers can miss redirects. Pin each browser connection
 * at the socket boundary instead, including redirects and page subresources.
 * Local to one article, public web ports only. TLS stays end to end.
 */
async function articleNetwork() {
  const sockets = new Set<Socket>();
  const server = createServer(async (req, res) => {
    try {
      const url = publicUrl(req.url ?? "");
      if (url.protocol !== "http:" || req.method !== "GET") throw new Error();
      const address = await publicAddress(url);
      if (res.destroyed) return;
      const upstream = get({
        hostname: address, path: url.pathname + url.search, agent: false,
        headers: { Host: url.host, "User-Agent": UA, Accept: req.headers.accept ?? "*/*" },
      }, (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.on("error", () => res.destroy()).pipe(res);
      });
      upstream.on("error", () => res.destroy());
      res.on("close", () => upstream.destroy());
    } catch {
      res.writeHead(403).end();
    }
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setTimeout(30000, () => socket.destroy());
  });
  server.on("connect", async (req, client, head) => {
    try {
      if (!req.url?.endsWith(":443")) throw new Error();
      const url = publicUrl("https://" + req.url);
      const host = await publicAddress(url);
      if (client.destroyed) return;
      const upstream = connect({ host, port: 443 }, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.pipe(client).pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      upstream.on("close", () => client.destroy());
      client.on("close", () => upstream.destroy());
    } catch {
      client.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    proxy: { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, bypass: "<-loopback>" },
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

export async function getContext(): Promise<BrowserContext> {
  const browser = await getBrowser();
  const network = await articleNetwork();
  try {
    const context = await browser.newContext({
      proxy: network.proxy,
      userAgent: UA,
      viewport: { width: 1280, height: 900 },
      locale: "en-US",
      timezoneId: "Europe/Riga",
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    context.once("close", network.close);
    await context.route("**/*", (route) => {
      const req = route.request();
      if (["font", "media", "websocket"].includes(req.resourceType()) || BLOCKED_HOSTS.test(req.url())) {
        return route.abort();
      }
      try { publicUrl(req.url()); } catch { return route.abort(); }
      return route.continue();
    });
    return context;
  } catch (error) {
    network.close();
    throw error;
  }
}

export async function closeBrowser(): Promise<void> {
  await (await shared.__newsBrowser)?.close().catch(() => {});
}
