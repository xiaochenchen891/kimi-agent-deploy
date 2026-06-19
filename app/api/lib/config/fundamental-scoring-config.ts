/**
 * 基本面打分配置
 *
 * 集中管理 fundamental.ts 中的成长/质量/价值维度阈值、加减分、权重。
 */

export interface FundamentalDimensionWeights {
  growth: number;
  quality: number;
  value: number;
}

export interface FundamentalScoringConfig {
  neutralScore: number;
  scoreClamp: {
    min: number;
    max: number;
  };
  dimensionWeights: FundamentalDimensionWeights;
  growth: {
    salesProfit: {
      high: { profitYoyMin: number; salesYoyMin: number; delta: number };
      medium: { profitYoyMin: number; salesYoyMin: number; delta: number };
      low: { profitYoyMax: number; salesYoyMax: number; delta: number };
    };
    opProfitYoy: {
      good: { min: number; delta: number };
      bad: { max: number; delta: number };
    };
    forecast: {
      high: { min: number; delta: number };
      medium: { min: number; delta: number };
      bad: { max: number; delta: number };
    };
    express: {
      good: { min: number; delta: number };
      bad: { max: number; delta: number };
    };
    industryProfitYoy: {
      outperformRatio: number;
      delta: number;
    };
  };
  quality: {
    roe: {
      excellent: { min: number; delta: number };
      good: { min: number; delta: number };
      weak: { max: number; delta: number };
    };
    margins: {
      excellent: { grossMin: number; netMin: number; delta: number };
      weakNet: { max: number; delta: number };
    };
    industryRoe: {
      outperformRatio: number;
      underperformRatio: number;
      delta: number;
    };
  };
  value: {
    debtToAssets: {
      low: { max: number; delta: number };
      high: { min: number; delta: number };
    };
    ocfps: {
      strongRatio: number;
      negativeDelta: number;
      positiveDelta: number;
    };
  };
}

export const DEFAULT_FUNDAMENTAL_SCORING_CONFIG: FundamentalScoringConfig = {
  neutralScore: 50,
  scoreClamp: { min: 5, max: 95 },
  dimensionWeights: {
    growth: 0.4,
    quality: 0.35,
    value: 0.25,
  },
  growth: {
    salesProfit: {
      high: { profitYoyMin: 30, salesYoyMin: 20, delta: 20 },
      medium: { profitYoyMin: 10, salesYoyMin: 0, delta: 10 },
      low: { profitYoyMax: -10, salesYoyMax: -10, delta: -15 },
    },
    opProfitYoy: {
      good: { min: 20, delta: 5 },
      bad: { max: -15, delta: -5 },
    },
    forecast: {
      high: { min: 50, delta: 10 },
      medium: { min: 20, delta: 5 },
      bad: { max: -20, delta: -10 },
    },
    express: {
      good: { min: 20, delta: 5 },
      bad: { max: -10, delta: -5 },
    },
    industryProfitYoy: {
      outperformRatio: 1.3,
      delta: 5,
    },
  },
  quality: {
    roe: {
      excellent: { min: 15, delta: 15 },
      good: { min: 8, delta: 7 },
      weak: { max: 3, delta: -10 },
    },
    margins: {
      excellent: { grossMin: 30, netMin: 10, delta: 8 },
      weakNet: { max: 3, delta: -5 },
    },
    industryRoe: {
      outperformRatio: 1.2,
      underperformRatio: 0.8,
      delta: 5,
    },
  },
  value: {
    debtToAssets: {
      low: { max: 50, delta: 10 },
      high: { min: 70, delta: -10 },
    },
    ocfps: {
      strongRatio: 0.8,
      negativeDelta: -10,
      positiveDelta: 10,
    },
  },
};

let configuredFundamentalScoringConfig: FundamentalScoringConfig = DEFAULT_FUNDAMENTAL_SCORING_CONFIG;

export function setFundamentalScoringConfig(config: FundamentalScoringConfig): void {
  configuredFundamentalScoringConfig = config;
}

export function getFundamentalScoringConfig(): FundamentalScoringConfig {
  return configuredFundamentalScoringConfig;
}
