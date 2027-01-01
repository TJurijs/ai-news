import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// URL normalizes shorthand/hex IPv4. For IPv6 only consider global unicast,
// excluding transition, documentation, and special-purpose prefixes.
const reserved = new BlockList();
for (const range of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
  "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
]) {
  const [address, bits] = range.split("/");
  reserved.addSubnet(address, Number(bits), isIP(address) === 6 ? "ipv6" : "ipv4");
}

export class UnsafeAddress extends Error {
  constructor() {
    super("Use a public HTTP or HTTPS link without credentials.");
  }
}

function isPublic(address: string) {
  return isIP(address) === 4 ? !reserved.check(address, "ipv4")
    : /^[23][\da-f]{3}:/i.test(address) && !reserved.check(address, "ipv6");
}

export function publicUrl(input: string): URL {
  if (!URL.canParse(input)) throw new UnsafeAddress();
  const url = new URL(input);
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
    (isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(localhost|local|internal|arpa)$/.test(host))) {
    throw new UnsafeAddress();
  }
  return url;
}

/** Connect to the returned literal address and never re-resolve the hostname.
 * The OS resolver has no AbortSignal and may outlast our response budget. */
export async function publicAddress(url: URL): Promise<string> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (!isPublic(host)) throw new UnsafeAddress();
    return host;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      lookup(host, { all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS lookup timeout")), 5000);
      }),
    ]);
    if (!records.length || records.some(({ address }) => !isPublic(address))) throw new UnsafeAddress();
    return (records.find(({ family }) => family === 4) ?? records[0]).address;
  } finally {
    clearTimeout(timer);
  }
}
