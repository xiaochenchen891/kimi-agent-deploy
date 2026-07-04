/**
 * 单次 walk-forward 变体测试，接受 JSON 覆盖参数。
 * 用法：npx tsx scripts/walkforward-variant.ts <label> '<json overrides>'
 */

import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = path.resolve(".cache/tushare/market");

function readMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  for (const [ticker, name] of raw.names || []) names.set(String(ticker), String(name));
  for (const [ticker, industry] of raw.industries || []) industries.set(String(ticker), String(industry));
  return { names, industries };
}

function getDates(s: string, e: string) {
  return fs
    .readdirSync(CACHE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""))
    .filter((d) => d >= s && d <= e)
    .sort();
}

function shift3(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(4, 6));
  const d = Number(dateStr.slice(6, 8));
  const date = new Date(y, m - 1, d);
  date.setMonth(date.getMonth() - 3);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

async function main() {
  const label = process.argv[2] || "base";
  const overrides = process.argv[3] ? JSON.parse(process.argv[3]) : {};
  const start = process.argv[4] || "20250101";
  const end = process.argv[5] || "20251231";

  const tradeDates = getDates(shift3(start), end);
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readMaps();

  const cfg: ScreenerConfig = {
    tradeDate: tradeDates[0],
    universeSize: 300,
    topCount: 10,
    minSlopeAngle: 40,
    lookbackDays: 20,
    minVolumeExpansion: 1.5,
    minBodySize: 2,
    min10DayReturn: 30,
    max10DayReturn: 80,
    minTrendScore: 60,
    stopLossPct: -5,
    takeProfitPct: 0,
    weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    backtestDays: 240,
    entryMode: "breakout",
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
    excludeSt: true,
    minPrice: 5,
    excludeLimitUp: false,
    exitMode: "nextOpen",
    minCloseToHighRatio: 0.999,
    minTotalScore: 75,
    minIndustryRankPct: 40,
    minMarketAdvancerRatio: 0.35,
    minAmount: 100000000,
    maxEntryGapPct: 3,
    ...overrides,
  };

  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates.filter((d) => d >= start && d <= end));
  const openRets = result.signals.map((s) => s.openReturn);
  const n = openRets.length;
  const days = tradeDates.filter((d) => d >= start && d <= end).length;

  const win = n ? (openRets.filter((r) => r > 0).length / n) * 100 : 0;
  const avgRet = n ? avg(openRets) : 0;
  const maxDd = n ? Math.min(...openRets) : 0;

  console.log(`${label}\t${n}\t${(n / days).toFixed(2)}\t${win.toFixed(1)}%\t${avgRet.toFixed(2)}%\t${maxDd.toFixed(2)}%`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
