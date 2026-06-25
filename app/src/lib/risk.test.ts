import { describe, it, expect } from "vitest";
import { createPlaceholderStock, recalcFromHistory, calcEarlyWarnings, detectBottomSignals } from "./risk";
import { getTechnicalThresholds } from "./config/technical-config";
import type { StockInput } from "@/types/stock";

const base: StockInput = { name: "Test", ticker: "000001.SZ", sector: "Bank" };

function risingPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start + i);
}

function flatVolumes(n: number, vol = 1000): number[] {
  return Array.from({ length: n }, () => vol);
}

describe("createPlaceholderStock", () => {
  it("marks stock as placeholder and zeroes fields", () => {
    const s = createPlaceholderStock(base);
    expect(s.isPlaceholder).toBe(true);
    expect(s.close).toBe(0);
    expect(s.signals).toEqual([]);
    expect(s.warnings).toEqual([]);
    expect(s.topSignals).toEqual([]);
    expect(s.bottomSignals).toEqual([]);
  });
});

describe("recalcFromHistory", () => {
  it("returns placeholder for insufficient history", () => {
    const result = recalcFromHistory(createPlaceholderStock(base), [100, 101], [1000, 1000]);
    expect(result.isPlaceholder).toBe(true);
  });

  it("computes indicators and clears placeholder for sufficient history", () => {
    const prices = risingPrices(30);
    const vols = flatVolumes(30);
    const result = recalcFromHistory(createPlaceholderStock(base), prices, vols);
    expect(result.isPlaceholder).toBe(false);
    expect(result.close).toBe(prices[prices.length - 1]);
    expect(result.ret1d).toBeGreaterThan(0);
    expect(result.signals.length).toBeGreaterThan(0);
    expect(result.warnings).toBeDefined();
  });

  it("reduces risk score when risk appetite is high", () => {
    const prices = risingPrices(30);
    const vols = flatVolumes(30);
    const low = recalcFromHistory(createPlaceholderStock(base), prices, vols, { riskAppetite: 0 });
    const high = recalcFromHistory(createPlaceholderStock(base), prices, vols, { riskAppetite: 15 });
    expect(high.riskScore).toBeLessThan(low.riskScore);
  });

  it("includes OBV divergence in risk score", () => {
    // 构造两段几乎相同的价格序列，只有最后一天成交量不同
    // 前段横盘，随后 4 天放量上涨，最后一天下跌：baseline 放量下跌（obv 跌破均线），divergence 缩量下跌（obv 仍在均线上方）
    const prices = Array.from({ length: 25 }, () => 100)
      .concat([102, 104, 106, 108])
      .concat([106]);
    const baselineVols = Array.from({ length: 29 }, () => 10000).concat([100000]);
    const divergenceVols = Array.from({ length: 29 }, () => 10000).concat([100]);

    const baseline = recalcFromHistory(createPlaceholderStock(base), prices, baselineVols);
    const divergence = recalcFromHistory(createPlaceholderStock(base), prices, divergenceVols);

    expect(baseline.dim.obv).toBe(0);
    expect(divergence.dim.obv).toBeGreaterThan(0);
    expect(divergence.riskScore).toBeGreaterThan(baseline.riskScore);
  });

  it("calibrates predScore base from backtest results", () => {
    const prices = risingPrices(30);
    const vols = flatVolumes(30);
    const baseline = recalcFromHistory(createPlaceholderStock(base), prices, vols);
    const bullish = recalcFromHistory(createPlaceholderStock(base), prices, vols, {
      predScoreCalibration: { excessReturnPct: 8, winRatePct: 65 },
    });
    const bearish = recalcFromHistory(createPlaceholderStock(base), prices, vols, {
      predScoreCalibration: { excessReturnPct: -5, winRatePct: 40 },
    });
    expect(bullish.predScore).toBeGreaterThan(baseline.predScore);
    expect(bearish.predScore).toBeLessThan(baseline.predScore);
  });

  it("entryZone references the same add zone as PriceChart", () => {
    const prices = risingPrices(30);
    const vols = flatVolumes(30);
    const result = recalcFromHistory(createPlaceholderStock(base), prices, vols);
    expect(result.addZoneLow).toBeDefined();
    expect(result.addZoneHigh).toBeDefined();
    expect(result.stopLoss).toBeDefined();
    // entryZone 必须引用与 PriceChart 蓝色区同源的 addZoneLow/addZoneHigh
    expect(result.entryZone).toContain(result.addZoneLow!.toFixed(1));
    expect(result.entryZone).toContain(result.addZoneHigh!.toFixed(1));
    // 低风险场景下 entryZone 也应引用 stopLoss
    if (result.riskScore < 50) {
      expect(result.entryZone).toContain(result.stopLoss!.toFixed(1));
    }
  });

  it("entryZone tiers align with backend checkRisk thresholds", () => {
    const prices = risingPrices(30);
    const vols = flatVolumes(30);
    const result = recalcFromHistory(createPlaceholderStock(base), prices, vols);
    // 与后端 checkRisk 的 85/70 阈值对齐
    if (result.riskScore >= 85) {
      expect(result.entryZone).toMatch(/清仓|空仓/);
    } else if (result.riskScore >= 70) {
      expect(result.entryZone).toMatch(/不再加仓/);
    } else if (result.riskScore >= 30) {
      expect(result.entryZone).toMatch(/可考虑加仓|可补仓/);
    } else {
      expect(result.entryZone).toMatch(/适合加仓|相对安全/);
    }
    // 旧版 50-69 的“等回调到 MA10”文案已废弃
    expect(result.entryZone).not.toMatch(/等回调到.*MA10/);
  });
});

