import type { CookieOptions } from "hono/utils/cookie";

function isLocalhost(headers: Headers): boolean {
  const host = headers.get("host") || "";
  return host.startsWith("localhost:") || host.startsWith("127.0.0.1:");
}

function isHttps(headers: Headers): boolean {
  const protocol = headers.get("x-forwarded-proto");
  if (protocol) {
    return protocol === "https";
  }
  return false;
}

export function getSessionCookieOptions(headers: Headers): CookieOptions {
  const localhost = isLocalhost(headers);
  const https = isHttps(headers);
  const secure = localhost || https;

  return {
    httpOnly: true,
    path: "/",
    // SameSite=None 必须配合 Secure，否则浏览器会拒绝；非 HTTPS 时使用 Lax
    sameSite: secure ? "None" : "Lax",
    secure,
  };
}
