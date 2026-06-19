/**
 * 投资决策引擎
 * 综合技术面、市场情绪面、基本面评分，结合用户当前仓位、风控上下文、
 * 数据质量、市场压力与信号仲裁，输出可解释的操作建议。
 */

import type { ActionType, DecisionOutput, DecisionFactor, RiskContext, DataQualityReport, MarketStress } from "@/types/decision";
import type { TechnicalAnalysis } from "./technical";
import type { SentimentAnalysis } from "./sentiment";
import type { FundamentalAnalysis } from "./fundamental";
import { arbitrateSignals } from "./arbitrator";
import { checkDataQuality } from "@/lib/data-quality";
import { getAdaptiveDecisionWeights, type DecisionWeights, type InvestmentStyle, DEFAULT_DECISION_WEIGHTS } from "@/lib/config/decision-config";

export type { ActionType, DecisionOutput } from "@/types/decision";

export interface DecisionInput {
  technical: TechnicalAnalysis;
  sentiment: SentimentAnalysis;
  fundamental: FundamentalAnalysis;
  close: number;
  userPositionPct: number; // 0-100
  riskTolerance?: "low" | "medium" | "high";
  style?: InvestmentStyle;
  riskContext?: RiskContext;
  dataAvailability?: {
    sentiment: boolean;
    fundamental: boolean;
  };
  dataQuality?: DataQualityReport;
  marketStress?: MarketStress;
}

function getActionWeights(
  marketStress?: DecisionInput["marketStress"],
  dataAvailability?: DecisionInput["dataAvailability"],
  style?: InvestmentStyle,
): DecisionWeights {
  return getAdaptiveDecisionWeights(marketStress, dataAvailability, style, DEFAULT_DECISION_WEIGHTS);
}

/**
 * 结合综合评分与用户当前仓位给出动作（方案 B：趋势让利润奔跑）。
 * 核心逻辑：
 *   - 综合分 ≥65 时积极做多，不轻易因仓位高而减仓，让利润奔跑；
 *   - 综合分 50-65 时，只有仓位极高才做 T；
 *   - 综合分 <50 时逐步收紧仓位；
 *   - 加仓：把之前 T 出去的仓位在相对低位买回来；
 *   - 减仓：锁住利润或降低风险；
 *   - 清仓：趋势走坏时离场。
 */
function actionFromScore(score: number, userPct: number): { action: ActionType; label: string; targetPct: number } {
  // 强烈看多：满仓阈值放宽到 90%
  if (score >= 80) {
    if (userPct >= 90) {
      return { action: "hold", label: "持有（已重仓，上升趋势中拿住）", targetPct: userPct };
    }
    return { action: "strong_buy", label: "强烈加仓", targetPct: Math.min(95, userPct + 30) };
  }

  // 看多：满仓阈值放宽到 85%
  if (score >= 65) {
    if (userPct >= 85) {
      return { action: "hold", label: "持有（仓位已足，上升趋势中拿住）", targetPct: userPct };
    }
    return { action: "buy", label: "加仓（买回做T仓位）", targetPct: Math.min(85, userPct + 20) };
  }

  // 中性偏多：只有极高仓位才做 T
  if (score >= 55) {
    if (userPct >= 90) {
      return { action: "reduce", label: "减仓（做T锁住利润）", targetPct: Math.max(50, userPct - 20) };
    }
    return { action: "hold", label: "持有观望", targetPct: userPct };
  }

  // 震荡：仓位较高时减仓
  if (score >= 50) {
    if (userPct >= 85) {
      return { action: "reduce", label: "减仓（做T锁住利润）", targetPct: Math.max(45, userPct - 20) };
    }
    return { action: "hold", label: "持有观望", targetPct: userPct };
  }

  // 中性偏弱
  if (score >= 45) {
    if (userPct >= 80) {
      return { action: "reduce", label: "减仓（降低风险）", targetPct: Math.max(40, userPct - 25) };
    }
    return { action: "hold", label: "持有观望", targetPct: userPct };
  }

  // 偏空
  if (score >= 35) {
    if (userPct >= 70) {
      return { action: "reduce", label: "减仓（降低风险）", targetPct: Math.max(30, userPct - 25) };
    }
    return { action: "hold", label: "持有观望", targetPct: userPct };
  }

  // 看空
  if (userPct > 0) {
    return { action: "sell", label: "清仓", targetPct: 0 };
  }
  return { action: "hold", label: "空仓观望", targetPct: 0 };
}

