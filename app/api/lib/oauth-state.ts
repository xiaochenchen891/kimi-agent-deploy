import * as jose from "jose";
import * as crypto from "crypto";
import * as cookie from "cookie";
import { env } from "./env";

const OAUTH_STATE_COOKIE = "oauth_state";
const STATE_TTL_SECONDS = 5 * 60; // 5 minutes
const JWT_ALG = "HS256";

interface OAuthStatePayload extends jose.JWTPayload {
  nonce: string;
  redirectUri: string;
}

function getSigningSecret(): Uint8Array {
  return new TextEncoder().encode(env.appSecret);
}

export async function createOAuthState(
  redirectUri: string,
): Promise<{ state: string; setCookieHeader: string }> {
  const nonce = crypto.randomBytes(16).toString("hex");

  const token = await new jose.SignJWT({
    nonce,
    redirectUri,
  })
    .setProtectedHeader({ alg: JWT_ALG })
    .setIssuedAt()
    .setExpirationTime(`${STATE_TTL_SECONDS} sec`)
    .sign(getSigningSecret());

  const setCookieHeader = cookie.serialize(OAUTH_STATE_COOKIE, token, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: env.isProduction,
    maxAge: STATE_TTL_SECONDS,
  });

  return { state: nonce, setCookieHeader };
}

export async function verifyOAuthState(
  state: string,
  cookieHeader: string | null | undefined,
): Promise<string | null> {
  if (!state || !cookieHeader) {
    return null;
  }

  const cookies = cookie.parse(cookieHeader);
  const token = cookies[OAUTH_STATE_COOKIE];
  if (!token) {
    return null;
  }

  try {
    const { payload } = await jose.jwtVerify<OAuthStatePayload>(
      token,
      getSigningSecret(),
      {
        algorithms: [JWT_ALG],
      },
    );

    if (payload.nonce !== state) {
      return null;
    }

    return payload.redirectUri;
  } catch {
    return null;
  }
}

export function clearOAuthStateCookie(): string {
  return cookie.serialize(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: env.isProduction,
    maxAge: 0,
  });
}
