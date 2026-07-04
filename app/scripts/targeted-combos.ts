import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, fetchStockBasicMaps } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig, WalkForwardSignal } from "../api/lib/momentum-pullback/types";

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

function evaluate(signals: WalkForwardSignal[], allTradeDates: string[]) {
  const returns = signals.map((s) => s.openReturn);
  const wins = returns.filter((r) => r > 0).length;
  const counts = new Map<string, number>();
  for (const s of signals) counts.set(s.date, (counts.get(s.date) || 0) + 1);
  const daily = allTradeDates.map((d) => counts.get(d) || 0);
  const active = daily.filter((c) => c > 0);
  return {
    count: signals.length,
    winRate: signals.length ? (wins / signals.length) * 100 : 0,
    avgReturn: signals.length ? avg(returns) : 0,
    medianReturn: signals.length ? returns.sort((a, b) => a - b)[Math.floor(returns.length / 2)] : 0,
    avgPerTradeDay: avg(daily),
    avgPerSignalDay: active.length ? avg(active) : 0,
    activeDays: active.length,
    maxDaily: daily.length ? Math.max(...daily) : 0,
  };
}

async function main() {
  const reportStart = process.argv[2] || "20250101";
  const reportEnd = process.argv[3] || "20250430";
  const loadStart = "20241001";

  const tradeDates = getCachedTradeDates(loadStart, reportEnd);
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();
  const allTradeDates = tradeDates.filter((d) => d >= reportStart && d <= reportEnd);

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

  const combos = [
    { label: "基准", cfg: { ...baseCfg } as ScreenerConfig },
    { label: "A. ret40+vol1.5+score75", cfg: { ...baseCfg, min10DayReturn: 40, minVolumeExpansion: 1.5, minTotalScore: 75 } as ScreenerConfig },
    { label: "B. ret30+vol1.5+score75+行业前40%", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40 } as ScreenerConfig },
    { label: "C. ret30+vol1.5+score75+行业前40%+涨跌比≥0.45", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.45 } as ScreenerConfig },
    { label: "D. ret30+vol1.5+score75+行业前40%+涨跌比≥0.5", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.5 } as ScreenerConfig },
    { label: "E. ret35+vol1.5+score75+行业前40%+涨跌比≥0.45", cfg: { ...baseCfg, min10DayReturn: 35, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.45 } as ScreenerConfig },
    { label: "F. ret40+vol1.5+score75+行业前40%+涨跌比≥0.45", cfg: { ...baseCfg, min10DayReturn: 40, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.45 } as ScreenerConfig },
    { label: "G. ret30+vol1.5+score75+行业前40%+涨跌比≥0.4", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.4 } as ScreenerConfig },
    { label: "H. ret30+vol1.5+score75+行业前40%+涨跌比≥0.42", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.42 } as ScreenerConfig },
    { label: "I. ret30+vol1.5+score75+行业前40%+涨跌比≥0.35", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.35 } as ScreenerConfig },
    { label: "J. ret30+vol1.5+score75+行业前30%+涨跌比≥0.4", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 30, minMarketAdvancerRatio: 0.4 } as ScreenerConfig },
    { label: "K. ret30+vol1.5+score70+行业前40%+涨跌比≥0.35", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 70, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.35 } as ScreenerConfig },
    { label: "L. ret30+vol1.5+score70+行业前30%+涨跌比≥0.4", cfg: { ...baseCfg, min10DayReturn: 30, minVolumeExpansion: 1.5, minTotalScore: 70, minIndustryRankPct: 30, minMarketAdvancerRatio: 0.4 } as ScreenerConfig },
    { label: "M. ret25+vol1.5+score75+行业前40%+涨跌比≥0.35", cfg: { ...baseCfg, min10DayReturn: 25, minVolumeExpansion: 1.5, minTotalScore: 75, minIndustryRankPct: 40, minMarketAdvancerRatio: 0.35 } as ScreenerConfig },
  ];

  const results = [];
  for (const { label, cfg } of combos) {
    const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);
    const signals = result.signals.filter((s) => s.date >= reportStart && s.date <= reportEnd);
    const ev = evaluate(signals, allTradeDates);
    results.push({ label, ...ev });
  }

  console.table(results);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
