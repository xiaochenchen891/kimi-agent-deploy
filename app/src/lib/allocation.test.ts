import { describe, it, expect } from "vitest";
import { calcAlloc, calcAllocMax, normalizeAllocs, calcRiskAppetite } from "./allocation";
import type { Stock } from "@/types/stock";

function makeStock(partial: Partial<Stock> = {}): Stock {
  return {
    name: "Test",
    ticker: "000001.SZ",
    sector: "Test",
    close: 100,
    prevClose: 99,
    ret1d: 1,
    ret5d: 0,
    ret20d: 0,
    ma5: 100,
    ma10: 100,
    ma20: 100,
    bias5: 0,
    bias20: 0,
    rsi: 50,
    macd: 0,
    macdDea: 0,
    macdHist: 0,
    kdjK: 50,
    kdjD: 50,
    kdjJ: 50,
    obv: 0,
    obvMa5: 0,
    obvMa10: 0,
    pdi: 0,
    mdi: 0,
    adx: 0,
    adxr: 0,
    volRatio: 1,
    bbPos: 50,
    consecutive: 0,
    predScore: 50,
    riskScore: 50,
    signals: [],
    riskFactors: [],
    entryZone: "",
    dim: { bias: 0, rsi: 0, up: 0, vol: 0, bb: 0, macd: 0, macdHist: 0, kdj: 0, obv: 0, adx: 0 },
    ...partial,
  };
}

describe("calcAlloc", () => {
  it("returns 0 for placeholder stocks", () => {
    expect(calcAlloc(makeStock({ isPlaceholder: true }), 0)).toBe(0);
  });

  it("suggests higher allocation when user is underweight", () => {
    const low = calcAlloc(makeStock({ riskScore: 30, bias5: 0, ma10: 100 }), 5);
    const high = calcAlloc(makeStock({ riskScore: 30, bias5: 0, ma10: 100 }), 45);
    expect(low).toBeGreaterThan(high);
  });

  it("increases allocation when price is below support", () => {
    const below = calcAlloc(makeStock({ riskScore: 30, bias5: -6, ma10: 100 }), 20);
    const above = calcAlloc(makeStock({ riskScore: 30, bias5: 6, ma10: 100 }), 20);
    expect(below).toBeGreaterThan(above);
  });

  it("clamps output within volatility-aware range", () => {
    expect(calcAlloc(makeStock({ riskScore: 0, bias5: -20, ma10: 100 }), 0)).toBe(50);
    expect(calcAlloc(makeStock({ riskScore: 70, bias5: 20, ma10: 100 }), 60)).toBe(0);
  });

  it("uses lower max for high-volatility stocks", () => {
    expect(calcAllocMax(makeStock({ ticker: "300001.SZ", riskScore: 30 }))).toBe(40);
    expect(calcAllocMax(makeStock({ ticker: "688001.SH", riskScore: 30 }))).toBe(40);
    expect(calcAllocMax(makeStock({ ticker: "430001.BJ", riskScore: 30 }))).toBe(30);
  });

  it("uses higher max for low-volatility stocks", () => {
    expect(calcAllocMax(makeStock({ ticker: "000001.SZ", sector: "银行", riskScore: 30 }))).toBe(60);
  });

  it("returns 0 for extreme risk score", () => {
    expect(calcAlloc(makeStock({ riskScore: 100, bias5: 20, ma10: 150 }), 60)).toBe(0);
  });

  it("returns 0 when decision action is sell", () => {
    expect(calcAlloc(makeStock({ riskScore: 0 }), 50, { action: "sell" })).toBe(0);
  });
});

describe("normalizeAllocs", () => {
  it("normalizes allocations to sum to 100", () => {
    const result = normalizeAllocs([20, 30, 50]);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("clamps outliers and redistributes", () => {
    const result = normalizeAllocs([80, 10, 10]);
    expect(result[0]).toBe(50);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
    expect(result.every((r) => r >= 5 && r <= 50)).toBe(true);
  });

  it("respects per-stock max caps", () => {
    const result = normalizeAllocs([60, 60, 10], { maxPcts: [30, 60, 50] });
    expect(result[0]).toBeLessThanOrEqual(30);
    expect(result[1]).toBeLessThanOrEqual(60);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("handles zero sum evenly", () => {
    const result = normalizeAllocs([0, 0, 0]);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
    expect(result.every((r) => r >= 33 && r <= 34)).toBe(true);
  });

  it("respects per-stock floors", () => {
    const result = normalizeAllocs([0, 10, 10], { floors: [0, 5, 5] });
    expect(result[0]).toBe(0);
    expect(result.reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("calcRiskAppetite", () => {
  it("is higher when AI suggests heavy allocation", () => {
    expect(calcRiskAppetite(35, 0)).toBeGreaterThan(calcRiskAppetite(10, 0));
  });

  it("is higher when user is underweight", () => {
    expect(calcRiskAppetite(30, 5)).toBeGreaterThan(calcRiskAppetite(30, 30));
  });

  it("caps at 20", () => {
    expect(calcRiskAppetite(40, 0)).toBe(20);
  });
});
