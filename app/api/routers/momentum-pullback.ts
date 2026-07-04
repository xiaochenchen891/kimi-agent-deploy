/**
 * 突破新高选股路由
 */

import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
import { screenCandidates, runWalkForward } from "../lib/momentum-pullback/screener";
import {
  fetchMarketDailyHistory,
  fetchStockDailyHistory,
  fetchStockBasicMaps,
  getLatestTradeDateWithData,
  computeMarketBreadth,
} from "../lib/momentum-pullback/fetcher";
import { getTradeCalendar, clearTradeCalendarCache } from "../lib/trade-calendar";
import type { ScreenerConfig, MarketBar } from "../lib/momentum-pullback/types";

const weightsSchema = z.object({
  trend: z.number().min(0).max(1).default(0.4),
  breakout: z.number().min(0).max(1).default(0.3),
  volume: z.number().min(0).max(1).default(0.2),
  sector: z.number().min(0).max(1).default(0.1),
}).default({ trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 });

const baseParamsSchema = {
  universeSize: z.number().min(50).max(1000).default(300),
  topCount: z.number().min(1).max(100).default(10),
  minSlopeAngle: z.number().min(20).max(80).default(40),
  lookbackDays: z.number().min(5).max(120).default(20),
  minVolumeExpansion: z.number().min(1).max(10).default(1.5),
  minBodySize: z.number().min(0).max(20).default(2),
  min10DayReturn: z.number().min(5).max(50).default(30),
  max10DayReturn: z.number().min(30).max(150).default(80),
  minTrendScore: z.number().min(0).max(100).default(60),
  stopLossPct: z.number().min(-20).max(0).default(-5),
  takeProfitPct: z.number().min(0).max(50).default(0),
  entryMode: z.enum(["close", "breakout", "gapUp"]).default("breakout"),
  entryLookbackDays: z.number().min(5).max(120).optional(),
  entryBreakoutMult: z.number().min(1).max(1.05).optional(),
  weights: weightsSchema,
  maxAdvancers: z.number().min(0).max(10000).optional(),
  maxLimitUp: z.number().min(0).max(1000).optional(),
  excludeSt: z.boolean().default(true),
  minPrice: z.number().min(0).max(1000).default(5),
  excludeLimitUp: z.boolean().default(false),
  exitMode: z.enum(["nextClose", "nextOpen", "sameDay"]).default("nextOpen"),
  minCloseToHighRatio: z.number().min(0.9).max(1).default(0.999),
  minTotalScore: z.number().min(0).max(100).default(75),
  minIndustryRankPct: z.number().min(0).max(100).default(40),
  minMarketAdvancerRatio: z.number().min(0).max(1).default(0.35),
  minAmount: z.number().min(0).default(100000000),
  maxEntryGapPct: z.number().min(0).max(20).default(3),
};

const walkForwardInputSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  ...baseParamsSchema,
});

const inputSchema = z.object({
  tradeDate: z.string().optional(),
  backtestDays: z.number().min(60).max(500).default(240),
  ...baseParamsSchema,
});

async function extendHistoryForCandidates(
  tickerBars: Map<string, MarketBar[]>,
  tickers: string[],
  endDate: string,
  backtestDays: number,
): Promise<void> {
  // 控制并发，避免 Tushare 频率/配额超限
  const concurrency = 5;
  let idx = 0;

  async function worker() {
    while (idx < tickers.length) {
      const ticker = tickers[idx++];
      const existing = tickerBars.get(ticker) || [];
      if (existing.length >= backtestDays) continue;

      const history = await fetchStockDailyHistory(ticker, endDate, backtestDays);
      if (history.length === 0) continue;

      // 合并已有数据（更完整）和新增数据
      const merged = new Map<string, MarketBar>();
      for (const b of existing) merged.set(b.date, b);
      for (const b of history) {
        if (!merged.has(b.date)) merged.set(b.date, b);
      }
      const sorted = Array.from(merged.values()).sort((a, b) => a.date.localeCompare(b.date));
      tickerBars.set(ticker, sorted);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));
}

