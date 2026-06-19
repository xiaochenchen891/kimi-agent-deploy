import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import * as jose from "jose";
import * as cookie from "cookie";
import { env } from "../lib/env";
import { getSessionCookieOptions } from "../lib/cookies";
import { Session, Paths } from "@contracts/constants";
import { Errors } from "@contracts/errors";
import {
  createOAuthState,
  verifyOAuthState,
  clearOAuthStateCookie,
} from "../lib/oauth-state";
import { signSessionToken, verifySessionToken } from "./session";
import { users as kimiUsers } from "./platform";
import {
  findUserByUnionId,
  findUserByWechatOpenId,
  upsertUser,
} from "../queries/users";
import { getDb } from "../queries/connection";
import { users } from "@db/schema";
import { eq } from "drizzle-orm";
import type { TokenResponse } from "./types";

async function exchangeAuthCode(
  code: string,
  redirectUri: string,
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: env.appId,
    redirect_uri: redirectUri,
    client_secret: env.appSecret,
  });

  const resp = await fetch(`${env.kimiAuthUrl}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Token exchange failed (${resp.status}): ${text}`);
  }

  return resp.json() as Promise<TokenResponse>;
}

function getJwks() {
  const url = `${env.kimiAuthUrl}/api/.well-known/jwks.json`;
  return jose.createRemoteJWKSet(new URL(url));
}

async function verifyAccessToken(
  accessToken: string,
): Promise<{ userId: string; clientId: string }> {
  const { payload } = await jose.jwtVerify(accessToken, getJwks());
  const userId = payload.user_id as string;
  const clientId = payload.client_id as string;
  if (!userId) {
    throw new Error("user_id missing from access token");
  }
  return { userId, clientId };
}

export async function authenticateRequest(headers: Headers) {
  const cookies = cookie.parse(headers.get("cookie") || "");
  const token = cookies[Session.cookieName];

  if (!token) {
    console.warn("[auth] No session cookie found in request.");
    throw Errors.forbidden("Invalid authentication token.");
  }

  const claim = await verifySessionToken(token);
  if (!claim) {
    console.warn("[auth] Invalid or expired token detected.");
    throw Errors.forbidden("Invalid authentication token. Please login again.");
  }

  // 支持 SMS 登录 + 原来的微信/Kimi 登录
  let user = null;
  if (typeof claim.id === "number") {
    // SMS 用户：按 id 重新查询，确保拿到完整、最新的用户数据
    user = await getDb().query.users.findFirst({
      where: eq(users.id, claim.id),
    });
  } else if (typeof claim.unionId === "string") {
    user = await findUserByUnionId(claim.unionId);
  } else if (typeof claim.wechatOpenId === "string") {
    user = await findUserByWechatOpenId(claim.wechatOpenId);
  }

  if (!user) {
    throw Errors.forbidden("User not found. Please re-login.");
  }

  return user;
}

export function createOAuthCallbackHandler() {
  return async (c: Context) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const error = c.req.query("error");
    const errorDescription = c.req.query("error_description");

    if (error) {
      if (error === "access_denied") {
        return c.redirect("/", 302);
      }
      return c.json(
        { error, error_description: errorDescription },
        400,
      );
    }

    if (!code || !state) {
      return c.json({ error: "code and state are required" }, 400);
    }

    try {
      const redirectUri = await verifyOAuthState(
        state,
        c.req.raw.headers.get("cookie"),
      );
      if (!redirectUri) {
        console.warn("[OAuth] Invalid or expired state");
        return c.json({ error: "Invalid or expired state" }, 403);
      }

      // Clear the OAuth state cookie after successful verification.
      c.res.headers.append("set-cookie", clearOAuthStateCookie());

      const tokenResp = await exchangeAuthCode(code, redirectUri);
      const { userId } = await verifyAccessToken(tokenResp.access_token);
      const userProfile = await kimiUsers.getProfile(tokenResp.access_token);
      if (!userProfile) {
        throw new Error("Failed to fetch user profile from Kimi Open");
      }

      await upsertUser({
        unionId: userId,
        name: userProfile.name,
        avatar: userProfile.avatar_url,
        lastSignInAt: new Date(),
      });

      const token = await signSessionToken({
        unionId: userId,
        clientId: env.appId,
      });

      const cookieOpts = getSessionCookieOptions(c.req.raw.headers);
      setCookie(c, Session.cookieName, token, {
        ...cookieOpts,
        // 不设置 maxAge，使用浏览器会话 cookie，关闭浏览器后需重新登录
      });

      return c.redirect("/", 302);
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      return c.json({ error: "OAuth callback failed" }, 500);
    }
  };
}

export function createKimiAuthUrlHandler() {
  return async (c: Context) => {
    const redirectUri =
      c.req.query("redirect_uri") ||
      `${new URL(c.req.url).origin}${Paths.oauthCallback}`;

    if (!env.appId || !env.appSecret) {
      return c.json({ error: "OAuth is not configured" }, 503);
    }

    const { state, setCookieHeader } = await createOAuthState(redirectUri);
    const authorizeUrl = new URL(`${env.kimiAuthUrl}/api/oauth/authorize`);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("client_id", env.appId);
    authorizeUrl.searchParams.set("redirect_uri", redirectUri);
    authorizeUrl.searchParams.set("state", state);

    c.res.headers.append("set-cookie", setCookieHeader);
    return c.json({ url: authorizeUrl.toString(), state });
  };
}

export { exchangeAuthCode, verifyAccessToken };