function riskLevelFromScore(score: number, techScore: number): "low" | "medium" | "high" {
  if (score >= 70 && techScore >= 50) return "low";
  if (score <= 30 || techScore <= 30) return "high";
  return "medium";
}

const ACTION_CONSERVATIVENESS: Record<ActionType, number> = {
  strong_buy: 0,
  buy: 1,
  hold: 2,
  reduce: 3,
  sell: 4,
};

function moreConservativeAction(a: ActionType, b: ActionType): ActionType {
  return ACTION_CONSERVATIVENESS[a] >= ACTION_CONSERVATIVENESS[b] ? a : b;
}

function riskLevelFromRiskScore(riskScore: number): "low" | "medium" | "high" {
  if (riskScore >= 70) return "high";
  if (riskScore <= 30) return "low";
  return "medium";
}

function maxRiskLevel(a: "low" | "medium" | "high", b: "low" | "medium" | "high"): "low" | "medium" | "high" {
  const severity = { low: 0, medium: 1, high: 2 };
  return severity[a] >= severity[b] ? a : b;
}

function getActionLabel(action: ActionType): string {
  switch (action) {
    case "strong_buy":
      return "强烈加仓";
    case "buy":
      return "加仓";
    case "hold":
      return "持有观望";
    case "reduce":
      return "减仓";
    case "sell":
      return "清仓";
  }
}

function directionFromScore(score: number): "bullish" | "bearish" | "neutral" {
  if (score >= 60) return "bullish";
  if (score <= 40) return "bearish";
  return "neutral";
}

function makeFactors(
  technical: TechnicalAnalysis,
  sentiment: SentimentAnalysis,
  fundamental: FundamentalAnalysis,
  riskContext: RiskContext | undefined,
  weights: DecisionWeights,
): DecisionFactor[] {
  const factors: DecisionFactor[] = [
    {
      dimension: "technical",
      direction: directionFromScore(technical.score),
      score: technical.score,
      contribution: Math.round((technical.score - 50) * weights.technical),
      text: `技术面评分 ${technical.score}/100，趋势${
        technical.trend === "up" ? "向上" : technical.trend === "down" ? "向下" : "震荡"
      }`,
    },
    {
      dimension: "sentiment",
      direction: directionFromScore(sentiment.score),
      score: sentiment.score,
      contribution: Math.round((sentiment.score - 50) * weights.sentiment),
      text: `市场情绪面评分 ${sentiment.score}/100`,
    },
    {
      dimension: "fundamental",
      direction: directionFromScore(fundamental.score),
      score: fundamental.score,
      contribution: Math.round((fundamental.score - 50) * weights.fundamental),
      text: `基本面评分 ${fundamental.score}/100（成长${fundamental.growthScore} 盈利${fundamental.qualityScore} 财务安全${fundamental.valueScore}）`,
    },
  ];

  if (riskContext) {
    const direction: "bullish" | "bearish" | "neutral" =
      riskContext.riskScore >= 70 ? "bearish" : riskContext.riskScore <= 30 ? "bullish" : "neutral";
    factors.push({
      dimension: "risk",
      direction,
      score: riskContext.riskScore,
      contribution: direction === "bearish" ? -Math.round((riskContext.riskScore - 50) / 2) : direction === "bullish" ? Math.round((50 - riskContext.riskScore) / 2) : 0,
      text: `个股风险分 ${riskContext.riskScore}/100，${riskContext.warnings.length > 0 ? `存在 ${riskContext.warnings.length} 条预警` : "暂无预警"}`,
    });
  }

  return factors;
}

function buildConflictWarning(dim: { technical: number; sentiment: number; fundamental: number }): string | undefined {
  const scores = [dim.technical, dim.sentiment, dim.fundamental];
  const spread = Math.max(...scores) - Math.min(...scores);
  if (spread > 40) {
    return `技术/情绪/基本面信号分歧较大（极差 ${spread.toFixed(0)} 分），建议降低仓位或观望`;
  }
  return undefined;
}

/**
 * 风控软提示：不改变原始 AI 动作，但给出保守建议与风险说明。
 */
