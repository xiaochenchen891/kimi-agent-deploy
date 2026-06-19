import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink, httpLink, splitLink } from "@trpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import superjson from "superjson";
import type { AppRouter } from "../../api/router";
import type { ReactNode } from "react";

export const trpc = createTRPCReact<AppRouter>();

const sharedFetch: typeof fetch = async (input, init) => {
  const isAi = typeof input === "string"
    ? input.includes("/api/trpc/ai.")
    : input instanceof URL
    ? input.toString().includes("/api/trpc/ai.")
    : input.url.includes("/api/trpc/ai.");

  const method = init?.method ?? "GET";
  if (isAi) {
    console.log(`[trpc-client] -> ${method} ${typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url}`);
  }

  const res = await globalThis.fetch(input, {
    ...(init ?? {}),
    credentials: "include",
  });

  if (isAi) {
    console.log(`[trpc-client] <- ${method} status=${res.status} ok=${res.ok}`);
  }
  return res;
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 30 * 1000,
    },
  },
});
const trpcClient = trpc.createClient({
  links: [
    splitLink({
      condition(op) {
        // AI 路由的输入可能很长（价格/成交量数组、市场上下文等），
        // 用 POST 发送避免 GET URL 过长导致 414 / Failed to fetch。
        return op.path.startsWith("ai.");
      },
      true: httpLink({
        url: "/api/trpc",
        transformer: superjson,
        methodOverride: "POST",
        fetch: sharedFetch,
      }),
      false: httpBatchLink({
        url: "/api/trpc",
        transformer: superjson,
        fetch: sharedFetch,
      }),
    }),
  ],
});

export function TRPCProvider({ children }: { children: ReactNode }) {
  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </trpc.Provider>
  );
}
