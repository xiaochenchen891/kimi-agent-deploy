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

  // AI 路由的输入可能很长（价格/成交量数组、市场上下文等）。
  // 对于仍为 query 的过程，把 POST body 转成 GET query 参数；已改为 mutation 的过程直接透传 POST。
  const aiMutationPaths = new Set(["ai.analyzeStockDecision", "ai.generateStockInterpretation"]);
  if (req.method === "POST" && path.startsWith("ai.") && !aiMutationPaths.has(path)) {
    try {
      const body = await req.json();
      url.searchParams.set("input", JSON.stringify(body));
      req = new Request(url.toString(), { method: "GET", headers: req.headers });
    } catch (e) {
      console.error("[trpc] POST->GET conversion failed:", e);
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
