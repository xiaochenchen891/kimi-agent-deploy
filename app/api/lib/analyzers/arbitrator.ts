/**
 * 信号一致性仲裁器
 * 当技术面、情绪面、基本面、风控信号冲突时，给出一致性评分与保守建议。
 */

import type { ActionType, DecisionDimension, SignalArbitration } from "@/types/decision";

export interface ArbitrationInput {
  technical: number;
  sentiment?: number;
  fundamental?: number;
  risk?: number;
  hasTechnical: boolean;
  hasSentiment: boolean;
  hasFundamental: boolean;
}

function direction(score: number): "bullish" | "bearish" | "neutral" {
  if (score >= 60) return "bullish";
  if (score <= 40) return "bearish";
  return "neutral";
}

function actionFromScore(score: number): ActionType {
  if (score >= 80) return "strong_buy";
  if (score >= 65) return "buy";
  if (score >= 50) return "hold";
  if (score >= 35) return "hold";
  return "sell";
}

export function arbitrateSignals(input: ArbitrationInput): SignalArbitration {
  // 风险分越低越利好，反转后参与一致性计算
  const riskBias = input.risk !== undefined ? 100 - input.risk : 50;
  const dims: { key: DecisionDimension; score: number; has: boolean }[] = [
    { key: "technical", score: input.technical, has: input.hasTechnical },
    { key: "sentiment", score: input.sentiment ?? 50, has: input.hasSentiment },
    { key: "fundamental", score: input.fundamental ?? 50, has: input.hasFundamental },
    { key: "risk", score: riskBias, has: input.risk !== undefined },
  ];

  const active = dims.filter((d) => d.has);
  const scores = active.map((d) => d.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const range = max - min;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((s, v) => s + (v - avg) ** 2, 0) / scores.length;
  const std = Math.sqrt(variance);

  // consistency: 100 when all equal, drops as range/std grow
  let consistencyScore = Math.max(0, 100 - range * 1.5 - std * 1.5);
  consistencyScore = Math.round(consistencyScore);

  // reliability weights: missing dims get 0; otherwise equal weight
  const baseWeight = active.length > 0 ? 1 / active.length : 0;
  const reliabilityWeights = {
    technical: input.hasTechnical ? baseWeight : 0,
    sentiment: input.hasSentiment ? baseWeight : 0,
    fundamental: input.hasFundamental ? baseWeight : 0,
    risk: input.risk !== undefined ? baseWeight : 0,
  };

  const reasons: string[] = [];

  if (active.length < 3) {
    const missing = dims.filter((d) => !d.has).map((d) => d.key);
    reasons.push(`${missing.join("、")} 数据缺失，决策依据不完整`);
  }

  if (range > 30) {
    reasons.push(`多维度信号分歧较大（极差 ${range.toFixed(0)} 分），一致性下降至 ${consistencyScore}%`);
  } else if (consistencyScore < 70) {
    reasons.push(`多维度信号一致性一般（${consistencyScore}%），建议降低仓位或观望`);
  }

  // Detect directional conflicts
  const bullish = active.filter((d) => direction(d.score) === "bullish").map((d) => d.key);
  const bearish = active.filter((d) => direction(d.score) === "bearish").map((d) => d.key);
  if (bullish.length > 0 && bearish.length > 0) {
    reasons.push(`${bullish.join("、")} 偏多，${bearish.join("、")} 偏空，方向冲突`);
  }

  // Conservative action: lower score when inconsistent
  const penalty = Math.max(0, (50 - consistencyScore) / 2);
  const adjustedScore = Math.max(0, Math.min(100, avg - penalty));
  const conservativeAction = actionFromScore(adjustedScore);

  return {
    consistencyScore,
    reliabilityWeights,
    conservativeAction,
    reasons,
  };
}
