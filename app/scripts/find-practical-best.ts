import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, fetchStockBasicMaps, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig, WalkForwardSignal, MarketBar } from "../api/lib/momentum-pullback/types";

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

function avg(arr: number[]) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function isLimitUpBar(bar: MarketBar, prevClose: number): boolean {
  if (!prevClose) return false;
  return bar.close >= prevClose * 1.098 && bar.close >= bar.high * 0.999;
}

function stats(returns: number[]) {
  if (returns.length === 0) return { count: 0, winRate: 0, avg: 0, median: 0, max: 0, min: 0, pf: 0 };
  const sorted = [...returns].sort((a, b) => a - b);
  const wins = returns.filter((r) => r > 0);
  const positives = wins.reduce((a, b) => a + b, 0);
  const negatives = returns.filter((r) => r <= 0).reduce((a, b) => a + b, 0);
  return {
    count: returns.length,
    winRate: (wins.length / returns.length) * 100,
    avg: avg(returns),
    median: sorted[Math.floor(sorted.length / 2)],
    max: sorted[sorted.length - 1],
    min: sorted[0],
    pf: negatives === 0 ? 999 : positives / Math.abs(negatives),
  };
}

function dailyStats(signals: WalkForwardSignal[], tradeDates: string[]) {
  const counts = new Map<string, number>();
  for (const s of signals) counts.set(s.date, (counts.get(s.date) || 0) + 1);
  const daily = tradeDates.map((d) => counts.get(d) || 0);
  const active = daily.filter((c) => c > 0);
  return {
    avgPerTradeDay: avg(daily),
    avgPerSignalDay: active.length ? avg(active) : 0,
    activeDays: active.length,
    totalTradeDays: daily.length,
    maxDaily: daily.length ? Math.max(...daily) : 0,
  };
}

async function main() {
  const loadStart = "20260101";
  const reportStart = process.argv[2] || "20260203";
  const reportEnd = process.argv[3] || "20260630";

  const tradeDates = getCachedTradeDates(loadStart, reportEnd);
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();

  const cfg: ScreenerConfig = {
    tradeDate: tradeDates[0],
    universeSize: 300,
    topCount: 10,
    minSlopeAngle: 40,
    lookbackDays: 20,
    minVolumeExpansion: 1.2,
    minBodySize: 2,
    min10DayReturn: 18,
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
  } as ScreenerConfig;

  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);
  const signals = result.signals.filter((s) => s.date >= reportStart && s.date <= reportEnd);
  const allTradeDates = tradeDates.filter((d) => d >= reportStart && d <= reportEnd);

  const enriched = signals.map((s) => {
    const bars = marketBars.get(s.ticker)!;
    const idx = bars.findIndex((b) => b.date === s.date);
    const bar = bars[idx];
    const prevClose = bars[idx - 1]?.close ?? 0;
    const isLimitUp = isLimitUpBar(bar, prevClose);
    const entryGapPct = ((s.entryPrice - bar.open) / bar.open) * 100;
    const amount = bar.amount * 1000; // Tushare amount 单位：千元
    return { s, bar, isLimitUp, entryGapPct, amount };
  });

  const filters = [
    { name: "A. 原始全部信号", fn: () => true },
    { name: "B. 排除涨停", fn: (r: typeof enriched[0]) => !r.isLimitUp },
    { name: "C. 排除涨停 + 跳空≤5%", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 5 },
    { name: "D. 排除涨停 + 跳空≤3%", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 3 },
    { name: "E. 排除涨停 + 成交额≥1亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.amount >= 1e8 },
    { name: "F. 排除涨停 + 成交额≥5亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.amount >= 5e8 },
    { name: "G. 排除涨停 + 跳空≤5% + 成交额≥1亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 5 && r.amount >= 1e8 },
    { name: "H. 排除涨停 + 跳空≤3% + 成交额≥1亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 3 && r.amount >= 1e8 },
    { name: "I. 排除涨停 + 跳空≤5% + 成交额≥5亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 5 && r.amount >= 5e8 },
    { name: "J. 排除涨停 + 跳空≤3% + 成交额≥5亿", fn: (r: typeof enriched[0]) => !r.isLimitUp && r.entryGapPct <= 3 && r.amount >= 5e8 },
    { name: "K. 跳空≤5% + 成交额≥1亿", fn: (r: typeof enriched[0]) => r.entryGapPct <= 5 && r.amount >= 1e8 },
    { name: "L. 跳空≤3% + 成交额≥1亿", fn: (r: typeof enriched[0]) => r.entryGapPct <= 3 && r.amount >= 1e8 },
    { name: "M. 跳空≤5% + 成交额≥5亿", fn: (r: typeof enriched[0]) => r.entryGapPct <= 5 && r.amount >= 5e8 },
    { name: "N. 跳空≤3% + 成交额≥5亿", fn: (r: typeof enriched[0]) => r.entryGapPct <= 3 && r.amount >= 5e8 },
  ];

  const rows = filters.map(({ name, fn }) => {
    const subset = enriched.filter(fn).map((r) => r.s);
    const st = stats(subset.map((s) => s.openReturn));
    const ds = dailyStats(subset, allTradeDates);
    const score = st.avg * (st.winRate / 100) * Math.min(1, ds.avgPerTradeDay / 0.5); // 兼顾收益、胜率和频率
    return { name, ...st, ...ds, score };
  });

  console.log("\n===== 实操性方案对比 =====");
  console.table(rows);

  console.log("\n===== 综合评分最高的实操方案 =====");
  const best = [...rows].sort((a, b) => b.score - a.score)[0];
  console.log(best.name);
  console.log(`信号数 ${best.count}，有信号日 ${best.activeDays} 天，平均每天 ${best.avgPerTradeDay.toFixed(2)} 条`);
  console.log(`胜率 ${best.winRate.toFixed(1)}%，平均收益 ${best.avg.toFixed(2)}%，中位数 ${best.median.toFixed(2)}%，盈亏比 ${best.pf.toFixed(2)}`);

  // Show best scheme details top losers/wins maybe
  const bestFilter = filters.find((f) => f.name === best.name)!;
  const bestSubset = enriched.filter(bestFilter.fn).map((r) => r.s);
  const sorted = bestSubset.sort((a, b) => b.openReturn - a.openReturn);
  console.log("\n该方案收益前5:");
  sorted.slice(0, 5).forEach((s) => console.log(s.date, s.ticker, s.name, s.openReturn.toFixed(2), s.entryPrice.toFixed(2)));
  console.log("该方案亏损前5:");
  sorted.slice(-5).forEach((s) => console.log(s.date, s.ticker, s.name, s.openReturn.toFixed(2), s.entryPrice.toFixed(2)));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
