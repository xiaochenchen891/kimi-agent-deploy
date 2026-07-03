import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { MarketBar, ScreenerConfig, WalkForwardSignal } from "../api/lib/momentum-pullback/types";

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

function segmentStats(signals: WalkForwardSignal[]) {
  if (signals.length === 0) {
    return {
      count: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgOpenReturn: 0,
      avgCloseReturn: 0,
      maxDrawdownOpen: 0,
    };
  }
  const winsOpen = signals.filter((s) => s.openReturn > 0).length;
  const winsClose = signals.filter((s) => s.closeReturn > 0).length;
  return {
    count: signals.length,
    winRateOpen: (winsOpen / signals.length) * 100,
    winRateClose: (winsClose / signals.length) * 100,
    avgOpenReturn: avg(signals.map((s) => s.openReturn)),
    avgCloseReturn: avg(signals.map((s) => s.closeReturn)),
    maxDrawdownOpen: Math.min(...signals.map((s) => s.openReturn)),
  };
}

function isUnbuyableLimitUp(signal: WalkForwardSignal, bar: MarketBar, prevBar?: MarketBar): boolean {
  if (!prevBar) return false;
  // 典型 10% 涨停：收盘价较前一日涨 ≥9.8%
  const isLimitUp = bar.close >= prevBar.close * 1.098;
  // 当天最高价成交（一字板/T 字板等）
  const atDayHigh = bar.close >= bar.high * 0.999 || signal.entryPrice >= bar.high * 0.999;
  return isLimitUp && atDayHigh;
}

async function runBacktest(
  startDate: string,
  endDate: string,
  entryMode: "close" | "breakout" | "gapUp",
) {
  const tradeDates = getCachedTradeDates(startDate, endDate);
  if (tradeDates.length === 0) {
    console.log(`[${entryMode}] 指定区间无本地缓存数据`);
    return;
  }
  console.log(
    `[${entryMode}] 回测区间 ${tradeDates[0]} ~ ${tradeDates[tradeDates.length - 1]}，共 ${tradeDates.length} 个交易日（全部来自本地缓存）`,
  );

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
    stopLossPct: -3,
    takeProfitPct: 0,
    weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    backtestDays: 240,
    entryMode,
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
  };

  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);

  // 构建 ticker -> date -> {bar, prevBar}
  const dateBarMap = new Map<string, Map<string, { bar: MarketBar; prev?: MarketBar }>>();
  for (const [ticker, bars] of marketBars) {
    const map = new Map<string, { bar: MarketBar; prev?: MarketBar }>();
    for (let i = 0; i < bars.length; i++) {
      map.set(bars[i].date, { bar: bars[i], prev: bars[i - 1] });
    }
    dateBarMap.set(ticker, map);
  }

  const buyableSignals = result.signals.filter((s) => {
    const entry = dateBarMap.get(s.ticker)?.get(s.date);
    if (!entry) return true; // 没有日线就保留，避免误杀
    return !isUnbuyableLimitUp(s, entry.bar, entry.prev);
  });

  const rawStats = segmentStats(result.signals);
  const filteredStats = segmentStats(buyableSignals);

  console.log(`\n[${entryMode}] 原始信号数: ${result.signals.length}`);
  console.log(
    `[${entryMode}] 原始 T+1 收盘胜率: ${rawStats.winRateClose.toFixed(2)}%，均收益: ${rawStats.avgCloseReturn.toFixed(2)}%`,
  );
  console.log(
    `[${entryMode}] 去掉涨停/买不到后信号数: ${filteredStats.count}（剔除 ${result.signals.length - filteredStats.count} 条）`,
  );
  console.log(
    `[${entryMode}] 去涨停后 T+1 收盘胜率: ${filteredStats.winRateClose.toFixed(2)}%，均收益: ${filteredStats.avgCloseReturn.toFixed(2)}%`,
  );
  console.log(
    `[${entryMode}] 去涨停后 T+1 开盘胜率: ${filteredStats.winRateOpen.toFixed(2)}%，开盘均收益: ${filteredStats.avgOpenReturn.toFixed(2)}%`,
  );
  console.log(`[${entryMode}] 去涨停后最大开盘回撤: ${filteredStats.maxDrawdownOpen.toFixed(2)}%`);
  console.log("");
  return { raw: result, buyable: buyableSignals };
}

async function main() {
  const startDate = process.argv[2] || "20210104";
  const endDate = process.argv[3] || "20260630";
  const mode = (process.argv[4] || "breakout") as "close" | "breakout" | "gapUp";
  if (!["close", "breakout", "gapUp"].includes(mode)) {
    console.error("mode 必须是 close / breakout / gapUp 之一");
    process.exit(1);
  }
  await runBacktest(startDate, endDate, mode);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
