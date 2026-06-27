export interface PriceData {
  date: string;
  close: number;
  high: number;
  low: number;
  volume: number;
}

export interface SignalTrigger {
  date: string;
  returnPct: number; // 信号触发后 forwardDays 个交易日收益率
}

export interface BacktestResult {
  signalName: string;
  totalTriggers: number;
  winRate: string;
  avgReturn: string;
  winCount: number;
  lossCount: number;
  conclusion: string;
  triggers: SignalTrigger[];
}

interface DetectedSignal {
  index: number;
  date: string;
}

/**
 * 基于历史价格数据检测简单的见顶/见底信号
 */
function detectHistoricalSignals(
  data: PriceData[],
  signalName: string
): DetectedSignal[] {
  const signals: DetectedSignal[] = [];

  for (let i = 20; i < data.length - 5; i++) {
    const prev = data.slice(i - 5, i);
    const current = data[i];
    // 用前一日收盘价近似当日开盘价
    const openApprox = data[i - 1].close;

    // 见顶观察：连续上涨后出现长上影线或放量滞涨
    if (signalName.includes("见顶")) {
      const upDays = prev.filter((d) => d.close > d.low).length;
      const avgVolume = prev.reduce((s, d) => s + d.volume, 0) / prev.length;
      const upperShadow = current.high - Math.max(current.close, openApprox);
      const body = Math.abs(current.close - openApprox);
      if (upDays >= 3 && current.volume > avgVolume * 1.3 && upperShadow > body * 0.8) {
        signals.push({ index: i, date: current.date });
      }
    }

    // 企稳观察：连续下跌后出现长下影线或缩量止跌
    if (signalName.includes("企稳")) {
      const downDays = prev.filter((d, idx) => idx > 0 && d.close < prev[idx - 1].close).length;
      const avgVolume = prev.reduce((s, d) => s + d.volume, 0) / prev.length;
      const lowerShadow = Math.min(current.close, openApprox) - current.low;
      const body = Math.abs(current.close - openApprox);
      if (downDays >= 3 && current.volume < avgVolume * 0.85 && lowerShadow > body * 0.8) {
        signals.push({ index: i, date: current.date });
      }
    }
  }

  return signals;
}

function calculateForwardReturn(
  index: number,
  forwardDays: number,
  data: PriceData[]
): number {
  const entry = data[index].close;
  const exitIndex = Math.min(index + forwardDays, data.length - 1);
  const exit = data[exitIndex].close;
  return (exit - entry) / entry;
}

/**
 * 信号有效性回测：验证某信号在过去 N 次触发后的表现
 */
export function backtestSignal(
  signalName: string,
  historicalData: PriceData[],
  lookbackDays: number = 365
): BacktestResult {
  const sliced = historicalData.slice(-lookbackDays);
  const signals = detectHistoricalSignals(sliced, signalName);

  const triggers: SignalTrigger[] = [];
  let winCount = 0;
  let lossCount = 0;
  let totalReturn = 0;

  for (const signal of signals) {
    const futureReturn = calculateForwardReturn(signal.index, 5, sliced);
    totalReturn += futureReturn;
    if (futureReturn > 0) winCount++;
    else lossCount++;
    triggers.push({
      date: signal.date,
      returnPct: futureReturn * 100,
    });
  }

  const total = signals.length;
  const winRate = total > 0 ? (winCount / total) * 100 : 0;
  const avgReturn = total > 0 ? totalReturn / total : 0;

  return {
    signalName,
    totalTriggers: total,
    winRate: winRate.toFixed(1),
    avgReturn: (avgReturn * 100).toFixed(2),
    winCount,
    lossCount,
    conclusion:
      total > 20
        ? `过去${total}次触发，胜率${winRate.toFixed(0)}%，该信号${
            winCount > lossCount ? "有效" : "需谨慎参考"
          }`
        : "数据样本不足，仅供参考",
    triggers,
  };
}