function checkRisk(
  action: ActionType,
  targetPct: number,
  userPositionPct: number,
  close: number,
  riskContext: RiskContext | undefined
): DecisionOutput["riskCheck"] {
  const result: DecisionOutput["riskCheck"] = {
    riskScore: riskContext?.riskScore ?? 0,
    warningLabels: [],
    messages: [],
    suggestedAction: action,
    suggestedTargetPct: targetPct,
  };

  if (!riskContext) {
    result.messages.push("未传入风控上下文，建议结合个股预警与组合仓位综合判断");
    return result;
  }

  result.warningLabels = riskContext.warnings.map((w) => w.type);

  const hasCritical = riskContext.warnings.some((w) => w.level === "critical");
  const criticalTypes = riskContext.warnings.filter((w) => w.level === "critical").map((w) => w.type);

  // 1. 关键警告：建议保守化
  if (hasCritical) {
    result.messages.push(`检测到关键风险：${criticalTypes.join("、")}，建议优先考虑风控`);
    if (["strong_buy", "buy", "hold"].includes(action)) {
      result.suggestedAction = "reduce";
      result.suggestedTargetPct = Math.max(20, userPositionPct - 25);
      result.messages.push("原始建议偏多，但关键风险信号下建议先减仓避险");
    }
  }

  // 2. 风险分偏高：限制加仓
  if (riskContext.riskScore >= 85) {
    result.messages.push(`个股风险分 ${riskContext.riskScore} 极高，建议清仓或空仓观望`);
    result.suggestedAction = "sell";
    result.suggestedTargetPct = 0;
  } else if (riskContext.riskScore >= 70) {
    result.messages.push(`个股风险分 ${riskContext.riskScore} 偏高，建议不再加仓`);
    if (["strong_buy", "buy"].includes(result.suggestedAction)) {
      result.suggestedAction = "hold";
      result.suggestedTargetPct = userPositionPct;
    }
  }

  // 3. 组合仓位上限
  const maxTotal = riskContext.maxTotalPositionPct ?? 90;
  if (riskContext.totalPositionPct > maxTotal) {
    result.messages.push(`组合仓位 ${riskContext.totalPositionPct}% 已超过 ${maxTotal}% 上限，建议优先减仓`);
    if (!["sell", "reduce"].includes(result.suggestedAction)) {
      result.suggestedAction = "reduce";
      result.suggestedTargetPct = Math.max(0, userPositionPct - (riskContext.totalPositionPct - maxTotal));
    }
  } else if (riskContext.totalPositionPct + (result.suggestedTargetPct - userPositionPct) > maxTotal) {
    const cap = Math.max(0, maxTotal - riskContext.totalPositionPct + userPositionPct);
    result.messages.push(`若按建议加仓将突破组合仓位上限 ${maxTotal}%，建议目标仓位不超过 ${cap}%`);
    result.suggestedTargetPct = Math.min(result.suggestedTargetPct, cap);
    if (result.suggestedTargetPct <= userPositionPct && result.suggestedAction === "buy") {
      result.suggestedAction = "hold";
    }
  }

  // 4. 止损价触发
  if (riskContext.stopLossPrice && close > 0 && close <= riskContext.stopLossPrice && userPositionPct > 0) {
    result.messages.push(`当前价 ${close.toFixed(2)} 已触及/跌破止损价 ${riskContext.stopLossPrice.toFixed(2)}`);
    result.suggestedAction = "sell";
    result.suggestedTargetPct = 0;
  }

  result.suggestedTargetPct = Math.max(0, Math.min(100, Math.round(result.suggestedTargetPct)));
  return result;
}

