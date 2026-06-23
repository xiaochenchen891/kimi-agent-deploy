/**
 * 趋势研究评分配置
 * 所有阈值、周期、权重集中管理，避免写死。
 */

export interface TrendResearchScoreWeights {
  maStructure: number;
  zigzagState: number;
  cycleExhaustion: number;
  volumeConfirm: number;
}

export interface TrendResearchCompositeWeights {
  technical: number;
  sentiment: number;
  fundamental: number;
}

export interface TrendResearchDirectionThresholds {
  bullish: number;
  bearish: number;
}

export interface TrendResearchConfig {
  /** ZigZag 反向波动阈值，例如 0.15 = 15% */
  zigzagThreshold: number;
  /** 均线周期列表 */
  maPeriods: number[];
  /** ATR 计算周期 */
  atrPeriod: number;
  /** 相对强弱计算周期（日线） */
  relativeStrengthDays: number;
  /** 技术面趋势分内部权重 */
  scoreWeights: TrendResearchScoreWeights;
  /** 综合分权重 */
  compositeWeights: TrendResearchCompositeWeights;
  /** 方向判断阈值 */
  directionThresholds: TrendResearchDirectionThresholds;
}

export const DEFAULT_TREND_RESEARCH_CONFIG: TrendResearchConfig = {
  zigzagThreshold: 0.15,
  maPeriods: [5, 10, 20, 60, 120],
  atrPeriod: 14,
  relativeStrengthDays: 20,
  scoreWeights: {
    maStructure: 0.4,
    zigzagState: 0.3,
    cycleExhaustion: 0.2,
    volumeConfirm: 0.1,
  },
  compositeWeights: {
    technical: 0.45,
    sentiment: 0.25,
    fundamental: 0.3,
  },
  directionThresholds: {
    bullish: 60,
    bearish: 40,
  },
};

let configuredTrendResearchConfig: TrendResearchConfig = DEFAULT_TREND_RESEARCH_CONFIG;

export function setTrendResearchConfig(config: TrendResearchConfig): void {
  configuredTrendResearchConfig = config;
}

export function getTrendResearchConfig(): TrendResearchConfig {
  return configuredTrendResearchConfig;
}
