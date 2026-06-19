import * as jose from "jose";
import { env } from "../lib/env";

const JWT_ALG = "HS256";

export async function signSessionToken(payload: unknown): Promise<string> {
  const secret = new TextEncoder().encode(env.appSecret);
  return new jose.SignJWT(payload as jose.JWTPayload)
    .setProtectedHeader({ alg: JWT_ALG })
    .setIssuedAt()
    .setExpirationTime("1 year")
    .sign(secret);
}

export async function verifySessionToken(
  token: string,
): Promise<Record<string, unknown> | null> {
  if (!token) {
    console.warn("[session] No token provided for verification.");
    return null;
  }

  try {
    const secret = new TextEncoder().encode(env.appSecret);
    const { payload } = await jose.jwtVerify(token, secret, {
      algorithms: [JWT_ALG],
    });

    // 支持三种登录方式签发的 session：
    // - 短信登录：{ id, role, clientId, ... }
    // - Kimi OAuth：{ unionId, clientId }
    // - 微信登录：{ wechatOpenId, clientId }
    const hasIdentity =
      typeof payload.id === "number" ||
      typeof payload.unionId === "string" ||
      typeof payload.wechatOpenId === "string";

    if (!hasIdentity || typeof payload.clientId !== "string") {
      console.warn("[session] JWT payload 缺少必要身份字段", Object.keys(payload));
      return null;
    }

    return payload as Record<string, unknown>;
  } catch (error) {
    console.warn("[session] JWT verification failed:", error);
    return null;
  }
}