function applyMarketStress(
  riskCheck: DecisionOutput["riskCheck"],
  userPositionPct: number,
  marketStress: MarketStress | undefined
): DecisionOutput["riskCheck"] {
  if (!marketStress) return riskCheck;
  const result = { ...riskCheck };

  if (marketStress.level === "extreme") {
    result.messages.push(`市场处于极端状态：${marketStress.reasons.join("；")}`);
    result.messages.push("极端行情下建议空仓或大幅减仓观望，避免左侧加仓");
    if (userPositionPct > 0) {
      result.suggestedAction = "reduce";
      result.suggestedTargetPct = Math.min(result.suggestedTargetPct, Math.max(0, userPositionPct - 50));
    } else {
      result.suggestedAction = "hold";
      result.suggestedTargetPct = 0;
    }
  } else if (marketStress.level === "elevated") {
    result.messages.push(`市场状态紧张：${marketStress.reasons.join("；")}`);
    if (["strong_buy", "buy"].includes(result.suggestedAction)) {
      result.messages.push("市场紧张时建议暂停加仓，待情绪稳定后再决策");
      result.suggestedAction = "hold";
      result.suggestedTargetPct = userPositionPct;
    }
  }

  if (marketStress.individualLimitMove) {
    result.messages.push("个股触及涨跌停，波动剧烈，不建议追涨/抄底");
    if (["strong_buy", "buy"].includes(result.suggestedAction)) {
      result.suggestedAction = "hold";
      result.suggestedTargetPct = userPositionPct;
    }
  }

  result.suggestedTargetPct = Math.max(0, Math.min(100, Math.round(result.suggestedTargetPct)));
  return result;
}