describe("calcEarlyWarnings", () => {
  it("returns empty for short price history", () => {
    const warnings = calcEarlyWarnings({
      prices: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      vols: flatVolumes(9),
      rsi: 50,
      macd: 0,
      bias5: 0,
      bias20: 0,
      volRatio: 1,
      bbPos: 50,
      consecutive: 0,
      close: 9,
      ret1d: 1,
      ma5: 7,
      ma10: 5,
      ma20: 5,
    });
    expect(warnings).toEqual([]);
  });

  it("detects RSI overbought", () => {
    const warnings = calcEarlyWarnings({
      prices: risingPrices(30),
      vols: flatVolumes(30),
      rsi: 82,
      macd: 0,
      bias5: 2,
      bias20: 0,
      volRatio: 1,
      bbPos: 50,
      consecutive: 0,
      close: 129,
      ret1d: 1,
      ma5: 127,
      ma10: 124,
      ma20: 120,
    });
    expect(warnings.some((w) => w.type === "RSI超买")).toBe(true);
  });

  it("detects high bias20", () => {
    const warnings = calcEarlyWarnings({
      prices: risingPrices(30),
      vols: flatVolumes(30),
      rsi: 50,
      macd: 0,
      bias5: 4,
      bias20: 20,
      volRatio: 1,
      bbPos: 50,
      consecutive: 0,
      close: 129,
      ret1d: 1,
      ma5: 125,
      ma10: 120,
      ma20: 110,
    });
    expect(warnings.some((w) => w.type.includes("乖离"))).toBe(true);
  });
});


describe("signal category", () => {
  it("tags RSI overbought as top and RSI oversold as bottom", () => {
    const top = calcEarlyWarnings({
      prices: risingPrices(30),
      vols: flatVolumes(30),
      rsi: 82,
      macd: 0,
      bias5: 2,
      bias20: 0,
      volRatio: 1,
      bbPos: 50,
      consecutive: 0,
      close: 129,
      ret1d: 1,
      ma5: 127,
      ma10: 124,
      ma20: 120,
    });
    const rsiTop = top.find((w) => w.type === "RSI超买");
    expect(rsiTop?.category).toBe("top");

    const bottom = calcEarlyWarnings({
      prices: risingPrices(30),
      vols: flatVolumes(30),
      rsi: 15,
      macd: 0,
      bias5: -2,
      bias20: 0,
      volRatio: 1,
      bbPos: 50,
      consecutive: 0,
      close: 129,
      ret1d: -1,
      ma5: 127,
      ma10: 124,
      ma20: 120,
    });
    const rsiBottom = bottom.find((w) => w.type === "RSI超卖");
    expect(rsiBottom?.category).toBe("bottom");
  });
});

describe("detectBottomSignals", () => {
  it("detects hammer pattern", () => {
    // 价格先跌，最后一天出现长下影线反弹（close > open，low 远低于前收和 close）
    const prices = Array.from({ length: 15 }, (_, i) => 100 - i);
    // 最后一天收阳线：close > prevClose
    prices[prices.length - 1] = prices[prices.length - 2] + 2;
    const lows = prices.map((p, i) => (i === prices.length - 1 ? p - 6 : p - 0.3));
    const highs = prices.map((p, i) => (i === prices.length - 1 ? p + 0.3 : p + 0.3));
    const vols = flatVolumes(15);
    const result = detectBottomSignals({
      prices,
      highs,
      lows,
      vols,
      cfg: getTechnicalThresholds(),
      close: prices[prices.length - 1],
      ret1d: 1,
      volRatio: 0.6,
      bbPos: 15,
      macdHist: -0.1,
    });
    expect(result.some((w) => w.type === "锤子线")).toBe(true);
  });
});
