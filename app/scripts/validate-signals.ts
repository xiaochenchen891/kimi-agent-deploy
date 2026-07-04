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

function avg(arr: number[]) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function volumeExpansionRatio(bars: { vol: number }[]) {
  const vols = bars.map((b) => b.vol);
  return avg(vols.slice(-3)) / avg(vols.slice(-20));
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

async function main() {
  const reportStart = process.argv[2] || "20260429";
  const reportEnd = process.argv[3] || "20260630";
  const loadStart = shiftDateBack3Months(reportStart);
  const tradeDates = getCachedTradeDates(loadStart, reportEnd);
  if (tradeDates.length === 0) {
    console.log("no cached market data");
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
    minAmount: 100000000,
    maxEntryGapPct: 3,
  } as ScreenerConfig;

  const result = await runWalkForward(marketBars, names, industries, cfg, tradeDates);

  console.log("交易日,T+1日,代码,名称,行业,买入价,T+1开盘价,T+1收盘价,T+1开盘收,T+1收盘收,10日涨幅,距新高%,量能比,趋势分,突破分,总分,close/前高,阳线,实体%,volume>=1.2,ret10d区间,trend>=60,entry<=high,结论");
  for (const s of result.signals) {
    if (s.date < reportStart || s.date > reportEnd) continue;

    const bars = marketBars.get(s.ticker) || [];
    const idx = bars.findIndex((b) => b.date === s.date);
    if (idx < 0) continue;
    const bar = bars[idx];
    const lookbackHigh = Math.max(...bars.slice(idx - 19, idx + 1).map((b) => b.high));
    const priorLookbackHigh = Math.max(...bars.slice(idx - 20, idx).map((b) => b.high));
    const trigger = priorLookbackHigh * 1.001;
    const entryPrice = Math.max(bar.open, trigger);
    const closeRatio = bar.close / lookbackHigh;
    const bodySize = ((bar.close - bar.open) / bar.open) * 100;
    const volRatio = volumeExpansionRatio(bars.slice(0, idx + 1));
    const return10d = ((bar.close - bars[idx - 10].close) / bars[idx - 10].close) * 100;
    const isSt = /^[Ss]?[\*]?ST|退市/.test(s.name || "");

    const passClose = closeRatio >= (cfg.minCloseToHighRatio ?? 0.999);
    const passBody = bodySize >= cfg.minBodySize && bar.close > bar.open;
    const passVol = volRatio >= cfg.minVolumeExpansion;
    const passRet = return10d >= cfg.min10DayReturn && return10d <= cfg.max10DayReturn;
    const passTrend = s.scores.trend >= cfg.minTrendScore;
    const passEntry = entryPrice <= bar.high;
    const passPrice = bar.close >= (cfg.minPrice ?? 0);
    const passSt = !isSt;
    const passAll = passClose && passBody && passVol && passRet && passTrend && passEntry && passPrice && passSt;

    console.log(
      [
        s.date,
        s.exitDate,
        s.ticker,
        s.name,
        s.industry,
        s.entryPrice.toFixed(2),
        s.nextOpen.toFixed(2),
        s.nextClose.toFixed(2),
        s.openReturn.toFixed(2),
        s.closeReturn.toFixed(2),
        s.return10d.toFixed(2),
        s.distanceToHigh.toFixed(2),
        s.volumeExpansion.toFixed(2),
        s.scores.trend,
        s.scores.breakout,
        s.totalScore.toFixed(1),
        closeRatio.toFixed(4),
        bar.close > bar.open ? "是" : "否",
        bodySize.toFixed(2),
        passVol ? "是" : "否",
        passRet ? "是" : "否",
        passTrend ? "是" : "否",
        passEntry ? "是" : "否",
        passAll ? "PASS" : "FAIL",
      ].join(","),
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
