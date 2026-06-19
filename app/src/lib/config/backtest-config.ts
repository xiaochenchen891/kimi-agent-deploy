/**
 * 做T回测参数配置。
 * 默认值与校验规则集中管理，方便 UI 调整与本地持久化。
 */

export interface BacktestParams {
  days: number;
  maxPositionPct: number;
  txCostPct: number;
  stopLossPct: number;
  takeProfitPct: number;
  maxTacticalPct: number;
  tacticalStepPct: number;
}

export const DEFAULT_BACKTEST_PARAMS: BacktestParams = {
  days: 60,
  maxPositionPct: 95,
  txCostPct: 0.15,
  stopLossPct: 2,
  takeProfitPct: 3,
  maxTacticalPct: 30,
  tacticalStepPct: 10,
};

export const BACKTEST_PARAM_LIMITS: Record<keyof BacktestParams, { min: number; max: number; step: number }> = {
  days: { min: 20, max: 120, step: 5 },
  maxPositionPct: { min: 50, max: 100, step: 5 },
  txCostPct: { min: 0.05, max: 1, step: 0.05 },
  stopLossPct: { min: 0.5, max: 10, step: 0.5 },
  takeProfitPct: { min: 0.5, max: 15, step: 0.5 },
  maxTacticalPct: { min: 10, max: 60, step: 5 },
  tacticalStepPct: { min: 5, max: 30, step: 5 },
};

export function clampBacktestParams(p: Partial<BacktestParams>): BacktestParams {
  return {
    days: clamp(p.days ?? DEFAULT_BACKTEST_PARAMS.days, BACKTEST_PARAM_LIMITS.days),
    maxPositionPct: clamp(p.maxPositionPct ?? DEFAULT_BACKTEST_PARAMS.maxPositionPct, BACKTEST_PARAM_LIMITS.maxPositionPct),
    txCostPct: clamp(p.txCostPct ?? DEFAULT_BACKTEST_PARAMS.txCostPct, BACKTEST_PARAM_LIMITS.txCostPct),
    stopLossPct: clamp(p.stopLossPct ?? DEFAULT_BACKTEST_PARAMS.stopLossPct, BACKTEST_PARAM_LIMITS.stopLossPct),
    takeProfitPct: clamp(p.takeProfitPct ?? DEFAULT_BACKTEST_PARAMS.takeProfitPct, BACKTEST_PARAM_LIMITS.takeProfitPct),
    maxTacticalPct: clamp(p.maxTacticalPct ?? DEFAULT_BACKTEST_PARAMS.maxTacticalPct, BACKTEST_PARAM_LIMITS.maxTacticalPct),
    tacticalStepPct: clamp(p.tacticalStepPct ?? DEFAULT_BACKTEST_PARAMS.tacticalStepPct, BACKTEST_PARAM_LIMITS.tacticalStepPct),
  };
}

function clamp(value: number, limit: { min: number; max: number; step: number }): number {
  const rounded = Math.round(value / limit.step) * limit.step;
  return Math.max(limit.min, Math.min(limit.max, rounded));
}

const STORAGE_KEY = "backtest_params_v1";

export function loadBacktestParams(): BacktestParams {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BACKTEST_PARAMS;
    return clampBacktestParams(JSON.parse(raw));
  } catch {
    return DEFAULT_BACKTEST_PARAMS;
  }
}

export function saveBacktestParams(params: BacktestParams): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
  } catch {
    // ignore
  }
}
