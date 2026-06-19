import { describe, it, expect } from "vitest";
import { calcKeyLevels } from "./levels";

function flatPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start + i);
}

function flatVolumes(n: number, vol = 1000): number[] {
  return Array.from({ length: n }, () => vol);
}

function noisyPrices(n: number): number[] {
  // 构造有成交量的波段高低点
  const prices: number[] = [];
  for (let i = 0; i < n; i++) {
    prices.push(100 + Math.sin(i * 0.5) * 10 + i * 0.2);
  }
  return prices;
}

describe("calcKeyLevels", () => {
  it("uses the last historical close as current price by default", () => {
    const prices = flatPrices(40, 100);
    const levels = calcKeyLevels(prices, flatVolumes(40));
    expect(levels.support).toBeGreaterThan(0);
    expect(levels.resistance).toBeGreaterThan(levels.support);
  });

  it("updates resistance when realtime price breaks above historical highs", () => {
    const prices = noisyPrices(60);
    const lastClose = prices[prices.length - 1];
    const realtime = lastClose * 1.1; // 实时价比历史收盘价高 10%

    const historical = calcKeyLevels(prices, flatVolumes(60));
    const withRealtime = calcKeyLevels(prices, flatVolumes(60), realtime);

    // 历史价算出的压力位不应高于实时价
    expect(historical.resistance).toBeLessThanOrEqual(realtime);
    // 使用实时价后，压力位应高于实时价
    expect(withRealtime.resistance).toBeGreaterThan(realtime);
    // 支撑位应低于压力位
    expect(withRealtime.support).toBeLessThan(withRealtime.resistance);
  });

  it("does not leave stale resistance below realtime breakout", () => {
    const prices = noisyPrices(60);
    const lastClose = prices[prices.length - 1];
    const realtime = lastClose * 1.12; // 更大幅度的突破，确保跳出所有波段高点
    const historical = calcKeyLevels(prices, flatVolumes(60));
    const withRealtime = calcKeyLevels(prices, flatVolumes(60), realtime);

    // 使用实时价后，压力位不得低于历史收盘价算出的压力位
    expect(withRealtime.resistance).toBeGreaterThanOrEqual(historical.resistance);
    // 支撑位与压力位保持合理顺序
    expect(withRealtime.support).toBeLessThan(withRealtime.resistance);
    expect(withRealtime.addPrice).toBe(withRealtime.support);
    expect(withRealtime.reducePrice).toBe(withRealtime.resistance);
    expect(withRealtime.stopLoss).toBeLessThan(withRealtime.support);
  });

  it("add zone is derived from support", () => {
    const prices = noisyPrices(60);
    const levels = calcKeyLevels(prices, flatVolumes(60));
    expect(levels.addZoneLow).toBeCloseTo(levels.support * 0.995, 2);
    expect(levels.addZoneHigh).toBeCloseTo(levels.support * 1.005, 2);
  });

  it("falls back gracefully when currentPrice is provided but history is short", () => {
    const prices = [100, 101, 102];
    const levels = calcKeyLevels(prices, [], 110);
    expect(levels.support).toBeCloseTo(110 * 0.95, 2);
    expect(levels.resistance).toBeCloseTo(110 * 1.05, 2);
  });

  it("uses wider bands for high-volatility STAR board", () => {
    const prices = noisyPrices(60);
    const normal = calcKeyLevels(prices, flatVolumes(60), undefined, "000001.SZ");
    const star = calcKeyLevels(prices, flatVolumes(60), undefined, "688001.SH");
    expect(star.addZoneHigh - star.addZoneLow).toBeGreaterThan(normal.addZoneHigh - normal.addZoneLow);
    expect(star.stopLoss).toBeLessThanOrEqual(normal.stopLoss);
  });

  it("uses tighter bands for low-volatility bank stocks", () => {
    const prices = noisyPrices(60);
    const normal = calcKeyLevels(prices, flatVolumes(60), undefined, "000001.SZ");
    const bank = calcKeyLevels(prices, flatVolumes(60), undefined, "600000.SH", "银行");
    expect(bank.addZoneHigh - bank.addZoneLow).toBeLessThan(normal.addZoneHigh - normal.addZoneLow);
    expect(bank.stopLoss).toBeGreaterThanOrEqual(normal.stopLoss);
  });
});
