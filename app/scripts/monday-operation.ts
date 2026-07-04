/**
 * 根据最新缓存数据，输出下周一（T+1 开盘）可执行的买入清单。
 * 信号日为最近一个有缓存的交易日。
 */

import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory } from "../api/lib/momentum-pullback/fetcher";
import { screenCandidates } from "../api/lib/momentum-pullback/screener";
import { computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import type { ScreenerConfig, MarketBar } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = path.resolve(".cache/tushare/market");

function readStockBasicMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  for (const [ticker, name] of raw.names || []) names.set(String(ticker), String(name));
  for (const [ticker, industry] of raw.industries || []) industries.set(String(ticker), String(industry));
  return { names, industries };
}

function getCachedDatesBefore(endDate: string): string[] {
  return fs
    .readdirSync(CACHE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""))
    .filter((d) => d <= endDate)
    .sort();
}

async function main() {
  const targetDate = process.argv[2] || "20260703";
  const historyDates = getCachedDatesBefore(targetDate).slice(-300);
  if (historyDates.length === 0) {
    console.log("无缓存数据");
    return;
  }
  const tradeDate = historyDates[historyDates.length - 1];
  console.log(`信号日: ${tradeDate}（周一以该日信号、T+1 开盘价买入）\n`);

  const marketBars = await fetchMarketDailyHistory(historyDates, 5);
  const { names, industries } = readStockBasicMaps();

  const cfg: ScreenerConfig = {
    tradeDate,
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

  const breadth = computeMarketBreadth(marketBars, [tradeDate]).get(tradeDate);

  // 只保留截至信号日的数据
  const tickerBars = new Map<string, MarketBar[]>();
  for (const [ticker, bars] of marketBars) {
    const cut = bars.filter((b) => b.date <= tradeDate);
    if (cut.length >= cfg.lookbackDays) tickerBars.set(ticker, cut);
  }

  const result = screenCandidates(tickerBars, names, industries, cfg, breadth);

  if (result.candidates.length === 0) {
    console.log("无信号");
    return;
  }

  console.log(`筛选总数: ${result.totalScreened}，最终候选: ${result.candidates.length}\n`);
  console.log("排名,代码,名称,行业,信号日收盘价,买入参考价,T+1开盘价预估,总分,趋势分,突破分,量能比,10日涨幅%");
  for (let i = 0; i < result.candidates.length; i++) {
    const c = result.candidates[i];
    // 买入参考价为 entryPrice；T+1 开盘价无法预知，仅提示按次日开盘价下单
    console.log(
      [
        i + 1,
        c.ticker,
        c.name,
        c.industry,
        c.close.toFixed(2),
        c.entryPrice.toFixed(2),
        "以周一开盘价成交",
        c.totalScore.toFixed(1),
        c.scores.trend,
        c.scores.breakout,
        c.volumeExpansion,
        c.return10d,
      ].join(","),
    );
  }

  // 简单等仓位建议
  const total = result.candidates.length;
  const pct = (100 / total).toFixed(1);
  console.log(`\n操作建议：共 ${total} 只，每只约 ${pct}% 仓位，按周一开盘价市价买入。`);
  console.log("止损：-5%；止盈：无固定止盈，次日开盘不达预期即走。");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
