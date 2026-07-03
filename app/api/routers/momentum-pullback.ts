/**
 * 动量回踩选股路由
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
  pullback: z.number().min(0).max(1).default(0.3),
  volume: z.number().min(0).max(1).default(0.2),
  sector: z.number().min(0).max(1).default(0.1),
}).default({ trend: 0.4, pullback: 0.3, volume: 0.2, sector: 0.1 });

const walkForwardInputSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  universeSize: z.number().min(50).max(1000).default(300),
  topCount: z.number().min(1).max(100).default(4),
  minSlopeAngle: z.number().min(20).max(80).default(40),
  maxDistanceToMa10: z.number().min(0.5).max(20).default(6),
  idealBodySize: z.number().min(0.5).max(5).default(2),
  maxUpperShadow: z.number().min(0.5).max(10).default(6),
  min10DayReturn: z.number().min(5).max(50).default(18),
  max10DayReturn: z.number().min(30).max(150).default(80),
  weights: weightsSchema,
  minPullbackScore: z.number().min(0).max(100).optional(),
  allowedPatterns: z.array(z.enum(["small_bull", "fake_bear", "doji", "strong_trend", "none"])).optional(),
  minVolumeScore: z.number().min(0).max(100).optional(),
  maxVolumeScore: z.number().min(0).max(100).optional(),
  minDistanceToMa10: z.number().min(0).max(20).optional(),
  minTrendScore: z.number().min(0).max(100).optional(),
  minBodySize: z.number().min(0).max(20).optional(),
  maxBodySize: z.number().min(0).max(20).optional(),
  maxAdvancers: z.number().min(0).max(10000).optional(),
  maxLimitUp: z.number().min(0).max(1000).optional(),
  maxT1OpenDropPct: z.number().min(0).max(20).optional(),
  maxT1CloseReturnPct: z.number().min(-20).max(50).optional(),
  minT1CloseReturnPct: z.number().min(-50).max(20).optional(),
});

const inputSchema = z.object({
  tradeDate: z.string().optional(),
  universeSize: z.number().min(50).max(1000).default(300),
  topCount: z.number().min(1).max(100).default(4),
  minSlopeAngle: z.number().min(20).max(80).default(40),
  maxDistanceToMa10: z.number().min(0.5).max(20).default(6),
  idealBodySize: z.number().min(0.5).max(5).default(2),
  maxUpperShadow: z.number().min(0.5).max(10).default(6),
  min10DayReturn: z.number().min(5).max(50).default(18),
  max10DayReturn: z.number().min(30).max(150).default(80),
  weights: weightsSchema,
  backtestDays: z.number().min(60).max(500).default(240),
  minPullbackScore: z.number().min(0).max(100).optional(),
  allowedPatterns: z.array(z.enum(["small_bull", "fake_bear", "doji", "strong_trend", "none"])).optional(),
  minVolumeScore: z.number().min(0).max(100).optional(),
  maxVolumeScore: z.number().min(0).max(100).optional(),
  minDistanceToMa10: z.number().min(0).max(20).optional(),
  minTrendScore: z.number().min(0).max(100).optional(),
  minBodySize: z.number().min(0).max(20).optional(),
  maxBodySize: z.number().min(0).max(20).optional(),
  maxAdvancers: z.number().min(0).max(10000).optional(),
  maxLimitUp: z.number().min(0).max(1000).optional(),
  maxT1OpenDropPct: z.number().min(0).max(20).optional(),
  maxT1CloseReturnPct: z.number().min(-20).max(50).optional(),
  minT1CloseReturnPct: z.number().min(-50).max(20).optional(),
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

    // 获取区间内的所有交易日（包含 endDate 后一天用于计算次日收益）
    clearTradeCalendarCache();
    const startObj = new Date(
      `${startDate.slice(0, 4)}-${startDate.slice(4, 6)}-${startDate.slice(6, 8)}T00:00:00`,
    );
    const todayObj = new Date();
    const diffDays = Math.ceil((todayObj.getTime() - startObj.getTime()) / (24 * 60 * 60 * 1000));
    const daysBack = Math.max(90, diffDays + 30);
    const allDates = await getTradeCalendar(daysBack);
    const startIdx = allDates.findIndex((d) => d <= startDate);
    const endIdx = allDates.findIndex((d) => d <= endDate);
    if (startIdx === -1 || endIdx === -1 || endIdx + 1 >= allDates.length) {
      throw new Error("无法获取区间交易日历");
    }
    const tradeDates = allDates.slice(endIdx, startIdx + 1).reverse();

    // 拉取整个区间的全市场日线
    const marketBars = await fetchMarketDailyHistory(tradeDates);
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
