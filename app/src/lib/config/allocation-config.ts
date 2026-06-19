/**
 * 仓位分配相关配置
 * 集中管理 src/lib/allocation.ts 中的阈值、加分、减分和归一化参数。
 */

export interface VolatilityMaxConfig {
  low: number;
  normal: number;
  high: number;
  veryHigh: number;
}

export interface AllocationConfig {
  /** 极高风险时直接清零 */
  extremeRiskThreshold: number;
  /** calcAllocMax 中风险分 >= 该值时 max=0 */
  maxAllocationRiskThreshold: number;
  volatilityMax: VolatilityMaxConfig;
  /** 风险分减额 */
  riskScoreDeductions: { high: number; medium: number };
  riskScoreThresholds: { high: number; medium: number };
  /** calcAlloc 基础仓位系数 */
  baseMultiplier: number;
  /** 用户仓位调整 */
  userPctAdjustments: {
    under15: number;
    under25: number;
    over40: number;
  };
  /** 乖离率调整 */
  bias5Adjustments: {
    belowMinus5: number;
    belowMinus3: number;
    above5: number;
    above3: number;
  };
  /** 支撑位距离调整 */
  supportDist: {
    near: number;
    nearBonus: number;
    far: number;
    farPenalty: number;
    fallbackMultiplier: number;
  };
  /** normalizeAllocs 默认参数 */
  normalization: {
    defaultFloor: number;
    defaultMax: number;
    eps: number;
    maxIterations: number;
  };
  /** 风险胃口计算 */
  riskAppetite: {
    aiPctThresholds: { v35: number; v28: number; v20: number; v15: number };
    aiPctBonuses: { v35: number; v28: number; v20: number; v15: number };
    gapThresholds: { high: number; medium: number };
    gapBonuses: { high: number; medium: number };
    underweightThresholds: { veryLow: number; low: number };
    underweightBonuses: { veryLow: number; low: number };
    cap: number;
  };
}

export const DEFAULT_ALLOCATION_CONFIG: AllocationConfig = {
  extremeRiskThreshold: 85,
  maxAllocationRiskThreshold: 85,
  volatilityMax: { low: 60, normal: 50, high: 40, veryHigh: 30 },
  riskScoreDeductions: { high: 15, medium: 5 },
  riskScoreThresholds: { high: 70, medium: 55 },
  baseMultiplier: 0.6,
  userPctAdjustments: {
    under15: 15,
    under25: 8,
    over40: -10,
  },
  bias5Adjustments: {
    belowMinus5: 12,
    belowMinus3: 6,
    above5: -12,
    above3: -6,
  },
  supportDist: {
    near: 2,
    nearBonus: 8,
    far: 8,
    farPenalty: -5,
    fallbackMultiplier: 0.97,
  },
  normalization: {
    defaultFloor: 5,
    defaultMax: 50,
    eps: 0.5,
    maxIterations: 10,
  },
  riskAppetite: {
    aiPctThresholds: { v35: 35, v28: 28, v20: 20, v15: 15 },
    aiPctBonuses: { v35: 14, v28: 10, v20: 6, v15: 3 },
    gapThresholds: { high: 20, medium: 10 },
    gapBonuses: { high: 6, medium: 3 },
    underweightThresholds: { veryLow: 8, low: 15 },
    underweightBonuses: { veryLow: 4, low: 2 },
    cap: 20,
  },
};

let configuredAllocationConfig: AllocationConfig = DEFAULT_ALLOCATION_CONFIG;

export function setAllocationConfig(config: AllocationConfig): void {
  configuredAllocationConfig = config;
}

export function getAllocationConfig(): AllocationConfig {
  return configuredAllocationConfig;
}
