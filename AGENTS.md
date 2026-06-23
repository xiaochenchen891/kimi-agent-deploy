# AGENTS.md — Repo guidance for AI coding agents (focus: "kimi")

Purpose
- Short, actionable guidance to help AI coding agents work productively in this repository, with pointers to the `kimi`-related code and common workflows.

Quick links
- Backend API and routes: [app/api](app/api)
- Kimi helpers: [app/api/kimi](app/api/kimi)
- Frontend pages: [app/src/pages](app/src/pages)
- Config (sentiment / market stress / market data): [app/api/lib/config](app/api/lib/config)
- Frontend risk config: [app/src/lib/config](app/src/lib/config)
- Build & checks: [package.json](app/package.json)
- TypeScript config: [app/tsconfig.app.json](app/tsconfig.app.json)

Essential commands (run in `/root/kimi-agent-deploy/app`)
```bash
npm ci        # install deps
npm run check # run TypeScript build/check
npm run build # build server + frontend
npm run dev   # run vite for frontend
npm run test  # run vitest (includes api/**/*.test.ts and src/**/*.test.ts)
```

What "kimi" refers to here
- The repo contains an API subfolder at [app/api/kimi](app/api/kimi) with authentication/session helpers; agents should inspect that folder when asked about "kimi" features.

Agent rules (keep it minimal & safe)
- Small, surgical changes only: avoid large file moves or API redesigns without explicit user approval.
- Prefer modifying files under `app/` only unless asked otherwise.
- Preserve coding style and existing patterns (trpc-like `createRouter`/`publicQuery`, drizzle DB usage, etc.).
- Always run `npm run check` after edits and report any new TypeScript errors.
- When adding or changing API routes, update corresponding frontend imports in `app/src/pages`.

Environment notes
- Some runtime features require secrets/envs (e.g. `TUSHARE_TOKEN`). Do not add secrets in files; document missing envs instead.
- AI-driven investment advice defaults to **Kimi/Moonshot** via `KIMI_API_KEY` (and optionally `KIMI_BASE_URL` / `KIMI_MODEL`). It also accepts `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` for any OpenAI-compatible provider. If no key is set, the app falls back to a "暂无法生成 AI 建议" message.
- Focus sector keywords for A-share market sentiment can be configured via `FOCUS_SECTOR_KEYWORDS` (comma-separated, e.g. `AI,CPO,光模块,算力`). See `.env.example`.
- Sentiment lexicon, market-stress thresholds, market-score rules, and US concept leaders are centralized under [app/api/lib/config](app/api/lib/config). Update them there rather than in the analyzer/router files.
- Message/social sentiment (research reports, org surveys, dragon list, Eastmoney/Sina/Xueqiu/Tonghuashun forums, and SearXNG aggregation) is aggregated in [app/api/lib/social-scraper.ts](app/api/lib/social-scraper.ts); source URLs and optional Cookie are configured in [app/api/lib/config/data-source-config.ts](app/api/lib/config/data-source-config.ts), and scoring weights are in [app/api/lib/config/sentiment-config.ts](app/api/lib/config/sentiment-config.ts).
- SearXNG is managed by [docker-compose.yml](docker-compose.yml) as the `searxng` service; the app container accesses it via `http://searxng:8080`.
- Frontend risk thresholds (max total position %, stop-loss ratio) are centralized under [app/src/lib/config](app/src/lib/config).
- The server bundling uses esbuild with `api/boot.ts` as an entry (see [app/package.json](app/package.json)).
- Production Docker deployment (see [docker-compose.yml](docker-compose.yml)) uses the local `mysql` service for the app database; the external `DATABASE_URL` from `.env` is overridden inside the `app` service container.

If uncertain
- Ask the user before refactoring; show a short plan with affected files.
- Link to this doc in PR descriptions when making changes that affect multiple areas.

Last updated: 2026-06-18
