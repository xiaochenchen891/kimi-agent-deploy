import { describe, it, expect } from "vitest";
import { backtestDivergence, renderDivergenceWhy } from "./signal-probability";

describe("backtestDivergence", () => {
  it("returns undefined stats for insufficient history", () => {
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i);
    const result = backtestDivergence(prices);
    expect(result.rsi).toBeUndefined();
    expect(result.macd).toBeUndefined();
  });

  it("detects rsi divergence and computes forward return", () => {
    // 构造一段价格创新高但 RSI 走弱的数据
    const prices: number[] = [];
    for (let i = 0; i < 40; i++) {
      prices.push(100 + i * 0.5 + Math.sin(i) * 2);
    }
    // 最后几天强行让价格创新高但 RSI 不创新高（通过大涨一天、小涨一天交替制造 RSI 走弱）
    prices.push(prices[prices.length - 1] + 5);
    prices.push(prices[prices.length - 1] + 1);
    prices.push(prices[prices.length - 1] + 5); // 价格新高

    const result = backtestDivergence(prices, { horizonDays: 3, minSampleSize: 1 });
    expect(result.rsi).toBeDefined();
    expect(result.rsi!.count).toBeGreaterThan(0);
  });

  it("honors minSampleSize", () => {
    const prices = Array.from({ length: 50 }, (_, i) => 100 + i);
    const result = backtestDivergence(prices, { minSampleSize: 1000 });
    expect(result.rsi).toBeUndefined();
    expect(result.macd).toBeUndefined();
  });
});

describe("renderDivergenceWhy", () => {
  it("returns undefined when stat is missing", () => {
    expect(renderDivergenceWhy("rsi", {})).toBeUndefined();
  });

  it("renders a stat-based explanation", () => {
    const why = renderDivergenceWhy("rsi", {
      rsi: {
        count: 20,
        winCount: 6,
        lossCount: 14,
        winRate: 30,
        avgReturn: -2.5,
        medianReturn: -1.8,
        maxGain: 5,
        maxLoss: -12,
      },
    });
    expect(why).toContain("20 次");
    expect(why).toContain("正收益概率 30.0%");
    expect(why).toContain("最大回撤 -12.0%");
  });
});
