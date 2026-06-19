/**
 * 统一支撑位/压力位/关键价位计算。
 *
 * 核心思路：
 * 1. 看更长历史（默认 90 天），而不是只盯着最近 20 天；
 * 2. 用“量价共振”找真正有意义的高低点：成交量放大的波段高点/低点才认作压力/支撑；
 * 3. 随价格突破自动切换：股价站上压力位后，原压力变支撑，压力位上移到下一档；
 *    跌破支撑位后，原支撑变压力，支撑位下移到下一档。
 */

import { calcMA } from "./indicators";
import { getLevelMultipliers } from "./ticker";

export interface KeyLevels {
  support: number;      // 支撑位
  resistance: number;   // 压力位
  addPrice: number;     // 建议加仓/回补点（=支撑位）
  reducePrice: number;  // 建议减仓/做T点（=压力位）
  exitPrice: number;    // 止损/清仓点
  stopLoss: number;     // 止损线：支撑位*0.98
  addZoneLow: number;   // 补仓区间下沿
  addZoneHigh: number;  // 补仓区间上沿
}

function mean(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

interface Swing {
  type: "low" | "high";
  price: number;
  vol: number;
}

function findSignificantSwings(prices: number[], volumes: number[], window = 3): Swing[] {
  const n = prices.length;
  if (n < window * 2 + 1) return [];

  const avgVol = mean(volumes);
  const rawSwings: Swing[] = [];

  for (let i = window; i < n - window; i++) {
    const left = prices.slice(i - window, i);
    const right = prices.slice(i + 1, i + window + 1);
    const localVol = mean(volumes.slice(Math.max(0, i - 2), Math.min(n, i + 3)));

    if (prices[i] <= Math.min(...left) && prices[i] <= Math.min(...right)) {
      rawSwings.push({ type: "low", price: prices[i], vol: localVol });
    } else if (prices[i] >= Math.max(...left) && prices[i] >= Math.max(...right)) {
      rawSwings.push({ type: "high", price: prices[i], vol: localVol });
    }
  }

  // 只保留成交量不低于均量 90% 的波段高低点，确保是“真金白银”砸出来的位置
  let significant = rawSwings.filter((s) => s.vol >= avgVol * 0.9);
  if (significant.length < 4) {
    significant = rawSwings;
  }
  return significant;
}

function maBasedLevels(prices: number[], currentPrice: number | undefined, ticker: string, sector?: string): KeyLevels {
  const m = getLevelMultipliers(ticker, sector);
  const ma10 = calcMA(prices, 10);
  const ma20 = calcMA(prices, 20);
  const recentLow = Math.min(...prices.slice(-20));
  const recentHigh = Math.max(...prices.slice(-20));

  let support = Math.max(ma10 * (1 - m.supportDist), recentLow);
  let resistance = Math.min(calcMA(prices, 5) * (1 + m.resistanceDist), recentHigh);
  const current = currentPrice ?? prices[prices.length - 1];

  // 当传入实时价且已突破/跌破历史区间时，扩展档位避免压力位在现价下方
  if (currentPrice !== undefined) {
    if (current > resistance) resistance = current * (1 + m.resistanceDist);
    if (current < support) support = current * (1 - m.supportDist);
  }

  const exitPrice = Math.min(recentLow * (1 - m.exitDistLow), ma20 * (1 - m.exitDistMa20));
  const stopLoss = support * (1 - m.stopLossDist);

  return {
    support: round(support),
    resistance: round(resistance),
    addPrice: round(support),
    reducePrice: round(resistance),
    exitPrice: round(exitPrice),
    stopLoss: round(stopLoss),
    addZoneLow: round(support * (1 - m.addZoneDist)),
    addZoneHigh: round(support * (1 + m.addZoneDist)),
  };
}

export function calcKeyLevels(
  prices: number[],
  volumes?: number[],
  currentPrice?: number,
  ticker?: string,
  sector?: string
): KeyLevels {
  const t = ticker ?? "";
  const m = t ? getLevelMultipliers(t, sector) : null;

  if (!prices || prices.length < 30) {
    const close = currentPrice ?? prices?.[prices.length - 1] ?? 0;
    if (m) {
      const support = close * (1 - m.supportDist);
      const resistance = close * (1 + m.resistanceDist);
      return {
        support: round(support),
        resistance: round(resistance),
        addPrice: round(support),
        reducePrice: round(resistance),
        exitPrice: round(support * (1 - m.exitDistLow)),
        stopLoss: round(support * (1 - m.stopLossDist)),
        addZoneLow: round(support * (1 - m.addZoneDist)),
        addZoneHigh: round(support * (1 + m.addZoneDist)),
      };
    }
    const support = close * 0.95;
    const resistance = close * 1.05;
    return {
      support: round(support),
      resistance: round(resistance),
      addPrice: round(support),
      reducePrice: round(resistance),
      exitPrice: round(support * 0.90),
      stopLoss: round(support * 0.97),
      addZoneLow: round(support * 0.98),
      addZoneHigh: round(support * 1.02),
    };
  }

  // 没有成交量数据时，退回到均线+高低点法
  if (!volumes || volumes.length < prices.length) {
    return maBasedLevels(prices, currentPrice, t, sector);
  }

  const lookback = Math.min(prices.length, 90);
  const recentPrices = prices.slice(-lookback);
  const recentVolumes = volumes.slice(-lookback);
  const current = currentPrice ?? recentPrices[recentPrices.length - 1];

  const swings = findSignificantSwings(recentPrices, recentVolumes);
  if (swings.length < 3) {
    return maBasedLevels(prices, currentPrice, t, sector);
  }

  const lows = swings.filter((s) => s.type === "low").map((s) => s.price).sort((a, b) => a - b);
  const highs = swings.filter((s) => s.type === "high").map((s) => s.price).sort((a, b) => a - b);

  // 支撑位：当前价下方最近的一个显著低点
  let support = maxBelow(lows, current * 1.005) ?? Math.min(current, Math.min(...recentPrices)) * 0.98;
  // 压力位：当前价上方最近的一个显著高点
  let resistance = minAbove(highs, current * 0.995) ?? Math.max(current, Math.max(...recentPrices)) * 1.02;

  // 已经向上突破：原压力变支撑，压力位上移到下一档
  if (current > resistance * 1.01) {
    support = resistance;
    const nextHigh = minAbove(highs, current * 1.005);
    resistance = nextHigh ?? Math.max(current, Math.max(...recentPrices)) * 1.03;
  }

  // 已经向下跌破：原支撑变压力，支撑位下移到下一档
  if (current < support * 0.99) {
    resistance = support;
    const nextLow = maxBelow(lows, current * 0.995);
    support = nextLow ?? Math.min(current, Math.min(...recentPrices)) * 0.97;
  }

  // 如果支撑/压力离得太近（<3%），扩展开来，避免可操作空间过小
  if (resistance / support < 1.03) {
    const nextHigh = minAbove(highs, resistance * 1.005);
    resistance = nextHigh ?? resistance * 1.04;
  }

  const stopLoss = support * (1 - (m?.stopLossDist ?? 0.02));
  const exitPrice = Math.min(
    Math.min(...recentPrices) * (1 - (m?.exitDistLow ?? 0.05)),
    calcMA(prices, 20) * (1 - (m?.exitDistMa20 ?? 0.07))
  );

  return {
    support: round(support),
    resistance: round(resistance),
    addPrice: round(support),
    reducePrice: round(resistance),
    exitPrice: round(exitPrice),
    stopLoss: round(stopLoss),
    addZoneLow: round(support * (1 - (m?.addZoneDist ?? 0.005))),
    addZoneHigh: round(support * (1 + (m?.addZoneDist ?? 0.005))),
  };
}

function maxBelow(sorted: number[], limit: number): number | undefined {
  const candidates = sorted.filter((x) => x <= limit);
  return candidates.length > 0 ? candidates[candidates.length - 1] : undefined;
}

function minAbove(sorted: number[], limit: number): number | undefined {
  const candidates = sorted.filter((x) => x >= limit);
  return candidates.length > 0 ? candidates[0] : undefined;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
