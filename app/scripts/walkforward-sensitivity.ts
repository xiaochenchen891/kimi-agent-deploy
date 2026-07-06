/**
 * 参数敏感性测试：加载一次数据，顺序跑多组参数，每次强制 GC 避免 OOM。
 */

import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory } from "../api/lib/momentum-pullback/fetcher";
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

const base: ScreenerConfig = {
  tradeDate: "",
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
};

async function main() {
  const start = process.argv[2] || "20250101";
  const end = process.argv[3] || "20251231";

  const tradeDates = getDates(shift3(start), end).filter((d) => d >= start && d <= end);
  const loadDates = getDates(shift3(start), end);
  const marketBars = await fetchMarketDailyHistory(loadDates, 5);
  const { names, industries } = readMaps();

  const variants: { label: string; overrides: Partial<ScreenerConfig> }[] = [
    { label: "当前默认", overrides: {} },
    { label: "min10DayReturn=25", overrides: { min10DayReturn: 25 } },
    { label: "min10DayReturn=20", overrides: { min10DayReturn: 20 } },
    { label: "minVolumeExpansion=1.2", overrides: { minVolumeExpansion: 1.2 } },
    { label: "minTotalScore=70", overrides: { minTotalScore: 70 } },
    { label: "minTotalScore=60", overrides: { minTotalScore: 60 } },
    { label: "minIndustryRankPct=20", overrides: { minIndustryRankPct: 20 } },
    { label: "minIndustryRankPct=0", overrides: { minIndustryRankPct: 0 } },
    { label: "minMarketAdvancerRatio=0", overrides: { minMarketAdvancerRatio: 0 } },
    { label: "maxEntryGapPct=5", overrides: { maxEntryGapPct: 5 } },
    { label: "minAmount=5e7", overrides: { minAmount: 50000000 } },
    { label: "topCount=20", overrides: { topCount: 20 } },
    { label: "组合放宽: ret25+vol1.2+score60", overrides: { min10DayReturn: 25, minVolumeExpansion: 1.2, minTotalScore: 60 } },
  ];

  console.log("variant\tsignals\tper_day\twin\tavg\tmax_dd");
  for (const v of variants) {
    const cfg: ScreenerConfig = { ...base, tradeDate: tradeDates[0], ...v.overrides };
    const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);
    const openRets = result.signals.map((s) => s.openReturn);
    const n = openRets.length;
    const win = n ? (openRets.filter((r) => r > 0).length / n) * 100 : 0;
    const avgRet = n ? avg(openRets) : 0;
    const maxDd = n ? Math.min(...openRets) : 0;
    console.log(`${v.label}\t${n}\t${(n / tradeDates.length).toFixed(2)}\t${win.toFixed(1)}%\t${avgRet.toFixed(2)}%\t${maxDd.toFixed(2)}%`);
    if (typeof (global as any).gc === "function") {
      (global as any).gc();
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