export const momentumPullbackRouter = createRouter({
  screen: publicQuery.input(inputSchema).query(async ({ input }) => {
    const start = Date.now();
    const tradeDate = input.tradeDate || (await getLatestTradeDateWithData());

    // 1. 获取以 tradeDate 结尾的 20 个交易日（支持历史日期回测）
    const today = new Date();
    const tradeDateObj = new Date(
      `${tradeDate.slice(0, 4)}-${tradeDate.slice(4, 6)}-${tradeDate.slice(6, 8)}T00:00:00`,
    );
    const diffDays = Math.ceil((today.getTime() - tradeDateObj.getTime()) / (24 * 60 * 60 * 1000));
    const daysBack = Math.max(90, diffDays + 30);
    clearTradeCalendarCache(); // 避免不同 daysBack 被全局缓存截断
    const allDates = await getTradeCalendar(daysBack);
    const idx = allDates.findIndex((d) => d <= tradeDate);
    const recentDates = allDates.slice(idx, idx + 20).filter((d) => d <= tradeDate);
    if (recentDates.length === 0) throw new Error("无法获取交易日历");

    const marketBars = await fetchMarketDailyHistory(recentDates);
    const { names, industries } = await fetchStockBasicMaps();

    // 计算当日市场广度
    const tradeDateBreadth = computeMarketBreadth(marketBars, recentDates).get(tradeDate);

    // 2. 按 10 日涨幅粗筛，减少后续详细回测请求量
    const withReturn10d: { ticker: string; return10d: number }[] = [];
    for (const [ticker, bars] of marketBars) {
      if (bars.length < 11) continue;
      const ret = ((bars[bars.length - 1].close - bars[bars.length - 11].close) / bars[bars.length - 11].close) * 100;
      withReturn10d.push({ ticker, return10d: ret });
    }
    withReturn10d.sort((a, b) => b.return10d - a.return10d);
    const selectedTickers = withReturn10d.slice(0, input.universeSize).map((x) => x.ticker);

    // 只保留进入初选池的股票
    const selectedBars = new Map<string, MarketBar[]>();
    for (const t of selectedTickers) {
      const bars = marketBars.get(t);
      if (bars) selectedBars.set(t, bars);
    }

    // 3. 先用 20 日数据进行评分，取 topCount * 2 做详细回测
    const cfg: ScreenerConfig = {
      tradeDate,
      ...input,
      weights: input.weights,
    };

    const prelim = screenCandidates(selectedBars, names, industries, cfg, tradeDateBreadth);
    const backtestTickers = prelim.candidates.slice(0, input.topCount * 2).map((c) => c.ticker);

    // 4. 为需要回测的股票拉取更长历史
    await extendHistoryForCandidates(selectedBars, backtestTickers, tradeDate, input.backtestDays);

    // 5. 重新评分并回测
    const result = screenCandidates(selectedBars, names, industries, cfg, tradeDateBreadth);

    console.log(
      `[momentumPullback.screen] date=${tradeDate} screened=${result.totalScreened} candidates=${result.candidates.length} duration=${Date.now() - start}ms`,
    );
    return result;
  }),

  walkForward: publicQuery.input(walkForwardInputSchema).query(async ({ input }) => {
    const start = Date.now();
    const { startDate, endDate, ...params } = input;

    clearTradeCalendarCache();
    const startObj = new Date(
      `${startDate.slice(0, 4)}-${startDate.slice(4, 6)}-${startDate.slice(6, 8)}T00:00:00`,
    );
    const todayObj = new Date();
    const diffDays = Math.ceil((todayObj.getTime() - startObj.getTime()) / (24 * 60 * 60 * 1000));
    const daysBack = Math.max(90, diffDays + 30);
    const allDates = await getTradeCalendar(daysBack);

    let tradeDates: string[];
    let fetchDates: string[];

    if (startDate === endDate) {
      // 单日验证：自动包含下一交易日用于计算次日收益，同时多取前 30 日保证指标计算
      let idx = allDates.findIndex((d) => d <= startDate);
      if (idx === -1 || idx === 0) {
        throw new Error("无法获取该交易日或下一交易日");
      }
      // 若 startDate 不是交易日，对齐到其后第一个交易日
      if (allDates[idx] < startDate && idx > 0) {
        idx -= 1;
      }
      const tradeDate = allDates[idx];
      const nextDate = allDates[idx - 1];
      tradeDates = [tradeDate, nextDate].sort();
      fetchDates = allDates.slice(Math.max(0, idx - 30), idx + 1);
    } else {
      let startIdx = allDates.findIndex((d) => d <= startDate);
      const endIdx = allDates.findIndex((d) => d <= endDate);
      if (startIdx === -1 || endIdx === -1 || endIdx + 1 >= allDates.length) {
        throw new Error("无法获取区间交易日历");
      }
      // 若 startDate 本身不是交易日，则对齐到其后的第一个交易日
      if (allDates[startIdx] < startDate && startIdx > 0) {
        startIdx -= 1;
      }
      // 多取 lookbackDays + 10 个历史交易日，保证区间起点就有足够指标/回测数据
      const bufferDays = Math.max(params.lookbackDays + 10, 60);
      const bufferIdx = Math.min(allDates.length - 1, startIdx + bufferDays);
      tradeDates = allDates.slice(endIdx, startIdx + 1).reverse();
      fetchDates = allDates.slice(endIdx, bufferIdx + 1).reverse();
    }

    const marketBars = await fetchMarketDailyHistory(fetchDates);
    const { names, industries } = await fetchStockBasicMaps();

    const cfg: ScreenerConfig = {
      tradeDate: startDate,
      ...params,
      weights: input.weights,
      backtestDays: 240,
    };

    const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);

    console.log(
      `[momentumPullback.walkForward] ${startDate}~${endDate} signals=${result.totalSignals} duration=${Date.now() - start}ms`,
    );
    return result;
  }),
});