export function makeDecision(input: DecisionInput): DecisionOutput {
  const { technical, sentiment, fundamental, close, userPositionPct, riskTolerance = "medium", style, riskContext, dataAvailability, dataQuality, marketStress } = input;

  const weights = getActionWeights(marketStress, dataAvailability, style);

  const compositeScore = Math.round(
    technical.score * weights.technical +
    sentiment.score * weights.sentiment +
    fundamental.score * weights.fundamental
  );

  const decision = actionFromScore(compositeScore, userPositionPct);

  // 根据风险厌恶微调仓位
  let targetPositionPct = decision.targetPct;
  if (riskTolerance === "low") {
    targetPositionPct = Math.max(0, targetPositionPct * 0.7);
  } else if (riskTolerance === "high") {
    targetPositionPct = Math.min(100, targetPositionPct * 1.15);
  }
  targetPositionPct = Math.round(targetPositionPct);

  // 置信度：三维分歧越小，置信度越高
  const scores = [technical.score, sentiment.score, fundamental.score];
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / scores.length;
  const agreement = Math.max(0, 100 - Math.sqrt(variance) * 2);
  let confidence = Math.round(agreement * 0.6 + (compositeScore > 50 ? compositeScore : 100 - compositeScore) * 0.4);

  const factors = makeFactors(technical, sentiment, fundamental, riskContext, weights);
  const conflictWarning = buildConflictWarning({ technical: technical.score, sentiment: sentiment.score, fundamental: fundamental.score });

  // 信号仲裁
  const arbitration = arbitrateSignals({
    technical: technical.score,
    sentiment: sentiment.score,
    fundamental: fundamental.score,
    risk: riskContext?.riskScore,
    hasTechnical: true,
    hasSentiment: dataAvailability?.sentiment ?? true,
    hasFundamental: dataAvailability?.fundamental ?? true,
  });
  confidence = Math.round(confidence * (arbitration.consistencyScore / 100));

  // 数据质量：不健康时进一步压低置信度
  const effectiveDataQuality = dataQuality ?? checkDataQuality({ ticker: "", prices: [], volumes: [], close, ret1d: 0, sourceCount: 1 });
  if (!effectiveDataQuality.healthy) {
    confidence = Math.round(confidence * 0.7);
  }

  let riskCheck = checkRisk(decision.action, targetPositionPct, userPositionPct, close, riskContext);
  riskCheck = applyMarketStress(riskCheck, userPositionPct, marketStress);

  // 信号一致性极差时，追加风险提示
  if (arbitration.consistencyScore < 50) {
    riskCheck.messages.push(`信号一致性仅 ${arbitration.consistencyScore}%，${arbitration.reasons[0] ?? "多维度方向冲突"}`);
    if (!["sell", "reduce"].includes(riskCheck.suggestedAction)) {
      riskCheck.suggestedAction = "hold";
      riskCheck.suggestedTargetPct = userPositionPct;
    }
  }

  const weightedTechnical = Math.round(technical.score * weights.technical);
  const weightedSentiment = Math.round(sentiment.score * weights.sentiment);
  const weightedFundamental = Math.round(fundamental.score * weights.fundamental);

  const pct = (w: number) => `${Math.round(w * 100)}%`;
  const evidence = [
    `技术面评分 ${technical.score}/100，趋势${technical.trend === "up" ? "向上" : technical.trend === "down" ? "向下" : "震荡"}`,
    `市场情绪面评分 ${sentiment.score}/100`,
    `基本面评分 ${fundamental.score}/100（成长${fundamental.growthScore} 盈利${fundamental.qualityScore} 财务安全${fundamental.valueScore}）`,
    `综合得分 = ${technical.score}×${pct(weights.technical)} + ${sentiment.score}×${pct(weights.sentiment)} + ${fundamental.score}×${pct(weights.fundamental)} ≈ ${compositeScore}（技术${weightedTechnical} + 情绪${weightedSentiment} + 基本面${weightedFundamental}）`,
    `当前仓位 ${userPositionPct}%，建议调整至 ${targetPositionPct}%`,
    ...technical.evidence,
    ...sentiment.evidence.slice(0, 2),
    ...fundamental.evidence.slice(0, 2),
  ];

  if (riskContext) {
    evidence.push(`个股风险分 ${riskContext.riskScore}/100`);
    if (riskContext.warnings.length > 0) {
      evidence.push(`风险预警：${riskContext.warnings.slice(0, 3).map((w) => w.msg).join("；")}`);
    }
  }

  if (marketStress && marketStress.level !== "normal") {
    evidence.push(`市场状态：${marketStress.level === "extreme" ? "极端" : "紧张"} — ${marketStress.reasons.join("；")}`);
  }

  if (!effectiveDataQuality.healthy) {
    evidence.push(`数据质量异常：${effectiveDataQuality.issues.slice(0, 2).join("；")}`);
  }

  // 最终有效建议：模型原始信号与风控/市场压力建议中取更保守的一方
  const finalAction = moreConservativeAction(decision.action, riskCheck.suggestedAction);
  let finalTargetPositionPct: number;
  if (finalAction === riskCheck.suggestedAction && finalAction === decision.action) {
    finalTargetPositionPct = Math.min(decision.targetPct, riskCheck.suggestedTargetPct);
  } else if (finalAction === riskCheck.suggestedAction) {
    finalTargetPositionPct = riskCheck.suggestedTargetPct;
  } else {
    finalTargetPositionPct = decision.targetPct;
  }
  const finalActionLabel = finalAction === decision.action ? decision.label : getActionLabel(finalAction);

  const trigger =
    finalAction === "buy" || finalAction === "strong_buy"
      ? `价格回调至 ${technical.levels.addPrice.toFixed(2)} 附近或放量突破 ${technical.levels.resistance.toFixed(2)} 时加仓，买回之前做T卖出的仓位`
      : finalAction === "reduce"
      ? `价格涨至 ${technical.levels.reducePrice.toFixed(2)} 附近可减仓做T，守住利润；若跌破 ${technical.levels.stopLoss.toFixed(2)} 则进一步减仓止损`
      : finalAction === "sell"
      ? `价格跌破 ${technical.levels.exitPrice.toFixed(2)} 立即清仓止损`
      : `当前仓位 ${userPositionPct}%，上升趋势中拿住，等待价格明确突破 ${technical.levels.resistance.toFixed(2)} 或回踩 ${technical.levels.addPrice.toFixed(2)} 再做T/加仓`;

  const riskLevel = maxRiskLevel(
    riskLevelFromScore(compositeScore, technical.score),
    riskContext ? riskLevelFromRiskScore(riskContext.riskScore) : "low"
  );

  return {
    action: decision.action,
    actionLabel: decision.label,
    targetPositionPct,
    finalAction,
    finalActionLabel,
    finalTargetPositionPct,
    confidence: Math.max(5, Math.min(95, confidence)),
    riskLevel,
    compositeScore,
    dimension: {
      technical: technical.score,
      sentiment: sentiment.score,
      fundamental: fundamental.score,
    },
    dim: riskContext?.dim,
    signals: riskContext?.signals,
    riskFactors: riskContext?.riskFactors,
    predScore: riskContext?.predScore,
    entryZone: riskContext?.entryZone,
    levels: technical.levels,
    evidence,
    trigger,
    dataAt: new Date().toISOString(),
    technicalBreakdown: technical.breakdown,
    factors,
    conflictWarning,
    riskCheck,
    dataQuality: effectiveDataQuality,
    marketStress: marketStress ?? { level: "normal", reasons: [], individualLimitMove: false },
    arbitration,
    weights,
  };
}
