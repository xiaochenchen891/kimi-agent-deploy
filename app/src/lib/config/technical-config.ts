/**
 * 技术指标阈值配置（前后端共用）
 *
 * 把散落在 indicators.ts / risk.ts / Home.tsx / allocation.ts / api/lib/analyzers 中的
 * 硬编码阈值统一到这里，避免前后端判定阈值不一致。
 * 支持按板块覆盖：银行/消费/科技等不同板块使用不同阈值。
 */

export interface TechnicalThresholds {
  rsi: {
    overbought: number;
    overboughtWarning: number;
    overboughtCritical: number;
    oversold: number;
    oversoldWarning: number;
    oversoldCritical: number;
  };
  bias5: {
    overbought: number;
    oversold: number;
    extremeOverbought: number;
    extremeOversold: number;
  };
  bias20: {
    warning: number;
    high: number;
    critical: number;
  };
  volRatio: {
    low: number;
    high: number;
    breakout: number;
    weak: number;
  };
  bbPos: {
    lowerExtreme: number;
    lower: number;
    upper: number;
    upperWarning: number;
    upperHigh: number;
    upperCritical: number;
  };
  macd: {
    neutralThreshold: number;
    weakThreshold: number;
  };
  consecutive: {
    caution: number;
    warning: number;
    critical: number;
  };
  riskScore: {
    high: number;
    veryHigh: number;
  };
  ret5d: {
    largeRise: number;
    largeFall: number;
  };
  ret1d: {
    significant: number;
    significantFall: number;
  };
  kdj: {
    overbought: number;
    oversold: number;
  };
  adx: {
    trendStrong: number;
  };
  /** 底部 K 线形态与量能阈值 */
  bottomPatterns: {
    /** 锤子线：下影线至少为实体的 N 倍 */
    hammerShadowToBody: number;
    /** 锤子线要求当日整体振幅占收盘价的最低比例（%） */
    hammerMinRangePct: number;
    /** 看涨吞没：阳线实体覆盖阴线实体的最小比例 */
    engulfCoverRatio: number;
    /** 刺透形态：阳线收盘深入前日阴线实体的最小比例 */
    piercingRatio: number;
    /** 启明星：第三日收盘需收复第一日实体的最小比例 */
    morningStarRecoverRatio: number;
    /** 缩量止跌：成交量低于近期均量的比例 */
    volumeShrinkRatio: number;
    /** 近期低点判定窗口 */
    recentLowWindow: number;
    /** 底分型：第三日需收复中间日高点比例 */
    bottomFractalRecoverRatio: number;
  };
}

export const DEFAULT_TECHNICAL_THRESHOLDS: TechnicalThresholds = {
  rsi: {
    overbought: 70,
    overboughtWarning: 75,
    overboughtCritical: 80,
    oversold: 30,
    oversoldWarning: 40,
    oversoldCritical: 20,
  },
  bias5: {
    overbought: 5,
    oversold: -5,
    extremeOverbought: 8,
    extremeOversold: -8,
  },
  bias20: {
    warning: 12,
    high: 18,
    critical: 25,
  },
  volRatio: {
    low: 0.8,
    high: 1.5,
    breakout: 1.3,
    weak: 1.2,
  },
  bbPos: {
    lowerExtreme: 10,
    lower: 20,
    upper: 80,
    upperWarning: 85,
    upperHigh: 90,
    upperCritical: 95,
  },
  macd: {
    neutralThreshold: 0,
    weakThreshold: 0.5,
  },
  consecutive: {
    caution: 5,
    warning: 7,
    critical: 9,
  },
  riskScore: {
    high: 70,
    veryHigh: 85,
  },
  ret5d: {
    largeRise: 10,
    largeFall: -10,
  },
  ret1d: {
    significant: 2,
    significantFall: -2,
  },
  kdj: {
    overbought: 80,
    oversold: 20,
  },
  adx: {
    trendStrong: 25,
  },
  bottomPatterns: {
    hammerShadowToBody: 2.0,
    hammerMinRangePct: 1.5,
    engulfCoverRatio: 1.0,
    piercingRatio: 0.5,
    morningStarRecoverRatio: 0.5,
    volumeShrinkRatio: 0.65,
    recentLowWindow: 10,
    bottomFractalRecoverRatio: 0.6,
  },
};

const SECTOR_OVERRIDES: Record<string, Partial<TechnicalThresholds>> = {
  // 银行/保险：波动低，RSI 超买阈值降低，乖离容忍度降低
  银行: {
    rsi: { overbought: 65, overboughtWarning: 70, overboughtCritical: 75, oversold: 35, oversoldWarning: 45, oversoldCritical: 25 },
    bias5: { overbought: 3, oversold: -3, extremeOverbought: 5, extremeOversold: -5 },
    bias20: { warning: 8, high: 12, critical: 18 },
  },
  保险: {
    rsi: { overbought: 65, overboughtWarning: 70, overboughtCritical: 75, oversold: 35, oversoldWarning: 45, oversoldCritical: 25 },
    bias5: { overbought: 3, oversold: -3, extremeOverbought: 5, extremeOversold: -5 },
  },
  // 科技/半导体/AI：波动高，RSI 与乖离阈值放宽
  半导体: {
    rsi: { overbought: 75, overboughtWarning: 80, overboughtCritical: 85, oversold: 25, oversoldWarning: 35, oversoldCritical: 15 },
    bias5: { overbought: 7, oversold: -7, extremeOverbought: 12, extremeOversold: -12 },
    bias20: { warning: 15, high: 22, critical: 30 },
  },
  计算机: {
    rsi: { overbought: 75, overboughtWarning: 80, overboughtCritical: 85, oversold: 25, oversoldWarning: 35, oversoldCritical: 15 },
    bias5: { overbought: 7, oversold: -7, extremeOverbought: 12, extremeOversold: -12 },
    bias20: { warning: 15, high: 22, critical: 30 },
  },
  通信: {
    rsi: { overbought: 75, overboughtWarning: 80, overboughtCritical: 85, oversold: 25, oversoldWarning: 35, oversoldCritical: 15 },
    bias5: { overbought: 7, oversold: -7, extremeOverbought: 12, extremeOversold: -12 },
  },
  // 消费/医药：稳健，使用默认或轻微调整
  食品饮料: {
    bias5: { overbought: 6, oversold: -6, extremeOverbought: 9, extremeOversold: -9 },
  },
  医药: {
    bias5: { overbought: 6, oversold: -6, extremeOverbought: 9, extremeOversold: -9 },
  },
};

let configuredTechnicalThresholds: TechnicalThresholds = DEFAULT_TECHNICAL_THRESHOLDS;

export function setTechnicalThresholds(config: TechnicalThresholds): void {
  configuredTechnicalThresholds = config;
}

export function getTechnicalThresholds(): TechnicalThresholds {
  return configuredTechnicalThresholds;
}

function mergeThresholds(base: TechnicalThresholds, override: Partial<TechnicalThresholds>): TechnicalThresholds {
  const result: TechnicalThresholds = { ...base };
  for (const key of Object.keys(override) as Array<keyof TechnicalThresholds>) {
    const val = override[key];
    if (val === undefined) continue;
    if (typeof val === "object") {
      result[key] = { ...base[key], ...val } as never;
    } else {
      (result as unknown as Record<keyof TechnicalThresholds, number>)[key] = val;
    }
  }
  return result;
}

export function getSectorTechnicalThresholds(sector?: string): TechnicalThresholds {
  const base = configuredTechnicalThresholds;
  if (!sector) return base;
  const override = SECTOR_OVERRIDES[sector];
  return override ? mergeThresholds(base, override) : base;
}
