import { describe, it, expect } from "vitest";
import { runBacktest } from "./backtest";

function generateTrendPrices(days: number): number[] {
  const prices: number[] = [100];
  for (let i = 1; i < days; i++) {
    // 先涨后跌，制造趋势让引擎产生非 hold 动作
    const drift = i < days / 2 ? 0.008 : -0.008;
    prices.push(prices[i - 1] * (1 + drift + (Math.random() - 0.5) * 0.01));
  }
  return prices;
}

describe("runBacktest", () => {
  it("returns empty result for insufficient history", () => {
    const result = runBacktest({ ticker: "000001.SZ", prices: Array(50).fill(100), volumes: Array(50).fill(10000), days: 60 });
    expect(result.tradeCount).toBe(0);
  });

  it("runs backtest and produces equity curve", () => {
    const prices = generateTrendPrices(120);
    const volumes = Array(120).fill(10000).map(() => 5000 + Math.random() * 10000);
    const result = runBacktest({ ticker: "000001.SZ", prices, volumes, days: 60 });
    expect(result.trades.length).toBeGreaterThan(0);
    expect(result.equityCurve.length).toBeGreaterThan(0);
    expect(result.tradeCount).toBeGreaterThanOrEqual(0);
    expect(result.winRatePct).toBeGreaterThanOrEqual(0);
    expect(result.winRatePct).toBeLessThanOrEqual(100);
  });
});
