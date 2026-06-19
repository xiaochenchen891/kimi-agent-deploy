/**
 * 前端面板展示配置
 *
 * 集中管理 DecisionPanel、MarketSentimentPanel、CITICFutures 中分散的
 * 阈值、文案、颜色，避免多个组件硬编码保持一致。
 */

import type { ActionType, MarketStressLevel } from "@/types/decision";

// ═══════════════════════════════════════════════════════════
//  DecisionPanel
// ═══════════════════════════════════════════════════════════

export interface ScoreBand {
  min: number;
  colorClass: string;
}

export const decisionPanelConfig = {
  /** 得分条/数字颜色分档 */
  scoreBands: [
    { min: 70, colorClass: "text-emerald-600" as const, bgClass: "bg-emerald-500" as const },
    { min: 45, colorClass: "text-blue-600" as const, bgClass: "bg-blue-500" as const },
  ] as { min: number; colorClass: string; bgClass: string }[],
  defaultScoreColor: "text-rose-600" as const,
  defaultScoreBg: "bg-rose-500" as const,

  /** 信号一致性阈值 */
  consistency: {
    low: 30,
    medium: 70,
  },

  /** 数据滞后判定（秒） */
  staleSeconds: 60,

  /** 操作类型元信息 */
  actionMeta: {
    strong_buy: { label: "强烈加仓", color: "text-red-700", bg: "bg-red-100 border-red-200" },
    buy: { label: "加仓", color: "text-rose-700", bg: "bg-rose-100 border-rose-200" },
    hold: { label: "持有观望", color: "text-blue-700", bg: "bg-blue-100 border-blue-200" },
    reduce: { label: "减仓", color: "text-amber-700", bg: "bg-amber-100 border-amber-200" },
    sell: { label: "清仓", color: "text-emerald-700", bg: "bg-emerald-100 border-emerald-200" },
  } as Record<ActionType, { label: string; color: string; bg: string }>,

  /** 市场压力元信息 */
  stressMeta: {
    normal: { label: "市场状态正常", color: "text-emerald-700", bg: "bg-emerald-50 border-emerald-200" },
    elevated: { label: "市场状态紧张", color: "text-amber-700", bg: "bg-amber-50 border-amber-200" },
    extreme: { label: "市场状态极端", color: "text-rose-700", bg: "bg-rose-50 border-rose-200" },
  } as Record<MarketStressLevel, { label: string; color: string; bg: string }>,

  /** 因子维度中文映射 */
  dimensionLabels: {
    technical: "技术面",
    sentiment: "情绪面",
    fundamental: "基本面",
    risk: "风控",
  } as Record<string, string>,

  /** 风险等级中文映射 */
  riskLevelLabels: {
    low: "低",
    medium: "中",
    high: "高",
  } as Record<string, string>,

  /** 关键信号摘要里从 evidence 中抓取的关键词 */
  evidenceKeywords: [
    "所属板块",
    "焦点概念",
    "营收",
    "净利润",
    "业绩",
    "增长",
  ],

  /** 需要从 evidence 中排除的字段 */
  evidenceExcludes: [
    "技术面评分",
    "市场情绪面评分",
    "基本面评分",
    "综合得分",
    "当前仓位",
  ],
};

/** 根据得分获取颜色类名 */
export function getScoreColorClass(score: number): string {
  for (const band of decisionPanelConfig.scoreBands) {
    if (score >= band.min) return band.colorClass;
  }
  return decisionPanelConfig.defaultScoreColor;
}

/** 根据得分获取背景条类名 */
export function getScoreBgClass(score: number): string {
  for (const band of decisionPanelConfig.scoreBands) {
    if (score >= band.min) return band.bgClass;
  }
  return decisionPanelConfig.defaultScoreBg;
}

// ═══════════════════════════════════════════════════════════
//  MarketSentimentPanel
// ═══════════════════════════════════════════════════════════

