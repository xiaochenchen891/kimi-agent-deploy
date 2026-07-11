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

const app = new Hono<{ Bindings: HttpBindings }>();

function getProcedureType(router: any, path: string): "query" | "mutation" | "subscription" | null {
  const parts = path.split(".");
  let current = router;
  for (const part of parts) {
    if (!current) return null;
    if (current._def?.record?.[part]) {
      current = current._def.record[part];
    } else if (current[part]) {
      current = current[part];
    } else {
      return null;
    }
  }
  return current?._def?.type ?? null;
}

// 简单滑动窗口限流：每个 IP 对 AI 批量决策最多 1 次 / 30 秒，防止旧客户端或异常刷新造成请求风暴
const aiRateLimitWindowMs = 30 * 1000;
const aiRateLimitMap = new Map<string, number>();

function getClientIp(c: any): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return c.env?.incoming?.socket?.remoteAddress ?? "unknown";
}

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
    } catch (e) {
      bodyPreview = "<failed-to-read-body>";
    }
  }

  // AI 批量决策限流
  if (path === "ai.analyzeStockDecisions") {
    const ip = getClientIp(c);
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
app.post("/api/jobs/optimize-breakout-setup", async (c) => {
  const token = c.req.header("x-job-token");
  if (token !== process.env.JOB_TOKEN) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  try {
    const { runOptimizeBreakoutSetupJob } = await import("./jobs/optimize-breakout-setup");
    await runOptimizeBreakoutSetupJob();
    return c.json({ ok: true });
  } catch (e: any) {
    console.error("[job] 手动触发优化任务失败:", e);
    return c.json({ error: e.message }, 500);
  }
});

app.post("/api/jobs/reconcile-strategy-outcomes", async (c) => {
  const token = c.req.header("x-job-token");
  if (token !== process.env.JOB_TOKEN) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  try {
    const { runReconcileStrategyOutcomesJob } = await import("./jobs/reconcile-strategy-outcomes");
    await runReconcileStrategyOutcomesJob();
    return c.json({ ok: true });
  } catch (e: any) {
    console.error("[job] 手动触发核对任务失败:", e);
    return c.json({ error: e.message }, 500);
  }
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

  // 启动收盘后参数优化定时任务
  const { startScheduler } = await import("./lib/scheduler");
  startScheduler();
}
