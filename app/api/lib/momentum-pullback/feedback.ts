/**
 * 策略自我进化反馈引擎
 * 对比优化器回测指标与实际信号收益，给出调参建议。
 */

import { getDb } from "../../queries/connection";
import * as schema from "@db/schema";
import { desc, eq, and, gte } from "drizzle-orm";

export interface StrategyFeedback {
  strategyName: string;
  periodStart: string;
  periodEnd: string;
  // 优化器预测（来自 param_optimization_history）
  predictedWinRate: number;
  predictedAvgReturn: number;
  predictedSharpe: number;
  // 实际结果（来自 strategy_outcomes）
  actualSignals: number;
  actualHits: number;
  actualHitRate: number;
  actualAvgNextOpenReturn: number;
  actualAvgNextCloseReturn: number;
  actualWinRateOpen: number;
  actualWinRateClose: number;
  // 偏差
  winRateBias: number;
  returnBias: number;
  // 建议
  suggestions: string[];
}

function avg(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export async function generateStrategyFeedback(
  strategyName = "breakoutSetup",
  daysBack = 7,
): Promise<StrategyFeedback | null> {
  const db = getDb();

  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - daysBack);

  const startSql = start.toISOString().slice(0, 10);
  const endSql = end.toISOString().slice(0, 10);

  // 取最近一次的优化记录作为"预测"
  const optimized = await db
    .select()
    .from(schema.paramOptimizationHistory)
    .where(eq(schema.paramOptimizationHistory.strategyName, strategyName))
    .orderBy(desc(schema.paramOptimizationHistory.id))
    .limit(1);

  let predictedWinRate = 0;
  let predictedAvgReturn = 0;
  let predictedSharpe = 0;

  if (optimized.length > 0) {
    try {
      const metrics = JSON.parse(optimized[0].metrics) as {
        nextCloseWinRate?: number;
        avgNextCloseReturn?: number;
        sharpeRatio?: number;
      };
      predictedWinRate = metrics.nextCloseWinRate ?? 0;
      predictedAvgReturn = metrics.avgNextCloseReturn ?? 0;
      predictedSharpe = metrics.sharpeRatio ?? 0;
    } catch {
      // ignore
    }
  }

  // 取最近 N 天的实际 outcome
  const outcomes = await db
    .select()
    .from(schema.strategyOutcomes)
    .where(
      and(
        eq(schema.strategyOutcomes.strategyName, strategyName),
        gte(schema.strategyOutcomes.signalDate, new Date(startSql)),
      ),
    );

  if (outcomes.length === 0) {
    return null;
  }

  const hits = outcomes.filter((o) => o.actualHit === 1);
  const hitReturnsOpen = hits.map((o) => Number(o.actualNextOpenReturn));
  const hitReturnsClose = hits.map((o) => Number(o.actualNextCloseReturn));

  const actualSignals = outcomes.length;
  const actualHits = hits.length;
  const actualHitRate = actualSignals ? (actualHits / actualSignals) * 100 : 0;
  const actualAvgNextOpenReturn = avg(hitReturnsOpen);
  const actualAvgNextCloseReturn = avg(hitReturnsClose);
  const actualWinRateOpen = hitReturnsOpen.length
    ? (hitReturnsOpen.filter((r) => r > 0).length / hitReturnsOpen.length) * 100
    : 0;
  const actualWinRateClose = hitReturnsClose.length
    ? (hitReturnsClose.filter((r) => r > 0).length / hitReturnsClose.length) * 100
    : 0;

  const winRateBias = actualWinRateClose - predictedWinRate;
  const returnBias = actualAvgNextCloseReturn - predictedAvgReturn;

  const suggestions: string[] = [];

  if (actualSignals < daysBack * 0.3) {
    suggestions.push("最近信号数量偏少，建议放宽 minTotalScore 或 minSetupGapPct 以增加候选");
  }

  if (winRateBias < -10) {
    suggestions.push("实际胜率明显低于回测预测，建议收紧评分阈值或提高 minTrendScore");
  } else if (winRateBias > 10) {
    suggestions.push("实际胜率高于预测，当前参数偏保守，可适当放宽以获取更多信号");
  }

  if (returnBias < -1) {
    suggestions.push("实际平均收益低于预测，检查是否高估了 breakoutVolumeRatio 或止损条件");
  }

  if (predictedSharpe > 1 && actualWinRateClose < 50) {
    suggestions.push("回测夏普高但实际胜率不足，可能存在过拟合，建议缩短优化窗口或扩大参数空间");
  }

  if (suggestions.length === 0) {
    suggestions.push("预测与实际基本吻合，当前参数处于较优区间");
  }

  return {
    strategyName,
    periodStart: startSql,
    periodEnd: endSql,
    predictedWinRate,
    predictedAvgReturn,
    predictedSharpe,
    actualSignals,
    actualHits,
    actualHitRate,
    actualAvgNextOpenReturn,
    actualAvgNextCloseReturn,
    actualWinRateOpen,
    actualWinRateClose,
    winRateBias,
    returnBias,
    suggestions,
  };
}
