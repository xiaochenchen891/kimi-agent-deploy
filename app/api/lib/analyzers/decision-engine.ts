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
import { getDecisionEngineConfig } from "../config/decision-engine-config";

export type { ActionType, DecisionOutput } from "@/types/decision";

export interface DecisionInput {
  technical: TechnicalAnalysis;
  sentiment?: SentimentAnalysis;
  fundamental?: FundamentalAnalysis;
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
  const cfg = getDecisionEngineConfig();
  for (const band of cfg.actionBands) {
    if (score >= band.minScore) {
      if (userPct >= band.fullPositionCap) {
        if (band.action === "hold" && band.reducePct) {
          return {
            action: "reduce",
            label: band.fullPositionLabel,
            targetPct: Math.max(band.reduceFloor ?? 0, userPct - band.reducePct),
          };
        }
        return { action: "hold", label: band.fullPositionLabel, targetPct: userPct };
      }
      if (band.action === "hold") {
        return { action: "hold", label: band.label, targetPct: userPct };
      }
      return {
        action: band.action,
        label: band.label,
        targetPct: Math.min(band.maxTarget, userPct + band.addPct),
      };
    }
  }

  // 看空：有持仓清仓，无持仓观望
  if (userPct > 0) {
    return { action: "sell", label: cfg.actionLabels.sell, targetPct: 0 };
  }
  return { action: "hold", label: cfg.actionLabels.hold, targetPct: 0 };
}

function riskLevelFromScore(score: number, techScore: number): "low" | "medium" | "high" {
  const cfg = getDecisionEngineConfig().compositeRiskLevels;
  if (score >= cfg.low.score && techScore >= cfg.low.techScore) return "low";
  if (score <= cfg.high.score || techScore <= cfg.high.techScore) return "high";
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
  const cfg = getDecisionEngineConfig().riskLevels;
  if (riskScore >= cfg.high) return "high";
  if (riskScore <= cfg.low) return "low";
  return "medium";
}

function maxRiskLevel(a: "low" | "medium" | "high", b: "low" | "medium" | "high"): "low" | "medium" | "high" {
  const severity = { low: 0, medium: 1, high: 2 };
  return severity[a] >= severity[b] ? a : b;
}

function getActionLabel(action: ActionType): string {
  return getDecisionEngineConfig().actionLabels[action];
}

function directionFromScore(score: number): "bullish" | "bearish" | "neutral" {
  const cfg = getDecisionEngineConfig().directionThresholds;
  if (score >= cfg.bullish) return "bullish";
  if (score <= cfg.bearish) return "bearish";
  return "neutral";
}

function makeFactors(
  technical: TechnicalAnalysis,
  sentiment: SentimentAnalysis | undefined,
  fundamental: FundamentalAnalysis | undefined,
  hasSentiment: boolean,
  hasFundamental: boolean,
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
  ];

  if (hasSentiment && sentiment) {
    factors.push({
      dimension: "sentiment",
      direction: directionFromScore(sentiment.score),
      score: sentiment.score,
      contribution: Math.round((sentiment.score - 50) * weights.sentiment),
      text: `市场情绪面评分 ${sentiment.score}/100`,
    });
  }

  if (hasFundamental && fundamental) {
    factors.push({
      dimension: "fundamental",
      direction: directionFromScore(fundamental.score),
      score: fundamental.score,
      contribution: Math.round((fundamental.score - 50) * weights.fundamental),
      text: `基本面评分 ${fundamental.score}/100（成长${fundamental.growthScore} 盈利${fundamental.qualityScore} 财务安全${fundamental.valueScore}）`,
    });
  }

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

