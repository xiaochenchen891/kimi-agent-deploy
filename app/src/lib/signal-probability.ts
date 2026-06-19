import { getIndicatorPeriods } from "@/lib/config/indicator-periods-config";

/**
 * 技术信号历史概率统计
 *
 * 本模块用于把 `calcEarlyWarnings` 里“3天跌了12%”“大概率回调5-8%”这类
 * 硬编码文案，改成可以用历史数据回测出来的概率值。
 *
 * 设计原则：
 * - 纯函数，不依赖文件系统，浏览器和 Node 都能跑；
 * - 输入一段收盘价序列，输出该序列上各信号的历史统计；
 * - 样本不足时返回 undefined，调用方应回退到默认文案。
 */

export interface SignalStat {
  count: number; // 信号出现次数
  winCount: number; // 正收益次数
  lossCount: number; // 负收益次数
  winRate: number; // 正收益概率（%）
  avgReturn: number; // 平均收益率（%）
  medianReturn: number; // 中位数收益率（%）
  maxGain: number; // 最大收益（%）
  maxLoss: number; // 最大亏损（%）
}

export interface DivergenceStats {
  rsi?: SignalStat;
  macd?: SignalStat;
}

export interface BacktestOptions {
  horizonDays?: number; // 计算信号后 N 天的收益，默认 5
  minSampleSize?: number; // 少于该次数则认为样本不足，默认 10
}

function calcRSISeries(prices: number[], period = getIndicatorPeriods().rsi): (number | null)[] {
  const n = prices.length;
  const rsi: (number | null)[] = new Array(n).fill(null);
  if (n < period + 1) return rsi;

  for (let i = period; i < n; i++) {
    let gains = 0;
    let losses = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = prices[j] - prices[j - 1];
      if (diff > 0) gains += diff;
      else losses += -diff;
    }
    const avgGain = gains / period;
    const avgLoss = losses / period;
    if (avgLoss === 0) rsi[i] = 100;
    else rsi[i] = 100 - 100 / (1 + avgGain / avgLoss);
  }
  return rsi;
}

function calcEMA(prices: number[], span: number): number[] {
  const k = 2 / (span + 1);
  const ema: number[] = [prices[0]];
  for (let i = 1; i < prices.length; i++) {
    ema.push(prices[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function calcMACDSeries(prices: number[]): number[] {
  const cfg = getIndicatorPeriods().macd;
  const n = prices.length;
  if (n < cfg.slow) return new Array(n).fill(0);
  const ema12 = calcEMA(prices, cfg.fast);
  const ema26 = calcEMA(prices, cfg.slow);
  const dif = ema12.map((v, i) => v - ema26[i]);
  const dea = calcEMA(dif, cfg.signal);
  return dif.map((v, i) => v - dea[i]);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function summarize(returns: number[]): SignalStat {
  const count = returns.length;
  const winCount = returns.filter((r) => r > 0).length;
  const lossCount = count - winCount;
  return {
    count,
    winCount,
    lossCount,
    winRate: (winCount / count) * 100,
    avgReturn: returns.reduce((a, b) => a + b, 0) / count,
    medianReturn: median(returns),
    maxGain: Math.max(...returns),
    maxLoss: Math.min(...returns),
  };
}

function formatPct(n: number): string {
  return `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
}

/**
 * 对一段价格序列做顶背离信号回测。
 *
 * 这里的“顶背离”逻辑与 `risk.ts` 保持一致：
 * - 当日收盘价接近最近 5 日新高（>= 0.995 倍）；
 * - RSI 顶背离：当日 RSI 低于近 10 日（不含当日）最大 RSI 的 97%；
 * - MACD 顶背离：当日 MACD 低于近 10 日（不含当日）最大 MACD 的 90%。
 */
export function backtestDivergence(
  prices: number[],
  options: BacktestOptions = {}
): DivergenceStats {
  const { horizonDays = 5, minSampleSize = 10 } = options;
  const n = prices.length;
  const rsi = calcRSISeries(prices);
  const macd = calcMACDSeries(prices);

  const rsiReturns: number[] = [];
  const macdReturns: number[] = [];

  for (let i = 14; i < n; i++) {
    const recent5 = prices.slice(Math.max(0, i - 4), i + 1);
    const maxP5 = Math.max(...recent5);
    const close = prices[i];

    if (close < maxP5 * 0.995) continue;

    const rsiWindow = rsi.slice(Math.max(0, i - 9), i + 1);
    const macdWindow = macd.slice(Math.max(0, i - 9), i + 1);
    if (rsiWindow.length < 2 || macdWindow.length < 2) continue;

    const validRsi = rsiWindow.slice(0, -1).filter((v): v is number => v !== null);
    const validMacd = macdWindow.slice(0, -1).filter((v): v is number => !Number.isNaN(v));
    if (validRsi.length === 0 || validMacd.length === 0) continue;

    const maxRsiRecent = Math.max(...validRsi);
    const maxMacdRecent = Math.max(...validMacd);
    const curRsi = rsi[i];
    const curMacd = macd[i];

    if (i + horizonDays < n) {
      const futureReturn = ((prices[i + horizonDays] - close) / close) * 100;
      if (curRsi !== null && curRsi < maxRsiRecent * 0.97) {
        rsiReturns.push(futureReturn);
      }
      if (curMacd < maxMacdRecent * 0.9) {
        macdReturns.push(futureReturn);
      }
    }
  }

  return {
    rsi: rsiReturns.length >= minSampleSize ? summarize(rsiReturns) : undefined,
    macd: macdReturns.length >= minSampleSize ? summarize(macdReturns) : undefined,
  };
}

/**
 * 把概率统计渲染成可读的 whyBrief 文案。
 * 如果没有统计或样本不足，返回 undefined，调用方使用默认文案。
 */
export function renderDivergenceWhy(
  type: "rsi" | "macd",
  stats?: DivergenceStats
): string | undefined {
  const stat = type === "rsi" ? stats?.rsi : stats?.macd;
  if (!stat) return undefined;

  const direction = type === "rsi" ? "上涨动能衰竭" : "上涨无力";
  return (
    `${type === "rsi" ? "价格创新高但RSI没跟上" : "MACD代表动能，价格新高但动能没跟上"}=${direction}，` +
    `历史回测 ${stat.count} 次该信号后 ${stat.avgReturn >= 0 ? "平均上涨" : "平均下跌"}${formatPct(stat.avgReturn)}，` +
    `正收益概率 ${stat.winRate.toFixed(1)}%，最大回撤 ${formatPct(stat.maxLoss)}`
  );
}
