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
import { getLevelsConfig } from "./config/levels-config";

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

function findSignificantSwings(prices: number[], volumes: number[]): Swing[] {
  const cfg = getLevelsConfig();
  const window = cfg.swingWindow;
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

  // 只保留成交量不低于均量一定比例的低成交量过滤，确保是“真金白银”砸出来的位置
  let significant = rawSwings.filter((s) => s.vol >= avgVol * cfg.volumeFilterRatio);
  if (significant.length < cfg.minSignificantSwings) {
    significant = rawSwings;
  }
  return significant;
}

function maBasedLevels(prices: number[], currentPrice: number | undefined, ticker: string, sector?: string): KeyLevels {
  const cfg = getLevelsConfig();
  const m = getLevelMultipliers(ticker, sector);
  const ma10 = calcMA(prices, 10);
  const ma20 = calcMA(prices, 20);
  const recentLow = Math.min(...prices.slice(-cfg.recentWindow));
  const recentHigh = Math.max(...prices.slice(-cfg.recentWindow));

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
    const fb = getLevelsConfig().fallback;
    const support = close * fb.support;
    const resistance = close * fb.resistance;
    return {
      support: round(support),
      resistance: round(resistance),
      addPrice: round(support),
      reducePrice: round(resistance),
      exitPrice: round(support * fb.exit),
      stopLoss: round(support * fb.stopLoss),
      addZoneLow: round(support * fb.addZoneLow),
      addZoneHigh: round(support * fb.addZoneHigh),
    };
  }

  // 没有成交量数据时，退回到均线+高低点法
  if (!volumes || volumes.length < prices.length) {
    return maBasedLevels(prices, currentPrice, t, sector);
  }

  const cfg = getLevelsConfig();
  const lookback = Math.min(prices.length, cfg.lookbackDays);
  const recentPrices = prices.slice(-lookback);
  const recentVolumes = volumes.slice(-lookback);
  const current = currentPrice ?? recentPrices[recentPrices.length - 1];

  const swings = findSignificantSwings(recentPrices, recentVolumes);
  if (swings.length < cfg.minSwings) {
    return maBasedLevels(prices, currentPrice, t, sector);
  }

  const lows = swings.filter((s) => s.type === "low").map((s) => s.price).sort((a, b) => a - b);
  const highs = swings.filter((s) => s.type === "high").map((s) => s.price).sort((a, b) => a - b);

  // 支撑位：当前价下方最近的一个显著低点
  let support = maxBelow(lows, current * cfg.searchAboveRatio) ?? Math.min(current, Math.min(...recentPrices)) * cfg.nextLowFallback;
  // 压力位：当前价上方最近的一个显著高点
  let resistance = minAbove(highs, current * cfg.searchBelowRatio) ?? Math.max(current, Math.max(...recentPrices)) * cfg.nextHighFallback;

  // 已经向上突破：原压力变支撑，压力位上移到下一档
  if (current > resistance * cfg.breakthroughRatio) {
    support = resistance;
    const nextHigh = minAbove(highs, current * cfg.searchAboveRatio);
    resistance = nextHigh ?? Math.max(current, Math.max(...recentPrices)) * cfg.nextHighFallback;
  }

  // 已经向下跌破：原支撑变压力，支撑位下移到下一档
  if (current < support * cfg.breakdownRatio) {
    resistance = support;
    const nextLow = maxBelow(lows, current * cfg.searchBelowRatio);
    support = nextLow ?? Math.min(current, Math.min(...recentPrices)) * cfg.nextLowFallback;
  }

  // 如果支撑/压力离得太近，扩展开来，避免可操作空间过小
  if (resistance / support < cfg.proximityThreshold) {
    const nextHigh = minAbove(highs, resistance * cfg.searchAboveRatio);
    resistance = nextHigh ?? resistance * cfg.proximityExpandRatio;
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
