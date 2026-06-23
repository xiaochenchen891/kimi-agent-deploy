/**
 * 技术面打分配置
 *
 * 集中管理 technical.ts 中的维度权重、加减分幅度、预警处理规则。
 * 需要与 src/lib/config/technical-scoring-config.ts 保持语义一致。
 */

export interface TechnicalDimensionWeights {
  trend: number;
  momentum: number;
  overboughtOversold: number;
  volumePrice: number;
  warnings: number;
}

export interface TechnicalScoringConfig {
  dimensionWeights: TechnicalDimensionWeights;
  trend: {
    baseScores: {
      bull: number;      // 均线多头排列
      bear: number;      // 均线空头排列
      neutral: number;   // 均线缠绕
    };
    adxBoost: number;     // ADX 强劲趋势时的加减分
  };
  momentum: {
    macdBar: {
      positive: number;   // MACD红柱
      negative: number;   // MACD绿柱
    };
    macdCross: {
      golden: number;
      dead: number;
    };
    difDeaConvergence: {
      enabled: boolean;
      maxDistancePct: number;
      delta: number;
    };
    kdjCross: {
      golden: number;
      dead: number;
    };
    kdjJ: {
      overboughtDelta: number;
      oversoldDelta: number;
    };
  };
  overboughtOversold: {
    rsiDeltas: {
      criticalOverbought: number;
      overbought: number;
      criticalOversold: number;
      oversold: number;
    };
    bias5Deltas: {
      overbought: number;
      oversold: number;
    };
    bbPosDeltas: {
      upper: number;
      lower: number;
    };
  };
  volumePrice: {
    volRatioWithRet1d: {
      highUp: number;     // 量大且上涨
      lowUp: number;      // 量小且上涨
      highDown: number;   // 量大且下跌
      lowDown: number;    // 量小且下跌
    };
    obv: {
      bullish: number;    // OBV 放量配合
      bearish: number;    // 价涨 OBV 背离
    };
    ret5d: {
      largeRise: number;  // 5日大涨过热
      largeFall: number;  // 5日大跌超卖
    };
  };
  warnings: {
    levelDeltas: {
      critical: number;
      warning: number;
      caution: number;
    };
    skipTypes: string[];  // 已在风险分中惩罚，技术面不再重复扣分
  };
}

export const DEFAULT_TECHNICAL_SCORING_CONFIG: TechnicalScoringConfig = {
  dimensionWeights: {
    trend: 0.30,
    momentum: 0.25,
    overboughtOversold: 0.20,
    volumePrice: 0.15,
    warnings: 0.10,
  },
  trend: {
    baseScores: {
      bull: 80,
      bear: 20,
      neutral: 50,
    },
    adxBoost: 15,
  },
  momentum: {
    macdBar: {
      positive: 20,
      negative: -20,
    },
    macdCross: {
      golden: 20,
      dead: -20,
    },
    difDeaConvergence: {
      enabled: true,
      maxDistancePct: 5,
      delta: -10,
    },
    kdjCross: {
      golden: 15,
      dead: -15,
    },
    kdjJ: {
      overboughtDelta: -10,
      oversoldDelta: 10,
    },
  },
  overboughtOversold: {
    rsiDeltas: {
      criticalOverbought: -25,
      overbought: -15,
      criticalOversold: 25,
      oversold: 15,
    },
    bias5Deltas: {
      overbought: -20,
      oversold: 20,
    },
    bbPosDeltas: {
      upper: -15,
      lower: 15,
    },
  },
  volumePrice: {
    volRatioWithRet1d: {
      highUp: 25,
      lowUp: -25,
      highDown: -25,
      lowDown: 10,
    },
    obv: {
      bullish: 15,
      bearish: -15,
    },
    ret5d: {
      largeRise: -15,
      largeFall: 15,
    },
  },
  warnings: {
    levelDeltas: {
      critical: 30,
      warning: 20,
      caution: 10,
    },
    skipTypes: ["连涨过长", "连涨偏长", "连涨+超买"],
  },
};

let configuredTechnicalScoringConfig: TechnicalScoringConfig = DEFAULT_TECHNICAL_SCORING_CONFIG;

export function setTechnicalScoringConfig(config: TechnicalScoringConfig): void {
  configuredTechnicalScoringConfig = config;
}

export function getTechnicalScoringConfig(): TechnicalScoringConfig {
  return configuredTechnicalScoringConfig;
}
