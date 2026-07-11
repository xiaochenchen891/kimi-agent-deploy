/**
 * 突破预埋策略参数优化器
 * 用最近 N 个交易日数据网格搜索，选出夏普比率最高的参数组合。
 */

import { runSetupBacktest } from "./screener";
import type { ScreenerConfig, SetupBacktestResult, MarketBar } from "./types";

export interface ParamSpace {
  topCount: number[];
  minSetupGapPct: number[];
  maxSetupGapPct: number[];
  breakoutVolumeRatio: number[];
  stopLossLow: boolean[];
  minTotalScore: number[];
  minTrendScore: number[];
  minIndustryRankPct: number[];
  limitUpPenalty: number[];
  minMarketAdvancerRatio?: number[];
  weights: { trend: number; breakout: number; volume: number; sector: number }[];
}

export interface OptimizedParams {
  params: Partial<ScreenerConfig>;
  metrics: OptimizationMetrics;
  backtestStartDate: string;
  backtestEndDate: string;
}

export interface OptimizationMetrics {
  totalSetups: number;
  hitCount: number;
  hitRate: number;
  avgNextOpenReturn: number;
  nextOpenWinRate: number;
  avgNextCloseReturn: number;
  nextCloseWinRate: number;
  sharpeRatio: number;
  maxDrawdown: number;
}

