/**
 * 决策引擎配置
 * 把 decision-engine.ts 中写死的分数阈值、仓位规则、标签、文案、风控反应等集中到这里。
 */

import type { ActionType } from "@/types/decision";

export interface ActionBandConfig {
  /** 触发该 band 的最低综合分（含） */
  minScore: number;
  /** 默认动作 */
  action: ActionType;
  /** 默认标签 */
  label: string;
  /** 当仓位已足时切换为 hold 的仓位阈值 */
  fullPositionCap: number;
  /** 仓位已足时的标签 */
  fullPositionLabel: string;
  /** 目标仓位 = min(maxTarget, userPct + addPct) */
  addPct: number;
  maxTarget: number;
  /** 减仓场景下的 floor（如做 T 不低于 50%） */
  reduceFloor?: number;
  /** 减仓幅度 */
  reducePct?: number;
}

export interface DecisionEngineConfig {
  /** 方向判断阈值（用于因子方向） */
  directionThresholds: {
    bullish: number;
    bearish: number;
  };
  /** 风险等级阈值 */
  riskLevels: {
    high: number;
    low: number;
  };
  /** 综合分+技术分联合风险等级阈值 */
  compositeRiskLevels: {
    low: { score: number; techScore: number };
    high: { score: number; techScore: number };
  };
  /** 动作表（按 minScore 从高到低匹配） */
  actionBands: ActionBandConfig[];
  /** 风险厌恶系数 */
  riskToleranceMultipliers: {
    low: number;
    high: number;
  };
  /** 置信度计算参数 */
  confidence: {
    varianceMultiplier: number;
    scoreWeight: number;
    inverseScoreWeight: number;
    dataQualityPenalty: number;
    clamp: { min: number; max: number };
  };
  /** 信号分歧警告 */
  conflictWarning: {
    spreadThreshold: number;
    template: (spread: number) => string;
  };
  /** 信号一致性极差时的处理 */
  consistencyWarning: {
    threshold: number;
    messageTemplate: (score: number, reason?: string) => string;
    actionsToReset: ActionType[];
    resetAction: ActionType;
  };
  /** 风控检查 */
  riskCheck: {
    noContextMessage: string;
    critical: {
      actionsToModify: ActionType[];
      targetAction: ActionType;
      floorPct: number;
      reduceBy: number;
      messageTemplate: (types: string[]) => string;
      followUpMessage: string;
    };
    riskScore: {
      extreme: { threshold: number; action: ActionType; messageTemplate: (score: number) => string };
      high: { threshold: number; action: ActionType; actionsToOverride: ActionType[]; messageTemplate: (score: number) => string };
    };
    defaultMaxTotalPositionPct: number;
    overLimitMessage: (total: number, max: number) => string;
    wouldExceedMessage: (max: number, cap: number) => string;
    stopLossMessage: (close: number, stopLoss: number) => string;
  };
  /** 市场压力反应 */
  marketStress: {
    extreme: {
      messages: (reasons: string[]) => string[];
      nonEmptyAction: ActionType;
      emptyAction: ActionType;
      reduceBy: number;
    };
    elevated: {
      messageTemplate: (reasons: string[]) => string;
      actionsToOverride: ActionType[];
      overrideAction: ActionType;
      followUpMessage: string;
    };
    individualLimitMove: {
      message: string;
      actionsToOverride: ActionType[];
      overrideAction: ActionType;
    };
  };
  /** 动作标签（用于 finalAction 不是原始动作时） */
  actionLabels: Record<ActionType, string>;
  /** 触发建议文案 */
  triggers: {
    strong_buy: (levels: { addPrice: number; resistance: number }) => string;
    buy: (levels: { addPrice: number; resistance: number }) => string;
    reduce: (levels: { reducePrice: number; stopLoss: number }) => string;
    sell: (levels: { exitPrice: number }) => string;
    hold: (levels: { addPrice: number; resistance: number }, userPct: number) => string;
  };
}

