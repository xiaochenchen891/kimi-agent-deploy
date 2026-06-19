import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { env } from "./lib/env";
import { getSessionCookieOptions } from "./lib/cookies";
import { Session } from "@contracts/constants";
import {
  createOAuthState,
  verifyOAuthState,
  clearOAuthStateCookie,
} from "./lib/oauth-state";
import { signSessionToken } from "./kimi/session";
import { upsertWechatUser } from "./queries/users";

// WeChat OAuth2 flow for web application QR code login
// Docs: https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html

/**
 * Step 2: Handle the callback from WeChat
 * Exchange code for access_token, then get user info
 */
export function createWechatCallbackHandler() {
  return async (c: Context) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const error = c.req.query("error");

    if (error) {
      console.error("[WeChat] User denied auth:", error);
      return c.redirect("/?error=wechat_denied", 302);
    }

    if (!code) {
      return c.json({ error: "Missing authorization code from WeChat" }, 400);
    }

    if (!state) {
      return c.json({ error: "Missing state parameter" }, 400);
    }

    const redirectUri = await verifyOAuthState(
      state,
      c.req.raw.headers.get("cookie"),
    );
    if (!redirectUri) {
      console.warn("[WeChat] Invalid or expired state");
      return c.json({ error: "Invalid or expired state" }, 403);
    }

    // Clear the OAuth state cookie after successful verification.
    c.res.headers.append("set-cookie", clearOAuthStateCookie());

    try {
      // 2a. Exchange code for access_token
      const tokenRes = await fetch(
        `https://api.weixin.qq.com/sns/oauth2/access_token?` +
          `appid=${env.wechatAppId}&secret=${env.wechatAppSecret}&code=${code}&grant_type=authorization_code`
      );
      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        openid?: string;
        unionid?: string;
        expires_in?: number;
        errcode?: number;
        errmsg?: string;
      };

      if (tokenData.errcode) {
        console.error("[WeChat] Token exchange failed:", tokenData);
        return c.json(
          { error: `WeChat API error: ${tokenData.errmsg}` },
          400
        );
      }

      if (!tokenData.access_token || !tokenData.openid) {
        return c.json({ error: "Failed to get access_token from WeChat" }, 400);
      }

      // 2b. Get user info
      const userRes = await fetch(
        `https://api.weixin.qq.com/sns/userinfo?access_token=${tokenData.access_token}&openid=${tokenData.openid}`
      );
      const userInfo = (await userRes.json()) as {
        openid?: string;
        nickname?: string;
        headimgurl?: string;
        unionid?: string;
        errcode?: number;
        errmsg?: string;
      };

      if (userInfo.errcode) {
        console.error("[WeChat] User info fetch failed:", userInfo);
        return c.json(
          { error: `WeChat API error: ${userInfo.errmsg}` },
          400
        );
      }

      const openId = userInfo.openid || tokenData.openid;
      const nickname = userInfo.nickname || "微信用户";
      const avatar = userInfo.headimgurl || "";

      // 2c. Upsert user in database
      await upsertWechatUser({
        wechatOpenId: openId,
        name: nickname,
        avatar: avatar,
      });

      // 2d. Issue our own session JWT
      const token = await signSessionToken({
        wechatOpenId: openId,
        clientId: env.appId,
      });

      const cookieOpts = getSessionCookieOptions(c.req.raw.headers);
      setCookie(c, Session.cookieName, token, {
        ...cookieOpts,
        maxAge: Session.maxAgeMs / 1000,
      });

      return c.redirect("/", 302);
    } catch (err) {
      console.error("[WeChat] Callback error:", err);
      return c.json({ error: "WeChat login failed" }, 500);
    }
  };
}

/**
 * Get WeChat auth URL for frontend (includes CSRF state)
 */
export function createWechatAuthUrlHandler() {
  return async (c: Context) => {
    if (!env.wechatAppId) {
      return c.json({ error: "WeChat login is not configured" }, 503);
    }

    const redirectUri =
      c.req.query("redirect_uri") ||
      `${c.req.header("origin") || env.wechatRedirectUri}/api/wechat/callback`;
    const encodedRedirectUri = encodeURIComponent(redirectUri);

    const { state, setCookieHeader } = await createOAuthState(redirectUri);

    const url =
      `https://open.weixin.qq.com/connect/qrconnect?` +
      `appid=${env.wechatAppId}&redirect_uri=${encodedRedirectUri}&response_type=code&scope=snsapi_login&state=${state}#wechat_redirect`;

    c.res.headers.append("set-cookie", setCookieHeader);
    return c.json({ url, state });
  };
}
