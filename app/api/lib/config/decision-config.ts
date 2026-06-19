/**
 * 投资决策权重配置
 * 默认权重：技术 45%、情绪 25%、基本面 30%。
 * 支持根据市场压力状态与数据可用性动态调整，避免在极端行情或数据缺失时仍然依赖固定权重。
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

export interface MarketStressLike {
  level: "normal" | "elevated" | "extreme";
}

export interface DataAvailabilityLike {
  sentiment?: boolean;
  fundamental?: boolean;
}

/**
 * 根据市场压力与数据可用性生成动态权重。
 * 调整逻辑：
 * - 极端/紧张行情：提高技术面权重（价格行为优先），降低情绪与基本面权重；
 * - 情绪数据缺失：降低情绪权重，均摊到技术与基本面；
 * - 基本面数据缺失：降低基本面权重，均摊到技术与情绪；
 * - 最终归一化，确保三者之和为 1。
 */
export function getAdaptiveDecisionWeights(
  marketStress?: MarketStressLike,
  dataAvailability?: DataAvailabilityLike,
  base: DecisionWeights = DEFAULT_DECISION_WEIGHTS,
): DecisionWeights {
  let { technical, sentiment, fundamental } = base;

  // 1. 市场压力调整
  if (marketStress?.level === "extreme") {
    technical += 0.15;
    sentiment -= 0.05;
    fundamental -= 0.10;
  } else if (marketStress?.level === "elevated") {
    technical += 0.08;
    sentiment -= 0.03;
    fundamental -= 0.05;
  }

  // 2. 数据可用性调整：缺失的维度权重均摊到其他维度
  if (dataAvailability?.sentiment === false) {
    const redistribute = sentiment / 2;
    technical += redistribute;
    fundamental += redistribute;
    sentiment = 0;
  }
  if (dataAvailability?.fundamental === false) {
    const redistribute = fundamental / 2;
    technical += redistribute;
    sentiment += redistribute;
    fundamental = 0;
  }

  // 3. 归一化并保留 4 位小数，确保三者之和为 1
  const total = technical + sentiment + fundamental;
  if (total <= 0) return { ...DEFAULT_DECISION_WEIGHTS };
  const t = Math.round((technical / total) * 10000) / 10000;
  const s = Math.round((sentiment / total) * 10000) / 10000;
  const f = Math.round((1 - t - s) * 10000) / 10000;
  return { technical: t, sentiment: s, fundamental: f };
}