export const DEFAULT_DECISION_ENGINE_CONFIG: DecisionEngineConfig = {
  directionThresholds: { bullish: 60, bearish: 40 },
  riskLevels: { high: 70, low: 30 },
  compositeRiskLevels: {
    low: { score: 70, techScore: 50 },
    high: { score: 30, techScore: 30 },
  },
  actionBands: [
    {
      minScore: 80,
      action: "strong_buy",
      label: "强烈加仓",
      fullPositionCap: 90,
      fullPositionLabel: "持有（已重仓，上升趋势中拿住）",
      addPct: 30,
      maxTarget: 95,
    },
    {
      minScore: 65,
      action: "buy",
      label: "加仓（买回做T仓位）",
      fullPositionCap: 85,
      fullPositionLabel: "持有（仓位已足，上升趋势中拿住）",
      addPct: 20,
      maxTarget: 85,
    },
    {
      minScore: 55,
      action: "hold",
      label: "持有观望",
      fullPositionCap: 100,
      fullPositionLabel: "考虑减仓（上升趋势中仓位已满，做T降风险）",
      addPct: 0,
      maxTarget: 0,
      reduceFloor: 50,
      reducePct: 15,
    },
    {
      minScore: 50,
      action: "hold",
      label: "持有观望",
      fullPositionCap: 95,
      fullPositionLabel: "减仓（做T锁住利润）",
      addPct: 0,
      maxTarget: 0,
      reduceFloor: 45,
      reducePct: 15,
    },
    {
      minScore: 45,
      action: "hold",
      label: "持有观望",
      fullPositionCap: 90,
      fullPositionLabel: "减仓（降低风险）",
      addPct: 0,
      maxTarget: 0,
      reduceFloor: 40,
      reducePct: 20,
    },
    {
      minScore: 35,
      action: "hold",
      label: "持有观望",
      fullPositionCap: 80,
      fullPositionLabel: "减仓（降低风险）",
      addPct: 0,
      maxTarget: 0,
      reduceFloor: 30,
      reducePct: 20,
    },
  ],
  riskToleranceMultipliers: { low: 0.7, high: 1.15 },
  confidence: {
    varianceMultiplier: 2,
    scoreWeight: 0.6,
    inverseScoreWeight: 0.4,
    dataQualityPenalty: 0.7,
    clamp: { min: 5, max: 95 },
  },
  conflictWarning: {
    spreadThreshold: 40,
    template: (spread: number) =>
      `技术/情绪/基本面信号分歧较大（极差 ${spread.toFixed(0)} 分），建议降低仓位或观望`,
  },
  consistencyWarning: {
    threshold: 50,
    messageTemplate: (score: number, reason?: string) =>
      `信号一致性仅 ${score}%，${reason ?? "多维度方向冲突"}`,
    actionsToReset: ["sell", "reduce"],
    resetAction: "hold",
  },
  riskCheck: {
    noContextMessage: "未传入风控上下文，建议结合个股预警与组合仓位综合判断",
    critical: {
      actionsToModify: ["strong_buy", "buy", "hold"],
      targetAction: "reduce",
      floorPct: 20,
      reduceBy: 25,
      messageTemplate: (types: string[]) =>
        `检测到关键风险：${types.join("、")}，建议优先考虑风控`,
      followUpMessage: "原始建议偏多，但关键风险信号下建议先减仓避险",
    },
    riskScore: {
      extreme: {
        threshold: 85,
        action: "sell",
        messageTemplate: (score: number) =>
          `个股风险分 ${score} 极高，建议清仓或空仓观望`,
      },
      high: {
        threshold: 70,
        action: "hold",
        actionsToOverride: ["strong_buy", "buy"],
        messageTemplate: (score: number) =>
          `个股风险分 ${score} 偏高，建议不再加仓`,
      },
    },
    defaultMaxTotalPositionPct: 300,
    overLimitMessage: (total: number, max: number) =>
      `组合仓位 ${total}% 已超过 ${max}% 上限，建议优先减仓`,
    wouldExceedMessage: (max: number, cap: number) =>
      `若按建议加仓将突破组合仓位上限 ${max}%，建议目标仓位不超过 ${cap}%`,
    stopLossMessage: (close: number, stopLoss: number) =>
      `当前价 ${close.toFixed(2)} 已触及/跌破止损价 ${stopLoss.toFixed(2)}`,
  },
  marketStress: {
    extreme: {
      messages: (reasons: string[]) => [
        `市场处于极端状态：${reasons.join("；")}`,
        "极端行情下建议空仓或大幅减仓观望，避免左侧加仓",
      ],
      nonEmptyAction: "reduce",
      emptyAction: "hold",
      reduceBy: 50,
    },
    elevated: {
      messageTemplate: (reasons: string[]) =>
        `市场状态紧张：${reasons.join("；")}`,
      actionsToOverride: ["strong_buy", "buy"],
      overrideAction: "hold",
      followUpMessage: "市场紧张时建议暂停加仓，待情绪稳定后再决策",
    },
    individualLimitMove: {
      message: "个股触及涨跌停，波动剧烈，不建议追涨/抄底",
      actionsToOverride: ["strong_buy", "buy"],
      overrideAction: "hold",
    },
  },
  actionLabels: {
    strong_buy: "强烈加仓",
    buy: "加仓",
    hold: "持有观望",
    reduce: "减仓",
    sell: "清仓",
  },
  triggers: {
    strong_buy: (levels) =>
      `价格回调至 ${levels.addPrice.toFixed(2)} 附近或放量突破 ${levels.resistance.toFixed(2)} 时加仓，买回之前做T卖出的仓位`,
    buy: (levels) =>
      `价格回调至 ${levels.addPrice.toFixed(2)} 附近或放量突破 ${levels.resistance.toFixed(2)} 时加仓，买回之前做T卖出的仓位`,
    reduce: (levels) =>
      `价格涨至 ${levels.reducePrice.toFixed(2)} 附近可减仓做T，守住利润；若跌破 ${levels.stopLoss.toFixed(2)} 则进一步减仓止损`,
    sell: (levels) =>
      `价格跌破 ${levels.exitPrice.toFixed(2)} 立即清仓止损`,
    hold: (levels, userPct) =>
      `当前仓位 ${userPct}%，上升趋势中拿住，等待价格明确突破 ${levels.resistance.toFixed(2)} 或回踩 ${levels.addPrice.toFixed(2)} 再做T/加仓`,
  },
};

let configuredDecisionEngineConfig: DecisionEngineConfig = DEFAULT_DECISION_ENGINE_CONFIG;

export function setDecisionEngineConfig(config: DecisionEngineConfig): void {
  configuredDecisionEngineConfig = config;
}

export function getDecisionEngineConfig(): DecisionEngineConfig {
  return configuredDecisionEngineConfig;
}
