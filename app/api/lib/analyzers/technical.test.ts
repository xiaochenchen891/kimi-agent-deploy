import { describe, it, expect } from "vitest";
import { analyzeTechnical } from "./technical";

function risingPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start + i);
}

function fallingPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start - i);
}

function flatVolumes(n: number, vol = 1000): number[] {
  return Array.from({ length: n }, () => vol);
}

describe("analyzeTechnical", () => {
  it("scores high for strong uptrend", () => {
    const prices = risingPrices(40);
    const result = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      macdCross: "golden",
      kdjK: 60,
      kdjD: 50,
      kdjJ: 80,
      kdjCross: "golden",
      obv: 50000,
      obvMa5: 45000,
      pdi: 30,
      mdi: 15,
      adx: 30,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
    });
    expect(result.score).toBeGreaterThan(70);
    expect(result.trend).toBe("up");
    expect(result.levels.addPrice).toBeLessThan(result.levels.reducePrice);
    expect(result.evidence.some((e) => e.includes("趋势"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("动量"))).toBe(true);
  });

  it("scores low for strong downtrend", () => {
    const prices = fallingPrices(40, 140);
    const result = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 35,
      macd: -1,
      macdCross: "dead",
      kdjK: 40,
      kdjD: 50,
      kdjJ: 20,
      kdjCross: "dead",
      obv: 30000,
      obvMa5: 35000,
      pdi: 15,
      mdi: 30,
      adx: 30,
      ma5: 105,
      ma10: 110,
      ma20: 120,
      volRatio: 0.8,
      ret1d: -1.5,
      ret5d: -6,
      bbPos: 45,
      bias5: -1,
    });
    expect(result.score).toBeLessThan(40);
    expect(result.trend).toBe("down");
  });

  it("detects oversold signals in a downtrend", () => {
    const prices = fallingPrices(40, 120);
    const result = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 25,
      macd: -0.5,
      ma5: 81,
      ma10: 83,
      ma20: 85,
      volRatio: 1.1,
      ret1d: -0.5,
      ret5d: -4,
      bbPos: 8,
      bias5: -6,
    });
    // 空头趋势和 MACD 绿柱会压制综合分，但超买超卖维度应识别出超卖
    expect(result.evidence.some((e) => e.includes("超卖"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("均线空头排列"))).toBe(true);
  });

  it("weights dimensions independently", () => {
    const prices = risingPrices(40);
    const result = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
    });
    expect(result.evidence.length).toBeGreaterThanOrEqual(5);
    expect(result.evidence.some((e) => e.includes("趋势（30%）"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("动量（25%）"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("超买超卖（20%）"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("量价（15%）"))).toBe(true);
    expect(result.evidence.some((e) => e.includes("技术预警（10%）"))).toBe(true);
  });

  it("incorporates bearish warnings", () => {
    const prices = risingPrices(40);
    const base = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
    });
    const withWarnings = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
      warnings: [
        { level: "critical", type: "顶背离", msg: "价格新高但RSI走弱" },
        { level: "warning", type: "MACD缩短", msg: "MACD红柱缩短" },
      ],
    });
    expect(withWarnings.score).toBeLessThan(base.score);
    expect(withWarnings.evidence.some((e) => e.includes("技术预警"))).toBe(true);
  });

  it("boosts score for bullish warnings", () => {
    const prices = fallingPrices(40, 120);
    const base = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 35,
      macd: -0.5,
      ma5: 81,
      ma10: 83,
      ma20: 85,
      volRatio: 1.1,
      ret1d: -0.5,
      ret5d: -4,
      bbPos: 8,
      bias5: -6,
    });
    const withWarnings = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 35,
      macd: -0.5,
      ma5: 81,
      ma10: 83,
      ma20: 85,
      volRatio: 1.1,
      ret1d: -0.5,
      ret5d: -4,
      bbPos: 8,
      bias5: -6,
      warnings: [
        { level: "caution", type: "KDJ金叉", msg: "KDJ金叉形成" },
        { level: "caution", type: "KDJ超卖", msg: "KDJ-J=-10 进入极端超卖区" },
      ],
    });
    expect(withWarnings.score).toBeGreaterThan(base.score);
  });

  it("does not double-penalize consecutive-up warnings", () => {
    const prices = risingPrices(40);
    const base = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
    });
    const withConsecutiveWarning = analyzeTechnical({
      prices,
      volumes: flatVolumes(40),
      close: prices[prices.length - 1],
      rsi: 55,
      macd: 1,
      ma5: 136,
      ma10: 131,
      ma20: 121,
      volRatio: 1.6,
      ret1d: 1.5,
      ret5d: 6,
      bbPos: 55,
      bias5: 1,
      warnings: [{ level: "warning", type: "连涨偏长", msg: "连涨7天" }],
    });
    expect(withConsecutiveWarning.score).toBe(base.score);
    expect(withConsecutiveWarning.evidence.some((e) => e.includes("连涨偏长"))).toBe(false);
  });
});