export const marketSentimentPanelConfig = {
  /** 涨停跌停家数比 */
  upDownRatio: {
    high: 2.5,
    low: 0.4,
    labels: {
      high: "高涨",
      low: "低迷",
      neutral: "中性",
    },
    colors: {
      high: "text-red-500",
      low: "text-emerald-500",
      neutral: "text-gray-500",
    },
  },

  /** 昨日涨停股今日收益 */
  yesterdayLimitUpReturn: {
    minSample: 5,
    strong: 3,
    weak: -2,
    labels: {
      strong: "赚钱效应强",
      weak: "亏钱效应",
      neutral: "一般",
      noSample: "样本不足",
    },
    colors: {
      strong: "text-red-500",
      weak: "text-emerald-500",
      neutral: "text-gray-500",
      noSample: "text-gray-500",
    },
  },

  /** 主线板块强度 */
  mainlineSector: {
    strongAvgPctChg: 2,
    strongTop10Count: 4,
    weakAvgPctChg: 0,
    weakTop10Count: 0,
    labels: {
      strong: "主线强势",
      weak: "主线弱势",
      neutral: "主线一般",
      noData: "暂无数据",
    },
    colors: {
      strong: "text-red-500",
      weak: "text-emerald-500",
      neutral: "text-gray-500",
      noData: "text-gray-500",
    },
  },
};

// ═══════════════════════════════════════════════════════════
//  CITICFutures
// ═══════════════════════════════════════════════════════════

export const citicFuturesPanelConfig = {
  /** 信号强度历史分位阈值 */
  strengthPercentiles: {
    moderate: 33,
    strong: 67,
  },

  /** 信号强度文案 */
  strengthLabels: {
    strong: "强烈",
    moderate: "中等",
    weak: "微弱",
  },

  /** 信号方向颜色 */
  signalColors: {
    up: {
      light: "bg-red-500",
      border: "border-red-400",
      bg: "bg-red-50",
      text: "text-red-700",
      text600: "text-red-600",
      shadow: "shadow-red-300",
      badge: "bg-red-500",
      actionBorder: "border-red-300",
    },
    down: {
      light: "bg-emerald-500",
      border: "border-emerald-400",
      bg: "bg-emerald-50",
      text: "text-emerald-700",
      text600: "text-emerald-600",
      shadow: "shadow-emerald-300",
      badge: "bg-emerald-500",
      actionBorder: "border-emerald-300",
    },
  },

  /** AI 操作建议颜色（A股习惯：红=多/买，绿=空/卖） */
  aiActionColors: {
    unavailable: { color: "text-amber-700", bg: "bg-amber-100" },
    bullish: { color: "text-red-700", bg: "bg-red-100" },
    bearish: { color: "text-emerald-700", bg: "bg-emerald-100" },
    neutral: { color: "text-gray-700", bg: "bg-gray-100" },
  },

  /** 转折文案模板 */
  turningLabels: {
    shortCoverStrong: "空头快速减仓，可能反弹",
    shortCover: "空头在减仓",
    longCoverStrong: "多头快速减仓，可能回调",
    longCover: "多头在减仓",
    longAddStrong: "多头在加仓，信号增强",
    longAdd: "多头在加仓",
    shortAddStrong: "空头在加仓，信号增强",
    shortAdd: "空头在加仓",
  },
};

/** 根据多空方向返回信号灯配色类名 */
export function getCiticSignalClasses(direction: "up" | "down") {
  return citicFuturesPanelConfig.signalColors[direction];
}

/** 根据 AI 建议类型返回配色类名 */
export function getCiticAiActionClasses(type?: string, unavailable?: boolean) {
  if (unavailable) return citicFuturesPanelConfig.aiActionColors.unavailable;
  if (type === "buy" || type === "hold") return citicFuturesPanelConfig.aiActionColors.bullish;
  if (type === "sell" || type === "reduce") return citicFuturesPanelConfig.aiActionColors.bearish;
  return citicFuturesPanelConfig.aiActionColors.neutral;
}
