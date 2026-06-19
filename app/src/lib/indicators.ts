/**
 * 技术指标计算库
 * 所有函数均为纯函数，便于单元测试和在 Web Worker 中运行。
 */

import { getIndicatorPeriods } from "@/lib/config/indicator-periods-config";

export function calcMA(prices: number[], n: number): number {
  return prices.slice(-n).reduce((a, b) => a + b, 0) / Math.min(n, prices.length);
}

export function calcEMA(prices: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  for (let i = 0; i < prices.length; i++) {
    out.push(i === 0 ? prices[0] : prices[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function calcRSI(prices: number[], period = getIndicatorPeriods().rsi): number {
  if (prices.length < 2) return 50;
  let gains = 0;
  let losses = 0;
  let count = 0;
  for (let i = Math.max(1, prices.length - period); i < prices.length; i++) {
    const d = prices[i] - prices[i - 1];
    if (d > 0) gains += d;
    else losses += -d;
    count++;
  }
  if (count === 0) return 50;
  const avgGain = gains / count;
  const avgLoss = losses / count;
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

export function calcMACD(
  prices: number[],
  fast = getIndicatorPeriods().macd.fast,
  slow = getIndicatorPeriods().macd.slow,
): number {
  if (prices.length < slow) return 0;
  const e12 = calcEMA(prices, fast);
  const e26 = calcEMA(prices, slow);
  return e12[e12.length - 1] - e26[e26.length - 1];
}

export interface MACDFull {
  dif: number;
  dea: number;
  hist: number;
  prevDif?: number;
  prevDea?: number;
  prevHist?: number;
}

export function calcMACDFull(
  prices: number[],
  fast = getIndicatorPeriods().macd.fast,
  slow = getIndicatorPeriods().macd.slow,
  signal = getIndicatorPeriods().macd.signal,
): MACDFull {
  if (prices.length < slow) return { dif: 0, dea: 0, hist: 0 };
  const e12 = calcEMA(prices, fast);
  const e26 = calcEMA(prices, slow);
  const dif = e12.map((v, i) => v - e26[i]);
  const dea = calcEMA(dif, signal);
  const hist = dif.map((v, i) => v - dea[i]);
  const last = hist.length - 1;
  return {
    dif: dif[last],
    dea: dea[last],
    hist: hist[last],
    prevDif: last >= 1 ? dif[last - 1] : undefined,
    prevDea: last >= 1 ? dea[last - 1] : undefined,
    prevHist: last >= 1 ? hist[last - 1] : undefined,
  };
}

export function detectMACDCross(dif: number[], dea: number[]): "golden" | "dead" | "none" {
  const n = dif.length;
  if (n < 2) return "none";
  const prevDif = dif[n - 2];
  const prevDea = dea[n - 2];
  const curDif = dif[n - 1];
  const curDea = dea[n - 1];
  if (prevDif <= prevDea && curDif > curDea) return "golden";
  if (prevDif >= prevDea && curDif < curDea) return "dead";
  return "none";
}

export function calcMACDHistSlope(hist: number[], n = 3): number {
  if (hist.length < n + 1) return 0;
  const cur = hist[hist.length - 1];
  const prev = hist[hist.length - 1 - n];
  if (prev === 0) return 0;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export function calcDIFDEADistance(dif: number, dea: number): number {
  if (dea === 0) return 0;
  return ((dif - dea) / Math.abs(dea)) * 100;
}

export interface KDJResult {
  k: number;
  d: number;
  j: number;
}

export function calcKDJ(
  closes: number[],
  highs: number[],
  lows: number[],
  n = getIndicatorPeriods().kdj.n,
  m1 = getIndicatorPeriods().kdj.m1,
  m2 = getIndicatorPeriods().kdj.m2,
): KDJResult {
  if (closes.length < n || highs.length < n || lows.length < n) {
    return { k: 50, d: 50, j: 50 };
  }
  let k = 50;
  let d = 50;
  for (let i = n - 1; i < closes.length; i++) {
    const highN = Math.max(...highs.slice(i - n + 1, i + 1));
    const lowN = Math.min(...lows.slice(i - n + 1, i + 1));
    const rsv = highN === lowN ? 0 : ((closes[i] - lowN) / (highN - lowN)) * 100;
    k = (k * (m1 - 1) + rsv) / m1;
    d = (d * (m2 - 1) + k) / m2;
  }
  const j = 3 * k - 2 * d;
  return { k, d, j };
}

export interface OBVResult {
  obv: number;
  obvMa5: number;
  obvMa10: number;
}

export function calcOBV(closes: number[], volumes: number[]): OBVResult {
  if (closes.length < 2 || volumes.length < 2) {
    return { obv: 0, obvMa5: 0, obvMa10: 0 };
  }
  const obvSeries: number[] = [volumes[0]];
  for (let i = 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const sign = change > 0 ? 1 : change < 0 ? -1 : 0;
    obvSeries.push(obvSeries[i - 1] + sign * volumes[i]);
  }
  const obv = obvSeries[obvSeries.length - 1];
  const obvCfg = getIndicatorPeriods().obv;
  const obvMa5 = obvSeries.slice(-obvCfg.maShort).reduce((a, b) => a + b, 0) / Math.min(obvCfg.maShort, obvSeries.length);
  const obvMa10 = obvSeries.slice(-obvCfg.maLong).reduce((a, b) => a + b, 0) / Math.min(obvCfg.maLong, obvSeries.length);
  return { obv, obvMa5, obvMa10 };
}

export interface DMIResult {
  pdi: number;
  mdi: number;
  adx: number;
  adxr: number;
}

export function calcDMI(highs: number[], lows: number[], closes: number[], n = getIndicatorPeriods().dmi): DMIResult {
  if (highs.length < n + 1 || lows.length < n + 1 || closes.length < n + 1) {
    return { pdi: 0, mdi: 0, adx: 0, adxr: 0 };
  }
  const tr: number[] = [];
  const plusDM: number[] = [];
  const minusDM: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const high = highs[i];
    const low = lows[i];
    const prevClose = closes[i - 1];
    const prevHigh = highs[i - 1];
    const prevLow = lows[i - 1];
    tr.push(Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose)));
    const upMove = high - prevHigh;
    const downMove = prevLow - low;
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  const smooth = (arr: number[]) => {
    const out: number[] = [];
    let sum = arr.slice(0, n).reduce((a, b) => a + b, 0);
    out.push(sum);
    for (let i = n; i < arr.length; i++) {
      sum = sum - (sum / n) + arr[i];
      out.push(sum);
    }
    return out;
  };

  const trSmooth = smooth(tr);
  const plusSmooth = smooth(plusDM);
  const minusSmooth = smooth(minusDM);

  const pdi: number[] = [];
  const mdi: number[] = [];
  const dx: number[] = [];
  const len = trSmooth.length;
  for (let i = 0; i < len; i++) {
    const p = trSmooth[i] === 0 ? 0 : (plusSmooth[i] / trSmooth[i]) * 100;
    const m = trSmooth[i] === 0 ? 0 : (minusSmooth[i] / trSmooth[i]) * 100;
    pdi.push(p);
    mdi.push(m);
    const denom = p + m;
    dx.push(denom === 0 ? 0 : (Math.abs(p - m) / denom) * 100);
  }

  const adxSeries = calcEMA(dx, n);
  const adx = adxSeries[adxSeries.length - 1];
  const adxr = adxSeries.length >= 2 ? (adx + adxSeries[adxSeries.length - 2]) / 2 : adx;
  return {
    pdi: pdi[pdi.length - 1],
    mdi: mdi[mdi.length - 1],
    adx,
    adxr,
  };
}

export function detectKDJCross(kSeries: number[], dSeries: number[]): "golden" | "dead" | "none" {
  const n = kSeries.length;
  if (n < 2) return "none";
  const prevK = kSeries[n - 2];
  const prevD = dSeries[n - 2];
  const curK = kSeries[n - 1];
  const curD = dSeries[n - 1];
  if (prevK <= prevD && curK > curD) return "golden";
  if (prevK >= prevD && curK < curD) return "dead";
  return "none";
}

export function calcBBPos(prices: number[], cfg = getIndicatorPeriods().bollinger): number {
  const window = prices.slice(-cfg.window);
  if (window.length < 5) return 50;
  const ma = window.reduce((a, b) => a + b, 0) / window.length;
  const std = Math.sqrt(window.reduce((s, x) => s + Math.pow(x - ma, 2), 0) / window.length);
  const upper = ma + cfg.stdMultiplier * std;
  const lower = ma - cfg.stdMultiplier * std;
  if (upper === lower) return 50;
  return Math.max(0, Math.min(100, ((prices[prices.length - 1] - lower) / (upper - lower)) * 100));
}

export function calcVolRatio(volumes: number[], period = getIndicatorPeriods().volRatio): number {
  if (volumes.length < 2) return 1;
  const today = volumes[volumes.length - 1];
  const avg5 = volumes.slice(-period - 1, -1).reduce((a, b) => a + b, 0) / Math.min(period, volumes.length - 1) || 1;
  return avg5 === 0 ? 1 : today / avg5;
}

export function calcConsecutive(prices: number[]): number {
  if (prices.length < 2) return 0;
  let count = 0;
  for (let i = prices.length - 1; i > 0; i--) {
    if (prices[i] > prices[i - 1]) count++;
    else break;
  }
  return count;
}

export interface TrendDaysResult {
  trend: "多头" | "空头" | "震荡";
  days: number;
}

export function countTrendDays(prices: number[]): TrendDaysResult {
  if (prices.length < 5) return { trend: "震荡", days: 0 };
  const trends: Array<"多头" | "空头" | "震荡"> = [];
  for (let i = 4; i < prices.length; i++) {
    const ma5 = prices.slice(i - 4, i + 1).reduce((a, b) => a + b, 0) / 5;
    const ma10 = prices.slice(Math.max(0, i - 9), i + 1).reduce((a, b) => a + b, 0) / Math.min(10, i + 1);
    const ma20 = prices.slice(Math.max(0, i - 19), i + 1).reduce((a, b) => a + b, 0) / Math.min(20, i + 1);
    if (ma5 > ma10 && ma10 > ma20) trends.push("多头");
    else if (ma5 < ma10 && ma10 < ma20) trends.push("空头");
    else trends.push("震荡");
  }
  const current = trends[trends.length - 1];
  let days = 0;
  for (let i = trends.length - 1; i >= 0; i--) {
    if (trends[i] === current) days++;
    else break;
  }
  return { trend: current, days };
}