export const DEFAULT_PARAM_SPACE: ParamSpace = {
  topCount: [10, 15, 20, 30],
  minSetupGapPct: [0.3, 0.5, 1.0, 1.5],
  maxSetupGapPct: [3, 5, 7],
  breakoutVolumeRatio: [0.8, 1.0, 1.2, 1.5],
  stopLossLow: [true, false],
  minTotalScore: [60, 65, 70, 75],
  minTrendScore: [55, 60, 65],
  minIndustryRankPct: [0, 20, 30],
  limitUpPenalty: [0, 20, 30, 50],
  weights: [
    { trend: 0.5, breakout: 0.3, volume: 0.15, sector: 0.05 },
    { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    { trend: 0.35, breakout: 0.35, volume: 0.2, sector: 0.1 },
  ],
};

/**
 * 每日自动优化使用的轻量参数空间。
 * 第一阶段先用 48 组核心参数快速验证性能，后续再逐步扩展。
 * 聚焦当前最佳经验区间：触发距离 0.5%-1%、总分 80-85、止损+放量≥1.0。
 */
export const DAILY_PARAM_SPACE: ParamSpace = {
  topCount: [20, 30],
  minSetupGapPct: [0.5, 1.0],
  maxSetupGapPct: [5],
  breakoutVolumeRatio: [1.0, 1.2],
  stopLossLow: [true],
  minTotalScore: [60, 65, 70, 75, 80],
  minTrendScore: [60],
  minIndustryRankPct: [0, 20],
  limitUpPenalty: [30],
  minMarketAdvancerRatio: [0], // 与明日预埋单实际使用保持一致，不额外过滤市场广度
  weights: [
    { trend: 0.5, breakout: 0.3, volume: 0.15, sector: 0.05 },
    { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    { trend: 0.35, breakout: 0.35, volume: 0.2, sector: 0.1 },
  ],
};

function calculateMetrics(result: SetupBacktestResult): OptimizationMetrics {
  const returns = result.signals.filter((s) => s.hit).map((s) => s.nextCloseReturn);
  const avg = returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance = returns.length
    ? returns.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / returns.length
    : 0;
  const std = Math.sqrt(variance);
  const sharpe = std > 0 ? avg / std : 0;
  const maxDrawdown = returns.length ? Math.min(...returns) : 0;

  return {
    totalSetups: result.totalSetups,
    hitCount: result.hitCount,
    hitRate: result.hitRate,
    avgNextOpenReturn: result.avgNextOpenReturn,
    nextOpenWinRate: result.nextOpenWinRate,
    avgNextCloseReturn: result.avgNextCloseReturn,
    nextCloseWinRate: result.nextCloseWinRate,
    sharpeRatio: Number(sharpe.toFixed(3)),
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
  };
}

function scoreMetrics(m: OptimizationMetrics): number {
  // 综合评分：寻找"胜率足够高、收益为正、信号数量适中"的参数
  if (m.hitCount < 5) return -Infinity;
  if (m.avgNextCloseReturn <= 0) return -1000;
  // 胜率低于 55% 时大幅惩罚
  if (m.nextCloseWinRate < 55) return -400 + m.nextCloseWinRate * 2;
  // 信号基数惩罚：日均命中少于 0.5 个则降分
  const dailyHit = m.hitCount / 40;
  const signalPenalty = dailyHit < 0.5 ? (0.5 - dailyHit) * 150 : 0;
  return (
    m.sharpeRatio * 25 +
    m.nextCloseWinRate * 1.0 +
    m.avgNextCloseReturn * 4 -
    Math.abs(m.maxDrawdown) * 0.5 -
    signalPenalty +
    Math.min(m.hitCount, 50) * 2.5
  );
}

function* paramCombinations(space: ParamSpace): Generator<Partial<ScreenerConfig>> {
  const marketAdvancerRatios = space.minMarketAdvancerRatio ?? [0];
  for (const topCount of space.topCount) {
    for (const minGap of space.minSetupGapPct) {
      for (const maxGap of space.maxSetupGapPct) {
        if (minGap >= maxGap) continue;
        for (const volRatio of space.breakoutVolumeRatio) {
          for (const stopLoss of space.stopLossLow) {
            for (const minTotal of space.minTotalScore) {
              for (const minTrend of space.minTrendScore) {
                for (const minIndustry of space.minIndustryRankPct) {
                  for (const penalty of space.limitUpPenalty) {
                    for (const marketRatio of marketAdvancerRatios) {
                      for (const w of space.weights) {
                        yield {
                          topCount,
                          minSetupGapPct: minGap,
                          maxSetupGapPct: maxGap,
                          breakoutVolumeRatio: volRatio,
                          stopLossLow: stopLoss,
                          minTotalScore: minTotal,
                          minTrendScore: minTrend,
                          minIndustryRankPct: minIndustry,
                          limitUpPenalty: penalty,
                          minMarketAdvancerRatio: marketRatio,
                          weights: w,
                        };
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

export async function optimizeBreakoutSetupParams(
  allBars: Map<string, MarketBar[]>,
  names: Map<string, string>,
  industries: Map<string, string>,
  tradeDates: string[],
  space: ParamSpace = DEFAULT_PARAM_SPACE,
): Promise<OptimizedParams> {
  const start = Date.now();

  if (tradeDates.length < 30) {
    throw new Error("交易日数据不足，至少需要 30 个交易日");
  }

  const backtestStartDate = tradeDates[1];
  const backtestEndDate = tradeDates[tradeDates.length - 2];

  const baseParams: Partial<ScreenerConfig> = {
    backtestDays: 240,
    universeSize: 300,
    lookbackDays: 20,
    minSlopeAngle: 40,
    minVolumeExpansion: 1.2,
    minBodySize: 2,
    min10DayReturn: 20,
    max10DayReturn: 80,
    stopLossPct: -3,
    takeProfitPct: 0,
    entryMode: "breakoutSetup",
    exitMode: "nextOpen",
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
    excludeSt: true,
    minPrice: 5,
    excludeLimitUp: false,
    minAmount: 100000000,
    maxEntryGapPct: 5,
    minMarketAdvancerRatio: 0,
  };

  let bestScore = -Infinity;
  let bestParams: Partial<ScreenerConfig> = {};
  let bestMetrics: OptimizationMetrics = {
    totalSetups: 0,
    hitCount: 0,
    hitRate: 0,
    avgNextOpenReturn: 0,
    nextOpenWinRate: 0,
    avgNextCloseReturn: 0,
    nextCloseWinRate: 0,
    sharpeRatio: 0,
    maxDrawdown: 0,
  };

  let evaluated = 0;
  let lastLog = 0;

  for (const combo of paramCombinations(space)) {
    const cfg: ScreenerConfig = {
      ...baseParams,
      ...combo,
      tradeDate: backtestEndDate,
    } as ScreenerConfig;

    try {
      const result = runSetupBacktest(allBars, names, industries, cfg, tradeDates);
      const metrics = calculateMetrics(result);
      const score = scoreMetrics(metrics);

      if (score > bestScore) {
        bestScore = score;
        bestParams = combo;
        bestMetrics = metrics;
      }
      evaluated++;
      if (evaluated - lastLog >= 10) {
        console.log(`[optimizer] 已评估 ${evaluated} 组，当前最佳夏普=${bestMetrics.sharpeRatio}`);
        lastLog = evaluated;
      }
    } catch (e: any) {
      console.warn("[optimizer] 参数组合回测失败:", e.message);
    }

    // 每评估一组后让出事件循环，避免长时间阻塞主线程
    if (evaluated % 5 === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  console.log(
    `[optimizer] 评估 ${evaluated} 组参数，最佳夏普=${bestMetrics.sharpeRatio} ` +
      `胜率=${bestMetrics.nextCloseWinRate.toFixed(1)}% ` +
      `收益=${bestMetrics.avgNextCloseReturn.toFixed(2)}% ` +
      `duration=${Date.now() - start}ms`,
  );

  return {
    params: bestParams,
    metrics: bestMetrics,
    backtestStartDate,
    backtestEndDate,
  };
}

/**
 * 对优化结果做 5 日移动平均，避免参数每日剧烈跳动。
 */
export function smoothParams(
  latest: Partial<ScreenerConfig>,
  history: Partial<ScreenerConfig>[],
): Partial<ScreenerConfig> {
  if (history.length === 0) return latest;

  const window = [...history.slice(-4), latest];
  const numericKeys = [
    "topCount",
    "minSetupGapPct",
    "maxSetupGapPct",
    "breakoutVolumeRatio",
    "minTotalScore",
    "minTrendScore",
    "minIndustryRankPct",
    "limitUpPenalty",
    "minMarketAdvancerRatio",
  ] as const;

  const smoothed: Partial<ScreenerConfig> = { ...latest };

  for (const key of numericKeys) {
    const values = window
      .map((p) => p[key])
      .filter((v): v is number => typeof v === "number");
    if (values.length > 0) {
      (smoothed as any)[key] = Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
    }
  }

  // stopLossLow 取最近 5 天多数值
  const boolValues = window.map((p) => p.stopLossLow).filter((v): v is boolean => typeof v === "boolean");
  if (boolValues.length > 0) {
    smoothed.stopLossLow = boolValues.filter(Boolean).length >= boolValues.length / 2;
  }

  // weights 取最近平均
  const weightHistory = window
    .map((p) => p.weights)
    .filter((w): w is { trend: number; breakout: number; volume: number; sector: number } => !!w);
  if (weightHistory.length > 0) {
    smoothed.weights = {
      trend: Number((weightHistory.reduce((s, w) => s + w.trend, 0) / weightHistory.length).toFixed(2)),
      breakout: Number((weightHistory.reduce((s, w) => s + w.breakout, 0) / weightHistory.length).toFixed(2)),
      volume: Number((weightHistory.reduce((s, w) => s + w.volume, 0) / weightHistory.length).toFixed(2)),
      sector: Number((weightHistory.reduce((s, w) => s + w.sector, 0) / weightHistory.length).toFixed(2)),
    };
  }

  return smoothed;
}
