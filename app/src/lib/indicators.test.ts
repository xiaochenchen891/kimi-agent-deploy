import { describe, it, expect } from "vitest";
import {
  calcMA,
  calcEMA,
  calcRSI,
  calcMACD,
  calcBBPos,
  calcVolRatio,
  calcConsecutive,
  countTrendDays,
} from "./indicators";

describe("calcMA", () => {
  it("computes simple moving average", () => {
    expect(calcMA([1, 2, 3, 4, 5], 5)).toBe(3);
  });

  it("uses available data when length is less than period", () => {
    expect(calcMA([1, 2, 3], 5)).toBe(2);
  });
});

describe("calcEMA", () => {
  it("returns same length as input", () => {
    const result = calcEMA([1, 2, 3, 4, 5], 12);
    expect(result).toHaveLength(5);
    expect(result[result.length - 1]).toBeGreaterThan(result[0]);
  });
});

describe("calcRSI", () => {
  it("returns null for insufficient data", () => {
    expect(calcRSI([100])).toBeNull();
  });

  it("rises with consistent gains", () => {
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(calcRSI(prices)).toBeGreaterThan(70);
  });

  it("falls with consistent losses", () => {
    const prices = Array.from({ length: 20 }, (_, i) => 120 - i);
    expect(calcRSI(prices)).toBeLessThan(30);
  });
});

describe("calcMACD", () => {
  it("returns null for insufficient data", () => {
    expect(calcMACD(Array.from({ length: 10 }, (_, i) => i))).toBeNull();
  });

  it("is positive for upward trend", () => {
    const prices = Array.from({ length: 40 }, (_, i) => 100 + i);
    expect(calcMACD(prices)).toBeGreaterThan(0);
  });

  it("is negative for downward trend", () => {
    const prices = Array.from({ length: 40 }, (_, i) => 140 - i);
    expect(calcMACD(prices)).toBeLessThan(0);
  });
});

describe("calcBBPos", () => {
  it("returns null for insufficient data", () => {
    expect(calcBBPos([1, 2, 3])).toBeNull();
  });

  it("is high near upper band", () => {
    const prices = Array.from({ length: 25 }, (_, i) => (i === 24 ? 200 : 100));
    expect(calcBBPos(prices)).toBeGreaterThan(80);
  });

  it("is low near lower band", () => {
    const prices = Array.from({ length: 25 }, (_, i) => (i === 24 ? 0 : 100));
    expect(calcBBPos(prices)).toBeLessThan(20);
  });
});

describe("calcVolRatio", () => {
  it("returns null for single volume", () => {
    expect(calcVolRatio([1000])).toBeNull();
  });

  it("reflects increased volume", () => {
    const vols = [1000, 1000, 1000, 1000, 1000, 2000];
    expect(calcVolRatio(vols)).toBe(2);
  });
});

describe("calcConsecutive", () => {
  it("counts consecutive up days", () => {
    expect(calcConsecutive([1, 2, 3, 4, 5])).toBe(4);
    expect(calcConsecutive([1, 2, 3, 2, 3, 4])).toBe(2);
  });

  it("returns 0 for flat/declining", () => {
    expect(calcConsecutive([5, 4, 3])).toBe(0);
  });
});

describe("countTrendDays", () => {
  it("returns null for short history", () => {
    expect(countTrendDays([1, 2, 3])).toBeNull();
  });

  it("detects 多头 trend", () => {
    const prices = Array.from({ length: 25 }, (_, i) => 100 + i);
    const result = countTrendDays(prices)!;
    expect(result.trend).toBe("多头");
    expect(result.days).toBeGreaterThan(0);
  });

  it("detects 空头 trend", () => {
    const prices = Array.from({ length: 25 }, (_, i) => 125 - i);
    const result = countTrendDays(prices)!;
    expect(result.trend).toBe("空头");
    expect(result.days).toBeGreaterThan(0);
  });
});
