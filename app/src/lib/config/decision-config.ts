/**
 * 投资决策权重配置（前后端共用）
 * 默认权重：技术 45%、情绪 25%、基本面 30%。
 * 支持根据市场压力状态、数据可用性以及投资风格动态调整，
 * 避免在极端行情、数据缺失或不同风格下仍然依赖固定权重。
 */

export interface DecisionWeights {
  technical: number;
  sentiment: number;
  fundamental: number;
}

export const DEFAULT_DECISION_WEIGHTS: DecisionWeights = {
  technical: 0.45,
  sentiment: 0.25,
  fundamental: 0.30,
};

export type InvestmentStyle = "balanced" | "value" | "growth" | "technical";

export const STYLE_BASE_WEIGHTS: Record<InvestmentStyle, DecisionWeights> = {
  balanced: DEFAULT_DECISION_WEIGHTS,
  // 价值投资：更看重基本面安全与估值
  value: { technical: 0.30, sentiment: 0.20, fundamental: 0.50 },
  // 成长投资：基本面与情绪并重，技术辅助
  growth: { technical: 0.30, sentiment: 0.35, fundamental: 0.35 },
  // 技术/动量投资：价格行为优先
  technical: { technical: 0.60, sentiment: 0.25, fundamental: 0.15 },
};

export interface MarketStressLike {
  level: "normal" | "elevated" | "extreme";
}

export interface DataAvailabilityLike {
  sentiment?: boolean;
  fundamental?: boolean;
}

function normalizeWeights(w: DecisionWeights): DecisionWeights {
  const total = w.technical + w.sentiment + w.fundamental;
  if (total <= 0) return { ...DEFAULT_DECISION_WEIGHTS };
  const t = Math.round((w.technical / total) * 10000) / 10000;
  const s = Math.round((w.sentiment / total) * 10000) / 10000;
  const f = Math.round((1 - t - s) * 10000) / 10000;
  return { technical: t, sentiment: s, fundamental: f };
}

/**
 * 根据市场压力、数据可用性与投资风格生成动态权重。
 * 调整逻辑：
 * - 极端/紧张行情：提高技术面权重（价格行为优先），降低情绪与基本面权重；
 * - 情绪数据缺失：降低情绪权重，均摊到技术与基本面；
 * - 基本面数据缺失：降低基本面权重，均摊到技术与情绪；
 * - 投资风格：价值/成长/技术分别使用不同的基础权重；
 * - 最终归一化，确保三者之和为 1。
 */
export function getAdaptiveDecisionWeights(
  marketStress?: MarketStressLike,
  dataAvailability?: DataAvailabilityLike,
  style?: InvestmentStyle,
  base?: DecisionWeights,
): DecisionWeights {
  const weights = style && STYLE_BASE_WEIGHTS[style]
    ? { ...STYLE_BASE_WEIGHTS[style] }
    : base
    ? { ...base }
    : { ...DEFAULT_DECISION_WEIGHTS };

  // 1. 市场压力调整
  if (marketStress?.level === "extreme") {
    weights.technical += 0.15;
    weights.sentiment -= 0.05;
    weights.fundamental -= 0.10;
  } else if (marketStress?.level === "elevated") {
    weights.technical += 0.08;
    weights.sentiment -= 0.03;
    weights.fundamental -= 0.05;
  }

  // 2. 数据可用性调整：缺失的维度权重均摊到其他可用维度
  const sentimentMissing = dataAvailability?.sentiment === false;
  const fundamentalMissing = dataAvailability?.fundamental === false;
  const available = {
    technical: true,
    sentiment: !sentimentMissing,
    fundamental: !fundamentalMissing,
  };
  const missingWeight =
    (sentimentMissing ? weights.sentiment : 0) +
    (fundamentalMissing ? weights.fundamental : 0);
  const availableCount = Number(available.technical) + Number(available.sentiment) + Number(available.fundamental);
  if (missingWeight > 0 && availableCount > 0) {
    const add = missingWeight / availableCount;
    if (available.technical) weights.technical += add;
    if (available.sentiment) weights.sentiment += add;
    if (available.fundamental) weights.fundamental += add;
  }
  if (sentimentMissing) weights.sentiment = 0;
  if (fundamentalMissing) weights.fundamental = 0;

  return normalizeWeights(weights);
}
