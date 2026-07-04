import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = path.resolve(".cache/tushare/market");

function readStockBasicMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  for (const [ticker, name] of raw.names || []) {
    names.set(String(ticker), String(name));
  }
  for (const [ticker, industry] of raw.industries || []) {
    industries.set(String(ticker), String(industry));
  }
  return { names, industries };
}

function getCachedTradeDates(startDate: string, endDate: string): string[] {
  const files = fs.readdirSync(CACHE_DIR);
  const dates: string[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const d = f.replace(".json", "");
    if (d >= startDate && d <= endDate) dates.push(d);
  }
  return dates.sort();
}

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

interface RunConfig {
  label: string;
  cfg: Partial<ScreenerConfig>;
}

function buildBaseConfig(overrides: Partial<ScreenerConfig>): ScreenerConfig {
  return {
    tradeDate: "20240102",
    universeSize: 300,
    topCount: 10,
    minSlopeAngle: 40,
    lookbackDays: 20,
    minVolumeExpansion: 1.2,
    minBodySize: 2,
    min10DayReturn: 18,
    max10DayReturn: 80,
    minTrendScore: 60,
    stopLossPct: -3,
    takeProfitPct: 0,
    weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    backtestDays: 240,
    entryMode: "breakout",
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
    ...overrides,
  } as ScreenerConfig;
}

async function runBacktest(startDate: string, endDate: string, cfg: ScreenerConfig) {
  const tradeDates = getCachedTradeDates(startDate, endDate);
  if (tradeDates.length === 0) {
    throw new Error("指定区间无本地缓存数据");
  }
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();
  cfg.tradeDate = tradeDates[0];
  return runWalkForward(marketBars, names, industries, cfg, tradeDates);
}

function format(n: number) {
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

async function runVariation(startDate: string, endDate: string, rc: RunConfig) {
  const cfg = buildBaseConfig(rc.cfg);
  const result = await runBacktest(startDate, endDate, cfg);
  const winsOpen = result.signals.filter((s) => s.openReturn > 0).length;
  const winsClose = result.signals.filter((s) => s.closeReturn > 0).length;
  return {
    label: rc.label,
    signals: result.totalSignals,
    openWinRate: result.totalSignals ? (winsOpen / result.totalSignals) * 100 : 0,
    closeWinRate: result.totalSignals ? (winsClose / result.totalSignals) * 100 : 0,
    avgOpenReturn: result.overall.avgOpenReturn,
    avgCloseReturn: result.overall.avgCloseReturn,
    maxDd: result.overall.maxDrawdownOpen,
  };
}

async function main() {
  const startDate = process.argv[2] || "20210104";
  const endDate = process.argv[3] || "20260630";

  const variations: RunConfig[] = [
    { label: "基准（无过滤，止损-3%，无止盈）", cfg: {} },
    { label: "① 排除ST+低价+涨停买不到，止损-3%", cfg: { excludeSt: true, minPrice: 5, excludeLimitUp: true } },
    { label: "② 在①基础上，开盘止损-3%", cfg: { excludeSt: true, minPrice: 5, excludeLimitUp: true, stopLossPct: -3 } },
    { label: "③ 在①基础上，开盘止损-5%", cfg: { excludeSt: true, minPrice: 5, excludeLimitUp: true, stopLossPct: -5 } },
    { label: "④ 在③基础上，止盈8%", cfg: { excludeSt: true, minPrice: 5, excludeLimitUp: true, stopLossPct: -5, takeProfitPct: 8 } },
    { label: "⑤ 在③基础上，止盈10%", cfg: { excludeSt: true, minPrice: 5, excludeLimitUp: true, stopLossPct: -5, takeProfitPct: 10 } },
  ];

  console.log(`回测区间 ${startDate} ~ ${endDate}，breakout 模式\n`);
  console.log("方案 | 信号数 | 开盘胜率 | 退出胜率 | 开盘均收益 | 退出均收益 | 最大开盘回撤");
  console.log("---|---|---|---|---|---|---");

  for (const v of variations) {
    const r = await runVariation(startDate, endDate, v);
    console.log(
      `${r.label} | ${r.signals} | ${r.openWinRate.toFixed(2)}% | ${r.closeWinRate.toFixed(2)}% | ${format(r.avgOpenReturn)} | ${format(r.avgCloseReturn)} | ${format(r.maxDd)}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
