import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, fetchStockBasicMaps, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig, WalkForwardSignal, MarketBreadth } from "../api/lib/momentum-pullback/types";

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

function stats(signals: WalkForwardSignal[], field: "openReturn" | "closeReturn" = "openReturn") {
  if (signals.length === 0) return { count: 0, winRate: 0, avg: 0, median: 0, max: 0, min: 0, std: 0 };
  const vals = signals.map((s) => s[field]).sort((a, b) => a - b);
  const wins = vals.filter((v) => v > 0).length;
  const n = vals.length;
  const mean = avg(vals);
  return {
    count: n,
    winRate: (wins / n) * 100,
    avg: mean,
    median: vals[Math.floor(n / 2)],
    max: vals[n - 1],
    min: vals[0],
    std: Math.sqrt(vals.reduce((sum, x) => sum + (x - mean) ** 2, 0) / n),
  };
}

function equityAndDrawdown(returns: number[]) {
  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  for (const r of returns) {
    equity *= 1 + r / 100;
    peak = Math.max(peak, equity);
    maxDd = Math.min(maxDd, ((equity - peak) / peak) * 100);
  }
  return { final: equity, maxDrawdown: maxDd };
}

function dailyDistribution(signals: WalkForwardSignal[], allTradeDates: string[]) {
  const counts = new Map<string, number>();
  for (const s of signals) counts.set(s.date, (counts.get(s.date) || 0) + 1);
  const vals = allTradeDates.map((d) => counts.get(d) || 0).sort((a, b) => a - b);
  const active = vals.filter((c) => c > 0);
  return {
    avgPerTradeDay: avg(vals),
    avgPerSignalDay: active.length ? avg(active) : 0,
    activeDays: active.length,
    totalTradeDays: vals.length,
    min: vals[0],
    median: vals[Math.floor(vals.length / 2)],
    max: vals[vals.length - 1],
  };
}

function advRatio(b: MarketBreadth) {
  const total = b.advancers + b.decliners + b.flat || 1;
  return b.advancers / total;
}

async function evaluate(cfg: ScreenerConfig, label: string, loadStart: string, reportStart: string, reportEnd: string) {
  const tradeDates = getCachedTradeDates(loadStart, reportEnd);
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();
  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);
  const signals = result.signals.filter((s) => s.date >= reportStart && s.date <= reportEnd);
  const allTradeDates = tradeDates.filter((d) => d >= reportStart && d <= reportEnd);
  const st = stats(signals, "openReturn");
  const eq = equityAndDrawdown(signals.map((s) => s.openReturn));
  const dist = dailyDistribution(signals, allTradeDates);
  return { label, cfg, signals, st, eq, dist };
}

function printResult(r: Awaited<ReturnType<typeof evaluate>>) {
  console.log(`\n## ${r.label}`);
  console.log(`信号数=${r.st.count}, 胜率=${r.st.winRate.toFixed(1)}%, 平均=${r.st.avg.toFixed(2)}%, 中位数=${r.st.median.toFixed(2)}%, 最大回撤=${r.eq.maxDrawdown.toFixed(2)}%`);
  console.log(`交易日=${r.dist.totalTradeDays}, 有信号天数=${r.dist.activeDays}, 平均每天=${r.dist.avgPerTradeDay.toFixed(2)}, 有信号日平均=${r.dist.avgPerSignalDay.toFixed(2)}, 单日最少=${r.dist.min}, 中位数=${r.dist.median}, 最多=${r.dist.max}`);
}

async function main() {
  const reportStart = process.argv[2] || "20250101";
  const reportEnd = process.argv[3] || "20250430";
  const loadStart = "20241001";

  const baseCfg: ScreenerConfig = {
    tradeDate: "",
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

  const optCfg: ScreenerConfig = {
    ...baseCfg,
    min10DayReturn: 50,
    minVolumeExpansion: 2.0,
    minTotalScore: 80,
    minIndustryRankPct: 50,
    minMarketAdvancerRatio: 0.5,
  } as ScreenerConfig;

  const base = await evaluate(baseCfg, "基准策略", loadStart, reportStart, reportEnd);
  const opt = await evaluate(optCfg, "优化策略（强动量+高量+高分+行业前50%+市场涨跌比≥0.5）", loadStart, reportStart, reportEnd);

  printResult(base);
  printResult(opt);

  //  If optimized signal count too low, try a relaxed version
  const relaxedCfg: ScreenerConfig = {
    ...baseCfg,
    min10DayReturn: 40,
    minVolumeExpansion: 1.5,
    minTotalScore: 78,
    minIndustryRankPct: 40,
    minMarketAdvancerRatio: 0.45,
  } as ScreenerConfig;
  const relaxed = await evaluate(relaxedCfg, "折中策略（ret10d≥40, vol≥1.5, score≥78, 行业前40%, 涨跌比≥0.45）", loadStart, reportStart, reportEnd);
  printResult(relaxed);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
