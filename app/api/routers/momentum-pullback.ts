/**
 * 突破新高选股路由
 */

import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
import { screenCandidates, runWalkForward, screenTomorrowSetups, runSetupBacktest } from "../lib/momentum-pullback/screener";
import { optimizeBreakoutSetupParams, smoothParams, DAILY_PARAM_SPACE, type OptimizedParams } from "../lib/momentum-pullback/optimizer";
import { generateStrategyFeedback, type StrategyFeedback } from "../lib/momentum-pullback/feedback";
import {
  fetchMarketDailyHistory,
  fetchStockDailyHistory,
  fetchStockBasicMaps,
  getLatestTradeDateWithData,
  computeMarketBreadth,
} from "../lib/momentum-pullback/fetcher";
import { getTradeCalendar, clearTradeCalendarCache, getNextTradeDate } from "../lib/trade-calendar";
import { getDb } from "../queries/connection";
import * as schema from "@db/schema";
import type { ScreenerConfig, MarketBar, TomorrowSetup, SetupBacktestResult } from "../lib/momentum-pullback/types";
import { desc, eq } from "drizzle-orm";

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
  minVolumeExpansion: z.number().min(1).max(10).default(1.2),
  minBodySize: z.number().min(0).max(20).default(2),
  min10DayReturn: z.number().min(5).max(50).default(20),
  max10DayReturn: z.number().min(30).max(150).default(80),
  minTrendScore: z.number().min(0).max(100).default(60),
  stopLossPct: z.number().min(-20).max(0).default(-3),
  takeProfitPct: z.number().min(0).max(50).default(0),
  entryMode: z.enum(["close", "breakout", "gapUp", "breakoutSetup"]).default("breakout"),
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
  minTotalScore: z.number().min(0).max(100).default(65),
  minIndustryRankPct: z.number().min(0).max(100).default(20),
  minMarketAdvancerRatio: z.number().min(0).max(1).default(0.25),
  minAmount: z.number().min(0).default(100000000),
  maxEntryGapPct: z.number().min(0).max(20).default(5),
  limitUpPenalty: z.number().min(0).max(100).default(30),
  minSetupGapPct: z.number().min(0).max(20).default(0.5),
  maxSetupGapPct: z.number().min(0).max(20).default(5),
  stopLossLow: z.boolean().default(true),
  breakoutVolumeRatio: z.number().min(0).max(10).default(1.0),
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

    // 6. 标记哪些候选股出现在昨日预埋单中
    const prevDate = allDates[idx + 1];
    if (prevDate) {
      const prevBarsMap = new Map<string, MarketBar[]>();
      for (const [ticker, bars] of selectedBars) {
        const prevIdx = bars.findIndex((b) => b.date === prevDate);
        if (prevIdx >= 0) {
          prevBarsMap.set(ticker, bars.slice(0, prevIdx + 1));
        }
      }
      const prevBreadth = computeMarketBreadth(selectedBars, recentDates).get(prevDate);
      const yesterdaySetups = screenTomorrowSetups(prevBarsMap, names, industries, cfg, prevBreadth);
      const yesterdayTickers = new Set(yesterdaySetups.map((s) => s.ticker));
      for (const c of result.candidates) {
        c.fromYesterdaySetup = yesterdayTickers.has(c.ticker);
      }
    }

    // 记录信号到数据库，用于后续策略进化
    try {
      if (result.candidates.length > 0) {
        const db = getDb();
        const signalDate = `${tradeDate.slice(0, 4)}-${tradeDate.slice(4, 6)}-${tradeDate.slice(6, 8)}`;
        await db.insert(schema.strategySignals).values(
          result.candidates.map((c) => ({
            strategyName: cfg.entryMode || "breakout",
            ticker: c.ticker,
            name: c.name,
            industry: c.industry === "-" ? null : c.industry,
            signalDate: new Date(signalDate),
            tradeDate: new Date(signalDate),
            entryPrice: String(c.entryPrice),
            triggerGapPct: String(c.distanceToHigh),
            totalScore: String(c.totalScore),
            subScores: JSON.stringify(c.scores),
            paramsSnapshot: JSON.stringify({ ...input, tradeDate }),
            operability: c.fromYesterdaySetup ? "预埋命中" : "突破候选",
          })),
        );
      }
    } catch (e: any) {
      console.warn("[momentumPullback.screen] 记录信号失败:", e.message);
    }

    console.log(
      `[momentumPullback.screen] date=${tradeDate} ` +
        `entryMode=${cfg.entryMode} minTotalScore=${cfg.minTotalScore} ` +
        `minIndustryRankPct=${cfg.minIndustryRankPct} minMarketAdvancerRatio=${cfg.minMarketAdvancerRatio} ` +
        `screened=${result.totalScreened} candidates=${result.candidates.length} ` +
        `fromYesterday=${result.candidates.filter((c) => c.fromYesterdaySetup).length} ` +
        `duration=${Date.now() - start}ms`,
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

    const { overall } = result;
    console.log(
      `[momentumPullback.walkForward] ${startDate}~${endDate} ` +
        `entryMode=${cfg.entryMode} exitMode=${cfg.exitMode} ` +
        `lookback=${cfg.lookbackDays} min10DayReturn=${cfg.min10DayReturn} ` +
        `minVolumeExpansion=${cfg.minVolumeExpansion} minTotalScore=${cfg.minTotalScore} ` +
        `minIndustryRankPct=${cfg.minIndustryRankPct} minMarketAdvancerRatio=${cfg.minMarketAdvancerRatio} ` +
        `signals=${result.totalSignals} ` +
        `winRateOpen=${overall.winRateOpen.toFixed(1)}% avgOpenReturn=${overall.avgOpenReturn.toFixed(2)}% ` +
        `winRateClose=${overall.winRateClose.toFixed(1)}% avgCloseReturn=${overall.avgCloseReturn.toFixed(2)}% ` +
        `maxDrawdownOpen=${overall.maxDrawdownOpen.toFixed(2)}% ` +
        `duration=${Date.now() - start}ms`,
    );
    return result;
  }),

  setupBacktest: publicQuery.input(walkForwardInputSchema).query(async ({ input }): Promise<SetupBacktestResult> => {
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

    let startIdx = allDates.findIndex((d) => d <= startDate);
    const endIdx = allDates.findIndex((d) => d <= endDate);
    if (startIdx === -1 || endIdx === -1 || endIdx + 1 >= allDates.length) {
      throw new Error("无法获取区间交易日历");
    }
    if (allDates[startIdx] < startDate && startIdx > 0) {
      startIdx -= 1;
    }
    const bufferDays = Math.max(params.lookbackDays + 10, 60);
    const bufferIdx = Math.min(allDates.length - 1, startIdx + bufferDays);
    const tradeDates = allDates.slice(endIdx, startIdx + 1).reverse();
    const fetchDates = allDates.slice(endIdx, bufferIdx + 1).reverse();

    const marketBars = await fetchMarketDailyHistory(fetchDates);
    const { names, industries } = await fetchStockBasicMaps();

    const cfg: ScreenerConfig = {
      tradeDate: startDate,
      ...params,
      weights: input.weights,
      backtestDays: 240,
    };

    const result = runSetupBacktest(marketBars, names, industries, cfg, tradeDates);

    console.log(
      `[momentumPullback.setupBacktest] ${startDate}~${endDate} ` +
        `setups=${result.totalSetups} hit=${result.hitCount} ` +
        `hitRate=${result.hitRate.toFixed(1)}% avgTReturn=${result.avgTReturn}% ` +
        `avgHitReturn=${result.avgHitReturn}% duration=${Date.now() - start}ms`,
    );
    return result;
  }),

  tomorrowSetups: publicQuery.input(inputSchema).query(async ({ input }): Promise<TomorrowSetup[]> => {
    const start = Date.now();
    const baseDate = input.tradeDate || (await getLatestTradeDateWithData());
    const setupDate = await getNextTradeDate(baseDate);
    if (!setupDate) {
      throw new Error(`无法获取 ${baseDate} 之后的下一个交易日`);
    }

    // 尝试加载优化参数；失败则使用用户传入/默认参数
    let effectiveInput = { ...input };
    try {
      const db = getDb();
      const row = await db
        .select()
        .from(schema.paramOptimizationHistory)
        .where(eq(schema.paramOptimizationHistory.strategyName, "breakoutSetup"))
        .orderBy(desc(schema.paramOptimizationHistory.id))
        .limit(1);
      if (row.length > 0) {
        const optimized = JSON.parse(row[0].params) as Partial<ScreenerConfig>;
        effectiveInput = { ...effectiveInput, ...optimized };
      }
    } catch (e: any) {
      console.warn("[tomorrowSetups] 加载优化参数失败:", e.message);
    }

    // 多取 lookbackDays + 10 个历史交易日，保证指标计算足够
    const daysBack = Math.max(effectiveInput.lookbackDays + 10, 90);
    const allDates = await getTradeCalendar(daysBack);
    const idx = allDates.findIndex((d) => d <= baseDate);
    if (idx === -1) throw new Error("无法获取交易日历");
    const fetchDates = allDates.slice(idx, idx + effectiveInput.lookbackDays + 10).filter((d) => d <= baseDate);
    if (fetchDates.length === 0) throw new Error("无法获取历史交易日");

    const marketBars = await fetchMarketDailyHistory(fetchDates);
    const { names, industries } = await fetchStockBasicMaps();

    // 计算T日（最新数据日）市场广度
    const tradeDateBreadth = computeMarketBreadth(marketBars, fetchDates).get(baseDate);

    // 按10日涨幅粗筛，减少计算量
    const withReturn10d: { ticker: string; return10d: number }[] = [];
    for (const [ticker, bars] of marketBars) {
      if (bars.length < 11) continue;
      const ret = ((bars[bars.length - 1].close - bars[bars.length - 11].close) / bars[bars.length - 11].close) * 100;
      withReturn10d.push({ ticker, return10d: ret });
    }
    withReturn10d.sort((a, b) => b.return10d - a.return10d);
    const selectedTickers = withReturn10d.slice(0, effectiveInput.universeSize).map((x) => x.ticker);

    const selectedBars = new Map<string, MarketBar[]>();
    for (const t of selectedTickers) {
      const bars = marketBars.get(t);
      if (bars) selectedBars.set(t, bars);
    }

    const cfg: ScreenerConfig = {
      ...effectiveInput,
      tradeDate: setupDate,
      entryMode: "breakoutSetup",
      weights: effectiveInput.weights,
    };

    const setups = screenTomorrowSetups(selectedBars, names, industries, cfg, tradeDateBreadth);

    // 记录信号到数据库，用于后续策略进化
    try {
      if (setups.length > 0) {
        const db = getDb();
        const signalDate = `${baseDate.slice(0, 4)}-${baseDate.slice(4, 6)}-${baseDate.slice(6, 8)}`;
        const tradeDateStr = `${setupDate.slice(0, 4)}-${setupDate.slice(4, 6)}-${setupDate.slice(6, 8)}`;
        await db.insert(schema.strategySignals).values(
          setups.map((s) => ({
            strategyName: "breakoutSetup",
            ticker: s.ticker,
            name: s.name,
            industry: s.industry === "-" ? null : s.industry,
            signalDate: new Date(signalDate),
            tradeDate: new Date(tradeDateStr),
            entryPrice: String(s.triggerPrice),
            triggerGapPct: String(s.triggerGapPct),
            totalScore: String(s.totalScore),
            subScores: JSON.stringify(s.scores),
            paramsSnapshot: JSON.stringify({
              ...effectiveInput,
              entryMode: "breakoutSetup",
              tradeDate: setupDate,
            }),
            operability: s.operability,
          })),
        );
      }
    } catch (e: any) {
      console.warn("[momentumPullback.tomorrowSetups] 记录信号失败:", e.message);
    }

    console.log(
      `[momentumPullback.tomorrowSetups] base=${baseDate} setup=${setupDate} ` +
        `minTotalScore=${cfg.minTotalScore} minMarketAdvancerRatio=${cfg.minMarketAdvancerRatio} ` +
        `setups=${setups.length} duration=${Date.now() - start}ms`,
    );
    return setups;
  }),

  optimizeBreakoutSetup: publicQuery.query(async (): Promise<OptimizedParams> => {
    const start = Date.now();
    clearTradeCalendarCache();

    const allDates = await getTradeCalendar(180);
    if (allDates.length < 30) {
      throw new Error("交易日数据不足");
    }

    // 取最近 40 个交易日用于优化，保证每日任务在合理时间内完成
    const tradeDates = allDates.slice(0, Math.min(40, allDates.length)).reverse();
    const fetchDates = allDates.slice(0, Math.min(55, allDates.length)).reverse();

    const marketBars = await fetchMarketDailyHistory(fetchDates);
    const { names, industries } = await fetchStockBasicMaps();

    const optimized = await optimizeBreakoutSetupParams(marketBars, names, industries, tradeDates, DAILY_PARAM_SPACE);

    // 平滑参数
    const db = getDb();
    const recentHistory = await db
      .select({ params: schema.paramOptimizationHistory.params })
      .from(schema.paramOptimizationHistory)
      .where(eq(schema.paramOptimizationHistory.strategyName, "breakoutSetup"))
      .orderBy(desc(schema.paramOptimizationHistory.id))
      .limit(4);

    const recentParams = recentHistory
      .map((h) => {
        try {
          return JSON.parse(h.params) as Partial<ScreenerConfig>;
        } catch {
          return null;
        }
      })
      .filter((p): p is Partial<ScreenerConfig> => p !== null);

    const smoothed = smoothParams(optimized.params, recentParams);

    // 保存优化结果
    const today = new Date();
    const optimizedDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    await db.insert(schema.paramOptimizationHistory).values({
      strategyName: "breakoutSetup",
      optimizedDate: new Date(optimizedDate),
      params: JSON.stringify(smoothed),
      metrics: JSON.stringify(optimized.metrics),
      backtestStartDate: new Date(
        `${optimized.backtestStartDate.slice(0, 4)}-${optimized.backtestStartDate.slice(4, 6)}-${optimized.backtestStartDate.slice(6, 8)}`,
      ),
      backtestEndDate: new Date(
        `${optimized.backtestEndDate.slice(0, 4)}-${optimized.backtestEndDate.slice(4, 6)}-${optimized.backtestEndDate.slice(6, 8)}`,
      ),
    });

    console.log(
      `[momentumPullback.optimizeBreakoutSetup] sharpe=${optimized.metrics.sharpeRatio} ` +
        `winRate=${optimized.metrics.nextCloseWinRate.toFixed(1)}% ` +
        `duration=${Date.now() - start}ms`,
    );

    return {
      ...optimized,
      params: smoothed,
    };
  }),

  getOptimizedParams: publicQuery.query(async (): Promise<OptimizedParams | null> => {
    const db = getDb();
    const row = await db
      .select()
      .from(schema.paramOptimizationHistory)
      .where(eq(schema.paramOptimizationHistory.strategyName, "breakoutSetup"))
      .orderBy(desc(schema.paramOptimizationHistory.id))
      .limit(1);

    if (row.length === 0) return null;

    return {
      params: JSON.parse(row[0].params) as Partial<ScreenerConfig>,
      metrics: JSON.parse(row[0].metrics) as import("../lib/momentum-pullback/optimizer").OptimizationMetrics,
      backtestStartDate: row[0].backtestStartDate.toISOString().slice(0, 10).replace(/-/g, ""),
      backtestEndDate: row[0].backtestEndDate.toISOString().slice(0, 10).replace(/-/g, ""),
    };
  }),

  strategyFeedback: publicQuery.query(async (): Promise<StrategyFeedback | null> => {
    return generateStrategyFeedback("breakoutSetup", 7);
  }),
});
