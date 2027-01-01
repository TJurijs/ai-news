import { NextResponse, type NextRequest } from "next/server";

// These endpoints control a local ChatGPT account, Outlook and the user's files.
// Keep them off the LAN and reject requests initiated by unrelated web pages.
export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
    || (origin && origin !== `http://${host}` && origin !== `https://${host}`)
    || (site && site !== "same-origin" && site !== "none")) {
    return NextResponse.json({ error: "Open the newsletter app on localhost." }, { status: 403 });
  }
  if (["PUT", "POST", "PATCH"].includes(request.method)
    && request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request." }, { status: 415 });
  }
  const response = NextResponse.next();
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
export const config = { matcher: "/api/:path*" };
