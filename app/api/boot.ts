import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import {
  createOAuthCallbackHandler,
  createKimiAuthUrlHandler,
} from "./kimi/auth";
import { createWechatCallbackHandler, createWechatAuthUrlHandler } from "./wechat-auth";
import { Paths } from "@contracts/constants";
import { getClientIp } from "./lib/client-ip";

const app = new Hono<{ Bindings: HttpBindings }>();

function getProcedureType(router: unknown, path: string): "query" | "mutation" | "subscription" | null {
  const parts = path.split(".");
  let current = router;
  for (const part of parts) {
    if (!current || typeof current !== "object") return null;
    const record = (current as { _def?: { record?: Record<string, unknown> } })._def?.record;
    if (record?.[part]) {
      current = record[part];
    } else if ((current as Record<string, unknown>)[part]) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  return (current as { _def?: { type?: "query" | "mutation" | "subscription" } })._def?.type ?? null;
}

// 简单滑动窗口限流：每个 IP 对 AI 批量决策最多 1 次 / 30 秒，防止旧客户端或异常刷新造成请求风暴
const aiRateLimitWindowMs = 30 * 1000;
const aiRateLimitMap = new Map<string, number>();

function checkAiRateLimit(ip: string): boolean {
  const now = Date.now();
  const last = aiRateLimitMap.get(ip) ?? 0;
  if (now - last < aiRateLimitWindowMs) return false;
  aiRateLimitMap.set(ip, now);
  return true;
}

app.use(bodyLimit({ maxSize: 50 * 1024 * 1024 }));
app.get(Paths.oauthCallback, createOAuthCallbackHandler());
app.get("/api/kimi/auth-url", createKimiAuthUrlHandler());
app.get("/api/wechat/callback", createWechatCallbackHandler());
app.get("/api/wechat/auth-url", createWechatAuthUrlHandler());
app.use("/api/trpc/*", async (c) => {
  let req = c.req.raw;
  const url = new URL(req.url);
  const path = url.pathname.replace("/api/trpc/", "").replace("/api/trpc", "");
  const isAi = path.startsWith("ai.");
  const start = Date.now();

  // 记录 AI 路由 POST body 预览，用于排查 431 / Failed to fetch / 空响应
  let bodyPreview = "";
  if (isAi && req.method === "POST") {
    try {
      const cloned = req.clone();
      const text = await cloned.text();
      bodyPreview = text.length > 800 ? `${text.slice(0, 800)}...(len=${text.length})` : text;
    } catch {
      bodyPreview = "<failed-to-read-body>";
    }
  }

  // AI 批量决策限流
  if (path === "ai.analyzeStockDecisions") {
    const ip = getClientIp(c.req.raw, c.env?.incoming?.socket?.remoteAddress);
    if (!checkAiRateLimit(ip)) {
      console.log(`[trpc] rate limited ai.analyzeStockDecisions ip=${ip}`);
      return c.json(
        {
          error: {
            json: {
              message: "Too many requests, please wait",
              code: -32029,
              data: { code: "TOO_MANY_REQUESTS", httpStatus: 429, path },
            },
          },
        },
        429
      );
    }
  }

  // AI 路由输入可能很长。对于 query 过程，客户端用 POST 发送大 body 避免 URL 过长，
  // 服务端需要把 POST body 转成 GET query 参数；mutation 过程直接透传 POST。
  if (req.method === "POST" && isAi) {
    const type = getProcedureType(appRouter, path);
    if (type === "query") {
      try {
        const body = await req.json();
        url.searchParams.set("input", JSON.stringify(body));
        req = new Request(url.toString(), { method: "GET", headers: req.headers });
      } catch (e) {
        console.error("[trpc] POST->GET conversion failed:", e);
      }
    }
  }

  try {
    const res = await fetchRequestHandler({
      endpoint: "/api/trpc",
      req,
      router: appRouter,
      createContext,
    });
    const duration = Date.now() - start;

    if (isAi) {
      try {
        const cloned = res.clone();
        const text = await cloned.text();
        console.log(
          `[trpc] ${req.method} ${path} -> ${res.status} in ${duration}ms | bodyPreview=${bodyPreview.slice(0, 200)} | response=${text.slice(0, 1200)}`
        );
      } catch (e) {
        console.log(`[trpc] ${req.method} ${path} -> ${res.status} in ${duration}ms (response logging failed: ${(e as Error).message})`);
      }
    } else {
      console.log(`[trpc] ${req.method} ${path} -> ${res.status} in ${duration}ms`);
    }

    return res;
  } catch (e) {
    const duration = Date.now() - start;
    console.error(`[trpc] ${req.method} ${path} crashed in ${duration}ms`, e);
    return c.json({ error: "Internal Server Error" }, 500);
  }
});
app.post("/api/log-error", async (c) => {
  try {
    const body = await c.req.json();
    console.error("[frontend-error]", JSON.stringify(body));
  } catch (e) {
    console.error("[frontend-error] failed to parse body", e);
  }
  return c.json({ ok: true });
});
app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });

}
