/**
 * 前端风控/仓位相关配置
 *
 * 把 Home.tsx 中硬编码的仓位上限、止损价比例等抽取到这里，
 * 便于与后端决策逻辑保持一致并统一调整。
 */

export interface UiRiskConfig {
  /** 组合仓位上限（%） */
  maxTotalPositionPct: number;
  /** 止损价计算：近 20 日最低价 × 此比例 */
  stopLossPriceRatio: number;
}

export const DEFAULT_UI_RISK_CONFIG: UiRiskConfig = {
  maxTotalPositionPct: 300,
  stopLossPriceRatio: 0.98,
};

let configuredUiRiskConfig: UiRiskConfig = DEFAULT_UI_RISK_CONFIG;

export function setUiRiskConfig(config: UiRiskConfig): void {
  configuredUiRiskConfig = config;
}

export function getUiRiskConfig(): UiRiskConfig {
  return configuredUiRiskConfig;
}
