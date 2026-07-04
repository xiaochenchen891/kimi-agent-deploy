/**
 * 按当前默认参数跑 walk-forward，统计信号数量、胜率、日均信号等。
 */

import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = path.resolve(".cache/tushare/market");

function readStockBasicMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  for (const [ticker, name] of raw.names || []) names.set(String(ticker), String(name));
  for (const [ticker, industry] of raw.industries || []) industries.set(String(ticker), String(industry));
  return { names, industries };
}

function getCachedTradeDates(startDate: string, endDate: string): string[] {
  return fs
    .readdirSync(CACHE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""))
    .filter((d) => d >= startDate && d <= endDate)
    .sort();
}

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function shiftDateBack3Months(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(4, 6));
  const d = Number(dateStr.slice(6, 8));
  const date = new Date(y, m - 1, d);
  date.setMonth(date.getMonth() - 3);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

async function run(startDate: string, endDate: string, label: string, excludeLimitUp: boolean) {
  const loadStart = shiftDateBack3Months(startDate); // 留够历史
  const tradeDates = getCachedTradeDates(loadStart, endDate);
  if (tradeDates.length === 0) {
    console.log("无缓存数据");
    return;
  }
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();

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
    excludeLimitUp,
    exitMode: "nextOpen",
    minCloseToHighRatio: 0.999,
    minTotalScore: 75,
    minIndustryRankPct: 40,
    minMarketAdvancerRatio: 0.35,
    minAmount: 100000000,
    maxEntryGapPct: 3,
  };

  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates.filter((d) => d >= startDate && d <= endDate));

  const openRets = result.signals.map((s) => s.openReturn);
  const closeRets = result.signals.map((s) => s.closeReturn);
  const n = result.signals.length;
  const winOpen = openRets.filter((r) => r > 0).length / n * 100;
  const winClose = closeRets.filter((r) => r > 0).length / n * 100;
  const avgOpen = avg(openRets);
  const avgClose = avg(closeRets);
  const maxDd = Math.min(...openRets);
  const tradingDays = tradeDates.filter((d) => d >= startDate && d <= endDate).length;

  console.log(`\n=== ${label} ===`);
  console.log(`区间交易日: ${tradingDays}`);
  console.log(`总信号数: ${n}`);
  console.log(`平均每天信号: ${(n / tradingDays).toFixed(2)}`);
  console.log(`胜率(开盘): ${winOpen.toFixed(1)}%`);
  console.log(`胜率(收盘): ${winClose.toFixed(1)}%`);
  console.log(`平均收益(开盘): ${avgOpen.toFixed(2)}%`);
  console.log(`平均收益(收盘): ${avgClose.toFixed(2)}%`);
  console.log(`最大单笔回撤: ${maxDd.toFixed(2)}%`);
}

async function main() {
  const start = process.argv[2] || "20250101";
  const end = process.argv[3] || "20251231";
  await run(start, end, "当前默认参数（excludeLimitUp=false，但 maxEntryGapPct≤3%）", false);
  await run(start, end, "额外剔除涨停/买不到（excludeLimitUp=true）", true);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
