import { describe, it, expect } from "vitest";
import { screenCandidates, detectPattern } from "./screener";
import type { MarketBar, ScreenerConfig } from "./types";

function makeBars(ticker: string, closes: number[]): MarketBar[] {
  const bars: MarketBar[] = [];
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    // 构造小阳线，开盘略低于收盘，无长上影
    const o = c * 0.995;
    const h = c * 1.008;
    const l = o * 0.992;
    bars.push({
      ticker,
      date: `202601${String(i + 1).padStart(2, "0")}`,
      open: o,
      high: h,
      low: l,
      close: c,
      vol: 1000000 + i * 1000,
      amount: 10000000 + i * 10000,
    });
  }
  return bars;
}

const cfg: ScreenerConfig = {
  tradeDate: "20260120",
  universeSize: 300,
  topCount: 30,
  minSlopeAngle: 45,
  maxDistanceToMa10: 2,
  idealBodySize: 1.5,
  maxUpperShadow: 1.5,
  min10DayReturn: 20,
  max10DayReturn: 80,
  weights: { trend: 0.4, pullback: 0.3, volume: 0.2, sector: 0.1 },
  backtestDays: 120,
};

describe("screenCandidates", () => {
  it("选出沿 45° 上涨并回踩 MA10 的强势股", () => {
    // 构造 19 日强势上涨：从 10 涨到 24，最后一天回踩 MA10
    const closes = Array.from({ length: 20 }, (_, i) => 10 + i * (14 / 19));
    // 让最后一天收盘价接近 MA10，模拟回踩
    const ma10 = closes.slice(10, 20).reduce((a, b) => a + b, 0) / 10;
    closes[closes.length - 1] = ma10 * 1.002;

    const bars = makeBars("000001.SZ", closes);
    const map = new Map([["000001.SZ", bars]]);
    const names = new Map([["000001.SZ", "平安银行"]]);
    const industries = new Map([["000001.SZ", "银行"]]);

    const result = screenCandidates(map, names, industries, cfg);
    expect(result.candidates.length).toBeGreaterThan(0);
    const c = result.candidates[0];
    expect(c.ticker).toBe("000001.SZ");
    expect(c.return10d).toBeGreaterThanOrEqual(20);
    expect(c.scores.trend).toBeGreaterThan(60);
  });

  it("剔除 10 日涨幅不足的股票", () => {
    const closes = Array.from({ length: 20 }, (_, i) => 10 + i * 0.1);
    const bars = makeBars("000002.SZ", closes);
    const map = new Map([["000002.SZ", bars]]);
    const result = screenCandidates(map, new Map(), new Map(), cfg);
    expect(result.candidates.length).toBe(0);
  });

  it("识别假阴线形态", () => {
    const prevClose = 100;
    const bar: MarketBar = {
      ticker: "000003.SZ",
      date: "20260120",
      open: 103,
      high: 104,
      low: 100.5,
      close: 101.5,
      vol: 1000000,
      amount: 10000000,
    };
    const pattern = detectPattern(bar, prevClose);
    expect(pattern.type).toBe("fake_bear");
    expect(pattern.label).toBe("假阴线");
  });

  it("回测统计信号次数非负", () => {
    const closes = Array.from({ length: 40 }, (_, i) => 10 + i * 0.5);
    const bars = makeBars("000004.SZ", closes);
    const map = new Map([["000004.SZ", bars]]);
    const names = new Map([["000004.SZ", "Test"]]);
    const industries = new Map([["000004.SZ", "Test"]]);

    const result = screenCandidates(map, names, industries, cfg);
    if (result.candidates.length > 0) {
      expect(result.candidates[0].backtest.totalSignals).toBeGreaterThanOrEqual(0);
      expect(result.candidates[0].backtest.winRateOpen).toBeGreaterThanOrEqual(0);
      expect(result.candidates[0].backtest.winRateOpen).toBeLessThanOrEqual(100);
    }
  });
});
