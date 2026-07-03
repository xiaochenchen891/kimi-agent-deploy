import { describe, it, expect } from "vitest";
import { screenCandidates, scoreBreakout, scoreVolume } from "./screener";
import type { MarketBar, ScreenerConfig } from "./types";

function makeBars(ticker: string, closes: number[], opts: { vols?: number[]; opens?: number[]; highs?: number[]; lows?: number[] } = {}): MarketBar[] {
  const bars: MarketBar[] = [];
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    const o = opts.opens?.[i] ?? c * 0.995;
    const h = opts.highs?.[i] ?? c * 1.008;
    const l = opts.lows?.[i] ?? o * 0.992;
    bars.push({
      ticker,
      date: `202601${String(i + 1).padStart(2, "0")}`,
      open: o,
      high: h,
      low: l,
      close: c,
      vol: opts.vols?.[i] ?? 1000000 + i * 1000,
      amount: 10000000 + i * 10000,
    });
  }
  return bars;
}

const cfg: ScreenerConfig = {
  tradeDate: "20260130",
  universeSize: 300,
  topCount: 30,
  minSlopeAngle: 40,
  lookbackDays: 20,
  minVolumeExpansion: 1.2,
  minBodySize: 2,
  min10DayReturn: 20,
  max10DayReturn: 80,
  minTrendScore: 60,
  stopLossPct: -3,
  takeProfitPct: 0,
  weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
  backtestDays: 120,
};

describe("screenCandidates", () => {
  it("选出突破新高且放量上涨的强势股", () => {
    // 构造 29 日强势上涨：从 10 涨到 24，最后一天创新高并放量，阳线实体约 3%
    const closes = Array.from({ length: 30 }, (_, i) => 10 + i * (14 / 29));
    const opens = closes.map((c) => c * 0.97);
    const highs = closes.map((c) => c);
    const vols = Array.from({ length: 30 }, (_, i) => 1000000 + i * 10000);
    // 最后 3 天放量
    vols[vols.length - 3] = 5000000;
    vols[vols.length - 2] = 5000000;
    vols[vols.length - 1] = 5000000;

    const bars = makeBars("000001.SZ", closes, { opens, highs, vols });
    const map = new Map([["000001.SZ", bars]]);
    const names = new Map([["000001.SZ", "平安银行"]]);
    const industries = new Map([["000001.SZ", "银行"]]);

    const result = screenCandidates(map, names, industries, cfg);
    expect(result.candidates.length).toBeGreaterThan(0);
    const c = result.candidates[0];
    expect(c.ticker).toBe("000001.SZ");
    expect(c.return10d).toBeGreaterThanOrEqual(20);
    expect(c.scores.trend).toBeGreaterThanOrEqual(60);
    expect(c.scores.breakout).toBeGreaterThanOrEqual(90);
    expect(c.volumeExpansion).toBeGreaterThanOrEqual(1.2);
    expect(c.bodySize).toBeGreaterThanOrEqual(2);
  });

  it("剔除未突破新高的股票", () => {
    const closes = Array.from({ length: 30 }, (_, i) => 10 + i * 0.2);
    // 最高价出现在第一天，最后一天没有创新高
    const highs = Array.from({ length: 30 }, (_, i) => (i === 0 ? 100 : closes[i] * 1.005));
    const bars = makeBars("000002.SZ", closes, { highs });
    const map = new Map([["000002.SZ", bars]]);
    const result = screenCandidates(map, new Map(), new Map(), cfg);
    expect(result.candidates.length).toBe(0);
  });

  it("剔除量能未扩张的股票", () => {
    const closes = Array.from({ length: 30 }, (_, i) => 10 + i * (14 / 29));
    const highs = Array.from({ length: 30 }, (_, i) => closes[i] * 1.01);
    const vols = Array.from({ length: 30 }, () => 1000000);
    const bars = makeBars("000003.SZ", closes, { highs, vols });
    const map = new Map([["000003.SZ", bars]]);
    const result = screenCandidates(map, new Map(), new Map(), cfg);
    expect(result.candidates.length).toBe(0);
  });

  it("回测统计信号次数非负", () => {
    const closes = Array.from({ length: 50 }, (_, i) => 10 + i * 0.5);
    const highs = Array.from({ length: 50 }, (_, i) => closes[i] * 1.01);
    const vols = Array.from({ length: 50 }, (_, i) => 1000000 + i * 20000);
    const bars = makeBars("000004.SZ", closes, { highs, vols });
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

describe("scoreBreakout", () => {
  it("收盘价创 20 日新高时突破分为满分", () => {
    const closes = Array.from({ length: 20 }, (_, i) => 10 + i);
    const bars = makeBars("T", closes, { highs: closes.map((c) => c) });
    const last = bars[bars.length - 1];
    const result = scoreBreakout(last, bars, { ...cfg, lookbackDays: 20 });
    expect(result.score).toBe(100);
    expect(result.distanceToHigh).toBeCloseTo(0, 2);
  });

  it("收盘价略低于新高时突破分线性下降", () => {
    const closes = Array.from({ length: 20 }, (_, i) => 10 + i);
    const bars = makeBars("T", closes, { highs: closes.map((c) => c) });
    const last = { ...bars[bars.length - 1], close: 28.5 }; // 新高 29，低约 1.72%
    const result = scoreBreakout(last, bars, { ...cfg, lookbackDays: 20 });
    expect(result.score).toBeLessThan(100);
    expect(result.score).toBeGreaterThan(50);
  });
});

describe("entryMode", () => {
  it("breakout 模式下能正常产生回测收益", () => {
    // 构造 40 日强势上涨，最后一天创新高并放量
    const closes = Array.from({ length: 40 }, (_, i) => 10 + i * (14 / 29));
    const opens = closes.map((c) => c * 0.97);
    const highs = closes.map((c) => c);
    const vols = Array.from({ length: 40 }, (_, i) => (i >= 37 ? 2500000 : 1000000));
    const bars = makeBars("000001.SZ", closes, { opens, highs, vols });
    const map = new Map([["000001.SZ", bars]]);
    const cfgBreakout: ScreenerConfig = { ...cfg, entryMode: "breakout" };

    const result = screenCandidates(map, new Map([["000001.SZ", "平安银行"]]), new Map([["000001.SZ", "银行"]]), cfgBreakout);
    expect(result.candidates.length).toBeGreaterThan(0);
    const c = result.candidates[0];
    expect(c.backtest.totalSignals).toBeGreaterThan(0);
    expect(Number.isFinite(c.backtest.avgReturnClose)).toBe(true);
  });
});

describe("scoreVolume", () => {
  it("量能扩张时得分更高", () => {
    const baseVol = Array.from({ length: 17 }, () => 1000000);
    const highVol = Array.from({ length: 3 }, () => 2500000);
    const bars = makeBars("T", Array.from({ length: 20 }, (_, i) => 10 + i), { vols: [...baseVol, ...highVol] });
    const score = scoreVolume(bars);
    expect(score).toBeGreaterThan(60);
  });
});
