/**
 * 关键价位（支撑/压力/加仓/减仓/止损）计算配置
 * 集中管理 src/lib/levels.ts 中的窗口、阈值和 fallback 乘数。
 */

export interface LevelsConfig {
  /** 波段高低点检测窗口 */
  swingWindow: number;
  /** 波段成交量过滤：均量比例 */
  volumeFilterRatio: number;
  /** 显著高低点数量不足时的兜底数量 */
  minSignificantSwings: number;
  /** 最小波段数量（低于此值退回到均线法） */
  minSwings: number;
  /** 历史回看天数 */
  lookbackDays: number;
  /** 近期高低点窗口 */
  recentWindow: number;
  /** 突破/跌破阈值 */
  breakthroughRatio: number;
  breakdownRatio: number;
  /** 支撑/压力过近时的扩展比例 */
  proximityExpandRatio: number;
  proximityThreshold: number;
  /** 无 ticker 时的 fallback 乘数 */
  fallback: {
    support: number;
    resistance: number;
    exit: number;
    stopLoss: number;
    addZoneLow: number;
    addZoneHigh: number;
  };
  /** 从当前价搜索显著高低点的微调比例 */
  searchAboveRatio: number;
  searchBelowRatio: number;
  nextHighFallback: number;
  nextLowFallback: number;
}

export const DEFAULT_LEVELS_CONFIG: LevelsConfig = {
  swingWindow: 3,
  volumeFilterRatio: 0.9,
  minSignificantSwings: 4,
  minSwings: 3,
  lookbackDays: 90,
  recentWindow: 20,
  breakthroughRatio: 1.01,
  breakdownRatio: 0.99,
  proximityExpandRatio: 1.04,
  proximityThreshold: 1.03,
  fallback: {
    support: 0.95,
    resistance: 1.05,
    exit: 0.9,
    stopLoss: 0.97,
    addZoneLow: 0.98,
    addZoneHigh: 1.02,
  },
  searchAboveRatio: 1.005,
  searchBelowRatio: 0.995,
  nextHighFallback: 1.03,
  nextLowFallback: 0.97,
};

let configuredLevelsConfig: LevelsConfig = DEFAULT_LEVELS_CONFIG;

export function setLevelsConfig(config: LevelsConfig): void {
  configuredLevelsConfig = config;
}

export function getLevelsConfig(): LevelsConfig {
  return configuredLevelsConfig;
}
