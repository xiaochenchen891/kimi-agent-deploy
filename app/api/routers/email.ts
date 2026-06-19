import { z } from "zod";
import * as cookie from "cookie";
import { eq } from "drizzle-orm";
import { createRouter, publicQuery } from "../middleware";
import { sendEmailCode } from "../lib/email";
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

// 使用 globalThis 持久化内存验证码存储，避免 Vite 开发模式下模块热重载导致数据丢失
const globalCodeStore = (globalThis as unknown as { __emailCodeStore?: Map<string, CodeRecord> }).__emailCodeStore;
const codeStore = globalCodeStore ?? new Map<string, CodeRecord>();
(globalThis as unknown as { __emailCodeStore?: Map<string, CodeRecord> }).__emailCodeStore = codeStore;

const CODE_TTL_MS = 5 * 60 * 1000;
const SEND_INTERVAL_MS = 60 * 1000;
const MAX_DAILY_SENDS = 10;
const MAX_ATTEMPTS = 5;

function getToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function cleanup(email: string) {
  const record = codeStore.get(email);
  if (record && Date.now() > record.expire) {
    codeStore.delete(email);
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

export const emailRouter = createRouter({
  sendCode: publicQuery
    .input(z.object({ email: z.string().email() }))
    .mutation(async ({ input }) => {
      const { email } = input;
      cleanup(email);

      const now = Date.now();
      const today = getToday();
      const existing = codeStore.get(email);

      if (existing && existing.day === today) {
        if (existing.sentCount >= MAX_DAILY_SENDS) {
          throw new Error("该邮箱今日验证码发送次数已达上限");
        }
        if (now - existing.sentAt < SEND_INTERVAL_MS) {
          throw new Error("发送太频繁，请稍后再试");
        }
      }

      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expire = now + CODE_TTL_MS;
      const sentCount = existing && existing.day === today ? existing.sentCount + 1 : 1;

      codeStore.set(email, {
        code,
        expire,
        attempts: 0,
        sentAt: now,
        sentCount,
        day: today,
      });

      try {
        await sendEmailCode(email, code);
        console.log(`[Email] 验证码已发送到 ${email}`);
        return { success: true, message: "验证码已发送" };
      } catch (error: any) {
        console.error("[Email] 发送失败:", error);
        codeStore.delete(email);
        throw new Error(error?.message || "验证码发送失败");
      }
    }),

  loginWithEmail: publicQuery
    .input(z.object({ email: z.string().email(), code: z.string().length(6) }))
    .mutation(async ({ input, ctx }) => {
      const { email, code } = input;
      cleanup(email);

      const record = codeStore.get(email);
      if (!record) {
        console.warn("[Email] 验证码不存在");
        return { success: false, error: "验证码不存在或已过期" };
      }
      if (Date.now() > record.expire) {
        codeStore.delete(email);
        return { success: false, error: "验证码已过期" };
      }
      if (record.attempts >= MAX_ATTEMPTS) {
        codeStore.delete(email);
        return { success: false, error: "验证码错误次数过多，请重新获取" };
      }
      if (record.code !== code) {
        record.attempts += 1;
        return { success: false, error: "验证码错误" };
      }

      codeStore.delete(email);

      const db = getDb();

      let user = await db.query.users.findFirst({
        where: eq(users.email, email),
      });

      if (!user) {
        await db.insert(users).values({
          email,
          name: email,
          role: "user",
          lastSignInAt: new Date(),
        });
        user = await db.query.users.findFirst({
          where: eq(users.email, email),
        });
      } else {
        await db
          .update(users)
          .set({ lastSignInAt: new Date() })
          .where(eq(users.id, user.id));
      }

      if (!user) {
        console.error("[Email] 用户创建/更新失败");
        return { success: false, error: "用户创建失败" };
      }

      const payload = {
        id: user.id,
        role: user.role,
        email: user.email,
        name: user.name,
        clientId: env.appId,
      };

      const token = await signSessionToken(payload);
      setSessionCookie(ctx.resHeaders, token, ctx.req.headers);

      console.log(`[Email Login] 邮箱 ${email} 登录成功，userId: ${user.id}`);
      return { success: true, message: "登录成功", email };
    }),
});
