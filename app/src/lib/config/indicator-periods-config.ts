/**
 * 标准技术指标周期配置
 *
 * 集中管理 RSI / MACD / KDJ / 布林带 / OBV / DMI / 量比 等常用指标的默认周期。
 * 统一入口便于回测、参数敏感性分析以及前后端保持一致。
 */

export const INDICATOR_PERIODS = {
  /** 相对强弱指数 RSI */
  rsi: 14,

  /** 移动平均收敛 divergence：快线、慢线、信号线 */
  macd: {
    fast: 12,
    slow: 26,
    signal: 9,
  },

  /** 随机指标 KDJ */
  kdj: {
    n: 9,
    m1: 3,
    m2: 3,
  },

  /** 布林带 / 价格通道位置 */
  bollinger: {
    window: 20,
    stdMultiplier: 2,
  },

  /** 能量潮 OBV 均线 */
  obv: {
    maShort: 5,
    maLong: 10,
  },

  /** 趋向指标 DMI */
  dmi: 14,

  /** 量比：与过去 N 日平均成交量对比 */
  volRatio: 5,
} as const;

/** 允许运行时覆盖（主要用于测试） */
let configuredPeriods = INDICATOR_PERIODS;

export function setIndicatorPeriods(periods: typeof INDICATOR_PERIODS): void {
  configuredPeriods = periods;
}

export function getIndicatorPeriods(): typeof INDICATOR_PERIODS {
  return configuredPeriods;
}
