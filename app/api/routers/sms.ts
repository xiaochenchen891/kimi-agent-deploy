import { z } from "zod";
import * as cookie from "cookie";
import { eq } from "drizzle-orm";
import { createRouter, publicQuery } from "../middleware";
import { sendSmsCode } from "../lib/sms";
import { getSessionCookieOptions } from "../lib/cookies";
import { getDb } from "../queries/connection";
import { users } from "@db/schema";
import { signSessionToken } from "../kimi/session";
import { Session } from "@contracts/constants";
import { env } from "../lib/env";

// 内存验证码存储（单实例足够；多实例部署时可替换为 Redis）
type CodeRecord = {
  code: string;
  expire: number;
  attempts: number;
  sentAt: number;
  sentCount: number;
  day: string; // YYYY-MM-DD
};

const codeStore = new Map<string, CodeRecord>();

const CODE_TTL_MS = 5 * 60 * 1000;
const SEND_INTERVAL_MS = 60 * 1000;
const MAX_DAILY_SENDS = 10;
const MAX_ATTEMPTS = 5;

function getToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function cleanup(phone: string) {
  const record = codeStore.get(phone);
  if (record && Date.now() > record.expire) {
    codeStore.delete(phone);
  }
}

function setSessionCookie(resHeaders: Headers, token: string, reqHeaders: Headers) {
  const opts = getSessionCookieOptions(reqHeaders);
  resHeaders.append(
    "set-cookie",
    cookie.serialize(Session.cookieName, token, {
      httpOnly: opts.httpOnly,
      path: opts.path,
      sameSite: opts.sameSite,
      secure: opts.secure,
      // 不设置 maxAge，使用浏览器会话 cookie，关闭浏览器后需重新登录
    } as cookie.SerializeOptions),
  );
}

export const smsRouter = createRouter({
  sendCode: publicQuery
    .input(z.object({ phone: z.string().regex(/^1[3-9]\d{9}$/) }))
    .mutation(async ({ input }) => {
      const phone = input.phone;
      cleanup(phone);

      const now = Date.now();
      const today = getToday();
      const existing = codeStore.get(phone);

      if (existing && existing.day === today) {
        if (existing.sentCount >= MAX_DAILY_SENDS) {
          throw new Error("该手机号今日验证码发送次数已达上限");
        }
        if (now - existing.sentAt < SEND_INTERVAL_MS) {
          throw new Error("发送太频繁，请稍后再试");
        }
      }

      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expire = now + CODE_TTL_MS;
      const sentCount = existing && existing.day === today ? existing.sentCount + 1 : 1;

      codeStore.set(phone, {
        code,
        expire,
        attempts: 0,
        sentAt: now,
        sentCount,
        day: today,
      });

      try {
        await sendSmsCode(phone, code);
        console.log(`[SMS] 验证码已发送到 ${phone}`);
        return { success: true, message: "验证码已发送" };
      } catch (error: any) {
        console.error("[SMS] 发送失败:", error);
        codeStore.delete(phone);
        throw new Error(error?.message || "短信发送失败");
      }
    }),

  loginWithSms: publicQuery
    .input(z.object({ phone: z.string().regex(/^1[3-9]\d{9}$/), code: z.string().length(6) }))
    .mutation(async ({ input, ctx }) => {
      const { phone, code } = input;
      cleanup(phone);

      const record = codeStore.get(phone);
      if (!record) {
        console.warn("[SMS] 验证码不存在");
        return { success: false, error: "验证码不存在或已过期" };
      }
      if (Date.now() > record.expire) {
        codeStore.delete(phone);
        return { success: false, error: "验证码已过期" };
      }
      if (record.attempts >= MAX_ATTEMPTS) {
        codeStore.delete(phone);
        return { success: false, error: "验证码错误次数过多，请重新获取" };
      }
      if (record.code !== code) {
        record.attempts += 1;
        return { success: false, error: "验证码错误" };
      }

      codeStore.delete(phone);

      const db = getDb();

      let user = await db.query.users.findFirst({
        where: eq(users.phone, phone),
      });

      if (!user) {
        await db.insert(users).values({
          phone,
          name: phone,
          role: "user",
          lastSignInAt: new Date(),
        });
        user = await db.query.users.findFirst({
          where: eq(users.phone, phone),
        });
      } else {
        await db
          .update(users)
          .set({ lastSignInAt: new Date() })
          .where(eq(users.id, user.id));
      }

      if (!user) {
        console.error("[SMS] 用户创建/更新失败");
        return { success: false, error: "用户创建失败" };
      }

      const payload = {
        id: user.id,
        role: user.role,
        phone: user.phone,
        name: user.name,
        clientId: env.appId,
      };

      const token = await signSessionToken(payload);
      setSessionCookie(ctx.resHeaders, token, ctx.req.headers);

      console.log(`[SMS Login] 手机号 ${phone} 登录成功，userId: ${user.id}`);
      return { success: true, message: "登录成功", phone };
    }),

});
