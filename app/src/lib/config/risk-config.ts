/**
 * 风险评分相关配置
 * 集中管理 src/lib/risk.ts 中的系数、阈值和加分规则。
 */

export interface RiskDimensionConfig {
  /** 乖离率风险：系数与上限 */
  bias: { multiplier: number; max: number };
  /** RSI 风险分层 */
  rsi: {
    overboughtCriticalScore: number;
    overboughtWarningScore: number;
    overboughtScore: number;
    oversoldScore: number;
    oversoldWarningScore: number;
  };
  /** 连涨/连跌风险 */
  consecutive: { multiplier: number; max: number };
  /** 量比风险 */
  volRatio: {
    lowWithPositiveRet: number;
    low: number;
    high: number;
  };
  /** 布林带位置风险 */
  bbPos: {
    upperHigh: number;
    upper: number;
    upperWarning: number;
    lowerExtreme: number;
  };
  /** MACD 风险 */
  macd: {
    positiveBase: number;
    positiveMin: number;
    positiveSlopeCap: number;
    positiveMultiplier: number;
    negativeBase: number;
    negativeSlopeCap: number;
    negativeMultiplier: number;
  };
  macdHist: {
    redShortenDivisor: number;
    greenExpandBase: number;
    greenExpandMultiplier: number;
  };
  /** KDJ 极值风险 */
  kdj: { max: number; perUnit: number };
  /** OBV 背离风险 */
  obv: { positiveDivergence: number; negativeDivergence: number };
  /** ADX 趋势强化风险 */
  adx: { trendStrong: number; uptrend: number; downtrend: number };
}

export interface PredScoreConfig {
  defaultOffset: number;
  base: number;
  rsiOverboughtBonus: number;
  rsi60Bonus: number;
  macdNeutralBonus: number;
  ret1dBonus: number;
  bias5Bonus: number;
  riskAppetiteFactor: number;
  clampMin: number;
  clampMax: number;
}

export interface SignalThresholdConfig {
  ret1dBigMove: number;
  ret5dTrend: number;
  bias20Deviation: number;
}

export interface EntryZoneConfig {
  veryHighThreshold: number;
  highThreshold: number;
  mediumThreshold: number;
  veryHighText: string;
  highText: string;
  mediumText: (addLow: number, addHigh: number, stopLoss: number) => string;
  lowText: (stopLoss: number, addLow: number) => string;
}

export interface RiskConfig {
  dimensions: RiskDimensionConfig;
  riskAppetiteFactor: number;
  riskScoreMin: number;
  predScore: PredScoreConfig;
  signalThresholds: SignalThresholdConfig;
  entryZone: EntryZoneConfig;
  divergence: { horizonDays: number; minSampleSize: number };
}

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  dimensions: {
    bias: { multiplier: 2.5, max: 25 },
    rsi: {
      overboughtCriticalScore: 20,
      overboughtWarningScore: 15,
      overboughtScore: 8,
      oversoldScore: 15,
      oversoldWarningScore: 8,
    },
    consecutive: { multiplier: 5, max: 15 },
    volRatio: {
      lowWithPositiveRet: 12,
      low: 8,
      high: 5,
    },
    bbPos: {
      upperHigh: 15,
      upper: 10,
      upperWarning: 5,
      lowerExtreme: 5,
    },
    macd: {
      positiveBase: 8,
      positiveMin: 2,
      positiveSlopeCap: 6,
      positiveMultiplier: 10,
      negativeBase: 6,
      negativeSlopeCap: 4,
      negativeMultiplier: 10,
    },
    macdHist: {
      redShortenDivisor: 5,
      greenExpandBase: 5,
      greenExpandMultiplier: 2,
    },
    kdj: { max: 15, perUnit: 0.5 },
    obv: { positiveDivergence: 8, negativeDivergence: 5 },
    adx: { trendStrong: 25, uptrend: 5, downtrend: 10 },
  },
  riskAppetiteFactor: 1,
  riskScoreMin: 5,
  predScore: {
    defaultOffset: 2,
    base: 50,
    rsiOverboughtBonus: 15,
    rsi60Bonus: 10,
    macdNeutralBonus: 10,
    ret1dBonus: 8,
    bias5Bonus: 5,
    riskAppetiteFactor: 0.3,
    clampMin: 15,
    clampMax: 95,
  },
  signalThresholds: {
    ret1dBigMove: 5,
    ret5dTrend: 5,
    bias20Deviation: 10,
  },
  entryZone: {
    veryHighThreshold: 85,
    highThreshold: 70,
    mediumThreshold: 30,
    veryHighText: "风险过高，建议清仓或空仓观望",
    highText: "风险偏高，建议不再加仓；持仓可继续持有，等待风险释放",
    mediumText: (addLow, addHigh, stopLoss) =>
      `可持有，回调至 ${addLow.toFixed(1)}-${addHigh.toFixed(1)} 可考虑加仓；跌破 ${stopLoss.toFixed(1)} 止损`,
    lowText: (stopLoss, addLow) =>
      `相对安全，${stopLoss.toFixed(1)}-${addLow.toFixed(1)} 适合加仓，跌破 ${stopLoss.toFixed(1)} 止损`,
  },
  divergence: {
    horizonDays: 5,
    minSampleSize: 10,
  },
};

let configuredRiskConfig: RiskConfig = DEFAULT_RISK_CONFIG;

export function setRiskConfig(config: RiskConfig): void {
  configuredRiskConfig = config;
}

export function getRiskConfig(): RiskConfig {
  return configuredRiskConfig;
}