function buildConflictWarning(dim: { technical: number; sentiment?: number; fundamental?: number }): string | undefined {
  const cfg = getDecisionEngineConfig().conflictWarning;
  const scores = [dim.technical];
  if (dim.sentiment !== undefined) scores.push(dim.sentiment);
  if (dim.fundamental !== undefined) scores.push(dim.fundamental);
  const spread = Math.max(...scores) - Math.min(...scores);
  if (spread > cfg.spreadThreshold) {
    return cfg.template(spread);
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
  const cfg = getDecisionEngineConfig().riskCheck;
  const result: DecisionOutput["riskCheck"] = {
    riskScore: riskContext?.riskScore ?? 0,
    warningLabels: [],
    messages: [],
    suggestedAction: action,
    suggestedTargetPct: targetPct,
  };

  if (!riskContext) {
    result.messages.push(cfg.noContextMessage);
    return result;
  }

  result.warningLabels = riskContext.warnings.map((w) => w.type);

  const hasCritical = riskContext.warnings.some((w) => w.level === "critical");
  const criticalTypes = riskContext.warnings.filter((w) => w.level === "critical").map((w) => w.type);

  // 1. 关键警告：建议保守化（空仓时保持观望，不要建议“减仓”并给出正目标仓位）
  if (hasCritical) {
    result.messages.push(cfg.critical.messageTemplate(criticalTypes));
    if (cfg.critical.actionsToModify.includes(action)) {
      if (userPositionPct === 0) {
        result.suggestedAction = "hold";
        result.suggestedTargetPct = 0;
      } else {
        result.suggestedAction = cfg.critical.targetAction;
        result.suggestedTargetPct = Math.max(cfg.critical.floorPct, userPositionPct - cfg.critical.reduceBy);
        result.messages.push(cfg.critical.followUpMessage);
      }
    }
  }

  // 2. 风险分偏高：限制加仓
  if (riskContext.riskScore >= cfg.riskScore.extreme.threshold) {
    result.messages.push(cfg.riskScore.extreme.messageTemplate(riskContext.riskScore));
    result.suggestedAction = cfg.riskScore.extreme.action;
    result.suggestedTargetPct = 0;
  } else if (riskContext.riskScore >= cfg.riskScore.high.threshold) {
    result.messages.push(cfg.riskScore.high.messageTemplate(riskContext.riskScore));
    if (cfg.riskScore.high.actionsToOverride.includes(result.suggestedAction)) {
      result.suggestedAction = cfg.riskScore.high.action;
      result.suggestedTargetPct = userPositionPct;
    }
  }

  // 3. 组合仓位上限
  const maxTotal = riskContext.maxTotalPositionPct ?? cfg.defaultMaxTotalPositionPct;
  if (riskContext.totalPositionPct > maxTotal) {
    result.messages.push(cfg.overLimitMessage(riskContext.totalPositionPct, maxTotal));
    if (!["sell", "reduce"].includes(result.suggestedAction)) {
      result.suggestedAction = "reduce";
      result.suggestedTargetPct = Math.max(0, userPositionPct - (riskContext.totalPositionPct - maxTotal));
    }
  } else if (riskContext.totalPositionPct + (result.suggestedTargetPct - userPositionPct) > maxTotal) {
    const cap = Math.max(0, maxTotal - riskContext.totalPositionPct + userPositionPct);
    result.messages.push(cfg.wouldExceedMessage(maxTotal, cap));
    result.suggestedTargetPct = Math.min(result.suggestedTargetPct, cap);
    if (result.suggestedTargetPct <= userPositionPct && result.suggestedAction === "buy") {
      result.suggestedAction = "hold";
    }
  }

  // 4. 止损价触发
  if (riskContext.stopLossPrice && close > 0 && close <= riskContext.stopLossPrice && userPositionPct > 0) {
    result.messages.push(cfg.stopLossMessage(close, riskContext.stopLossPrice));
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
  const cfg = getDecisionEngineConfig().marketStress;
  const result = { ...riskCheck };

  if (marketStress.level === "extreme") {
    result.messages.push(...cfg.extreme.messages(marketStress.reasons));
    if (userPositionPct > 0) {
      result.suggestedAction = cfg.extreme.nonEmptyAction;
      result.suggestedTargetPct = Math.min(result.suggestedTargetPct, Math.max(0, userPositionPct - cfg.extreme.reduceBy));
    } else {
      result.suggestedAction = cfg.extreme.emptyAction;
      result.suggestedTargetPct = 0;
    }
  } else if (marketStress.level === "elevated") {
    result.messages.push(cfg.elevated.messageTemplate(marketStress.reasons));
    if (cfg.elevated.actionsToOverride.includes(result.suggestedAction)) {
      result.messages.push(cfg.elevated.followUpMessage);
      result.suggestedAction = cfg.elevated.overrideAction;
      result.suggestedTargetPct = userPositionPct;
    }
  }

  if (marketStress.individualLimitMove) {
    result.messages.push(cfg.individualLimitMove.message);
    if (cfg.individualLimitMove.actionsToOverride.includes(result.suggestedAction)) {
      result.suggestedAction = cfg.individualLimitMove.overrideAction;
      result.suggestedTargetPct = userPositionPct;
    }
  }

  result.suggestedTargetPct = Math.max(0, Math.min(100, Math.round(result.suggestedTargetPct)));
  return result;
}

export function makeDecision(input: DecisionInput): DecisionOutput {
  const { technical, close, userPositionPct, riskTolerance = "medium", style, riskContext, dataAvailability, dataQuality, marketStress } = input;
  const sentiment = input.sentiment;
  const fundamental = input.fundamental;
  const hasSentiment: boolean = !!sentiment && (dataAvailability?.sentiment ?? true);
  const hasFundamental: boolean = !!fundamental && (dataAvailability?.fundamental ?? true);

  const weights = getActionWeights(marketStress, { sentiment: hasSentiment, fundamental: hasFundamental }, style);

  const compositeScore = Math.round(
    technical.score * weights.technical +
    (hasSentiment ? sentiment!.score * weights.sentiment : 0) +
    (hasFundamental ? fundamental!.score * weights.fundamental : 0)
  );

  const decision = actionFromScore(compositeScore, userPositionPct);

  // 根据风险厌恶微调仓位：仅对加仓动作调整目标，避免把 "持有观望" 改成减仓目标
  const deCfg = getDecisionEngineConfig();
  let targetPositionPct = decision.targetPct;
  if (decision.action === "buy" || decision.action === "strong_buy") {
    if (riskTolerance === "low") {
      targetPositionPct = Math.max(0, targetPositionPct * deCfg.riskToleranceMultipliers.low);
    } else if (riskTolerance === "high") {
      targetPositionPct = Math.min(100, targetPositionPct * deCfg.riskToleranceMultipliers.high);
    }
  }
  targetPositionPct = Math.round(targetPositionPct);

  // 置信度：可用维度分歧越小，置信度越高
  const confCfg = deCfg.confidence;
  const scores = [technical.score];
  if (hasSentiment && sentiment) scores.push(sentiment.score);
  if (hasFundamental && fundamental) scores.push(fundamental.score);
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / scores.length;
  const agreement = Math.max(0, 100 - Math.sqrt(variance) * confCfg.varianceMultiplier);
  let confidence = Math.round(
    agreement * confCfg.scoreWeight +
      (compositeScore > 50 ? compositeScore : 100 - compositeScore) * confCfg.inverseScoreWeight
  );

  const factors = makeFactors(technical, sentiment, fundamental, hasSentiment, hasFundamental, riskContext, weights);
  const conflictWarning = buildConflictWarning({ technical: technical.score, sentiment: hasSentiment ? sentiment?.score : undefined, fundamental: hasFundamental ? fundamental?.score : undefined });

  // 信号仲裁
  const arbitration = arbitrateSignals({
    technical: technical.score,
    sentiment: hasSentiment && sentiment ? sentiment.score : undefined,
    fundamental: hasFundamental && fundamental ? fundamental.score : undefined,
    risk: riskContext?.riskScore,
    hasTechnical: true,
    hasSentiment,
    hasFundamental,
  });
  confidence = Math.round(confidence * (arbitration.consistencyScore / 100));

  // 数据质量：不健康时进一步压低置信度
  const effectiveDataQuality = dataQuality ?? checkDataQuality({ ticker: "", prices: [], volumes: [], close, ret1d: 0, sourceCount: 1 });
  if (!effectiveDataQuality.healthy) {
    confidence = Math.round(confidence * confCfg.dataQualityPenalty);
  }

  let riskCheck = checkRisk(decision.action, targetPositionPct, userPositionPct, close, riskContext);
  riskCheck = applyMarketStress(riskCheck, userPositionPct, marketStress);

  // 信号一致性极差时，追加风险提示
  const consistencyCfg = deCfg.consistencyWarning;
  if (arbitration.consistencyScore < consistencyCfg.threshold) {
    riskCheck.messages.push(consistencyCfg.messageTemplate(arbitration.consistencyScore, arbitration.reasons[0]));
    if (!consistencyCfg.actionsToReset.includes(riskCheck.suggestedAction)) {
      riskCheck.suggestedAction = consistencyCfg.resetAction;
      riskCheck.suggestedTargetPct = userPositionPct;
    }
  }

  const weightedTechnical = Math.round(technical.score * weights.technical);
  const weightedSentiment = hasSentiment && sentiment ? Math.round(sentiment.score * weights.sentiment) : 0;
  const weightedFundamental = hasFundamental && fundamental ? Math.round(fundamental.score * weights.fundamental) : 0;

  const evidence: string[] = [
    `技术面评分 ${technical.score}/100，趋势${technical.trend === "up" ? "向上" : technical.trend === "down" ? "向下" : "震荡"}`,
  ];
  if (hasSentiment && sentiment) {
    evidence.push(`市场情绪面评分 ${sentiment.score}/100`);
  } else {
    evidence.push("市场情绪数据未获取，不参与评分");
  }
  if (hasFundamental && fundamental) {
    evidence.push(`基本面评分 ${fundamental.score}/100（成长${fundamental.growthScore} 盈利${fundamental.qualityScore} 财务安全${fundamental.valueScore}）`);
  } else {
    evidence.push("基本面数据未获取，不参与评分");
  }
  const scoreParts = [`技术${weightedTechnical}`];
  if (hasSentiment && sentiment) scoreParts.push(`情绪${weightedSentiment}`);
  if (hasFundamental && fundamental) scoreParts.push(`基本面${weightedFundamental}`);
  evidence.push(`综合得分 ≈ ${compositeScore}(${scoreParts.join(" + ")})`);
  evidence.push(`当前仓位 ${userPositionPct}%，建议调整至 ${targetPositionPct}%`);
  evidence.push(...technical.evidence);
  if (hasSentiment && sentiment) {
    evidence.push(...sentiment.evidence.slice(0, 2));
  }
  if (hasFundamental && fundamental) {
    evidence.push(...fundamental.evidence.slice(0, 2));
  }

  if (riskContext) {
    evidence.push(`个股风险分 ${riskContext.riskScore}/100`);
    if (riskContext.warnings.length > 0) {
      evidence.push(`风险预警：${riskContext.warnings.slice(0, 3).map((w) => w.msg).join("；")}`);
    }
  }

  if (marketStress && marketStress.level !== "normal") {
    evidence.push(`市场状态：${marketStress.level === "extreme" ? "极端" : "紧张"} — ${marketStress.reasons.join("；")}`);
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

  const triggerCfg = deCfg.triggers;
  const trigger =
    finalAction === "buy" || finalAction === "strong_buy"
      ? triggerCfg[finalAction](technical.levels)
      : finalAction === "reduce"
      ? triggerCfg.reduce(technical.levels)
      : finalAction === "sell"
      ? triggerCfg.sell(technical.levels)
      : triggerCfg.hold(technical.levels, userPositionPct);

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
    confidence: Math.max(confCfg.clamp.min, Math.min(confCfg.clamp.max, confidence)),
    riskLevel,
    compositeScore,
    dimension: {
      technical: technical.score,
      sentiment: hasSentiment && sentiment ? sentiment.score : undefined,
      fundamental: hasFundamental && fundamental ? fundamental.score : undefined,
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
    dataIntegrity: technical.dataIntegrity,
    factors,
    conflictWarning,
    riskCheck,
    dataQuality: effectiveDataQuality,
    marketStress: marketStress ?? { level: "normal", reasons: [], individualLimitMove: false },
    arbitration,
    weights,
  };
}
