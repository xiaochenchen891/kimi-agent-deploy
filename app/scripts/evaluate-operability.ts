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
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function isLimitUpBar(bar: MarketBar, prevClose: number): boolean {
  if (!prevClose) return false;
  return bar.close >= prevClose * 1.098 && bar.close >= bar.high * 0.999;
}

function formatMoney(yuan: number) {
  if (yuan >= 1e8) return `${(yuan / 1e8).toFixed(2)}亿`;
  if (yuan >= 1e4) return `${(yuan / 1e4).toFixed(2)}万`;
  return `${yuan.toFixed(0)}`;
}

async function main() {
  const loadStart = "20260101";
  const reportStart = "20260429";
  const reportEnd = "20260630";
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

  const rows: {
    signal: WalkForwardSignal;
    bar: MarketBar;
    prevClose: number;
    entryGapPct: number;
    isLimitUp: boolean;
    amount: number;
    amountRankInDay: number;
  }[] = [];

  for (const s of signals) {
    const bars = marketBars.get(s.ticker);
    if (!bars) continue;
    const idx = bars.findIndex((b) => b.date === s.date);
    if (idx < 0) continue;
    const bar = bars[idx];
    const prevClose = bars[idx - 1]?.close ?? 0;
    const entryGapPct = ((s.entryPrice - bar.open) / bar.open) * 100;
    const isLimitUp = isLimitUpBar(bar, prevClose);

    // 计算当日该票在全市场的成交额排名（按金额从高到低）
    const day = s.date;
    const dayBars: MarketBar[] = [];
    for (const [, barsList] of marketBars) {
      const b = barsList.find((x) => x.date === day);
      if (b) dayBars.push(b);
    }
    dayBars.sort((a, b) => b.amount - a.amount);
    const amountRankInDay = dayBars.findIndex((b) => b.ticker === s.ticker) + 1;

    // Tushare daily amount 字段单位是“千元”，转成元
    const amount = bar.amount * 1000;
    rows.push({ signal: s, bar, prevClose, entryGapPct, isLimitUp, amount, amountRankInDay });
  }

  const limitUpCount = rows.filter((r) => r.isLimitUp).length;
  const hardToBuyCount = rows.filter((r) => r.entryGapPct > 5).length;
  const lowAmountCount = rows.filter((r) => r.amount < 5e8).length; // < 5亿

  console.log("===== 可操作性评估 =====");
  console.log(`信号总数: ${rows.length}`);
  console.log(`涨停/近似涨停信号 (T日买入难成交): ${limitUpCount} (${((limitUpCount / rows.length) * 100).toFixed(1)}%)`);
  console.log(`买入参考价较开盘价跳空>5% (追高风险/难成交): ${hardToBuyCount} (${((hardToBuyCount / rows.length) * 100).toFixed(1)}%)`);
  console.log(`T日成交额<5亿 (流动性差): ${lowAmountCount} (${((lowAmountCount / rows.length) * 100).toFixed(1)}%)`);
  console.log(`平均T日成交额: ${formatMoney(avg(rows.map((r) => r.amount)))}`);
  console.log(`成交额中位数: ${formatMoney(rows.map((r) => r.amount).sort((a, b) => a - b)[Math.floor(rows.length / 2)])}`);
  console.log(`平均买入参考价较开盘价跳空: ${avg(rows.map((r) => r.entryGapPct)).toFixed(2)}%`);

  console.log("\n===== 涨停/难成交信号明细 =====");
  for (const r of rows.filter((r) => r.isLimitUp || r.entryGapPct > 5 || r.amount < 5e7)) {
    const flag = [r.isLimitUp ? "涨停" : "", r.entryGapPct > 5 ? `高开${r.entryGapPct.toFixed(1)}%` : "", r.amount < 5e7 ? "低流动性" : ""]
      .filter(Boolean)
      .join("+");
    console.log(
      `${r.signal.date} ${r.signal.ticker} ${r.signal.name} 买入价${r.signal.entryPrice.toFixed(2)} 开盘${r.bar.open.toFixed(2)} 收盘${r.bar.close.toFixed(2)} 成交额${formatMoney(r.amount)} 排名${r.amountRankInDay} [${flag}]`,
    );
  }

  function printFilter(name: string, predicate: (r: typeof rows[0]) => boolean) {
    const filtered = rows.filter(predicate);
    if (filtered.length === 0) {
      console.log(`${name}: 信号数 0`);
      return;
    }
    const returns = filtered.map((r) => r.signal.openReturn);
    const wins = returns.filter((x) => x > 0).length;
    console.log(`${name}: 信号数 ${filtered.length}, 胜率 ${((wins / filtered.length) * 100).toFixed(1)}%, 平均收益 ${avg(returns).toFixed(2)}%`);
  }

  console.log("\n===== 不同可操作性过滤下的表现 =====");
  printFilter("排除涨停", (r) => !r.isLimitUp);
  printFilter("排除涨停 + 成交额≥5亿", (r) => !r.isLimitUp && r.amount >= 5e8);
  printFilter("排除涨停 + 跳空≤5%", (r) => !r.isLimitUp && r.entryGapPct <= 5);
  printFilter("排除涨停 + 跳空≤5% + 成交额≥5亿", (r) => !r.isLimitUp && r.entryGapPct <= 5 && r.amount >= 5e8);
  printFilter("排除涨停 + 跳空≤3% + 成交额≥5亿", (r) => !r.isLimitUp && r.entryGapPct <= 3 && r.amount >= 5e8);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
