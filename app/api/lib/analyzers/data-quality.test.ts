import { describe, it, expect } from "vitest";
import { checkDataQuality } from "@/lib/data-quality";

describe("checkDataQuality", () => {
  it("reports healthy for normal data", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 10,
      ret1d: 2,
      sourceCount: 2,
    });
    expect(result.healthy).toBe(true);
    expect(result.issues.length).toBe(0);
  });

  it("flags short price history", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(10).fill(10),
      volumes: Array(10).fill(10000),
      close: 10,
      ret1d: 2,
    });
    expect(result.healthy).toBe(false);
    expect(result.issues.some((i) => i.includes("30"))).toBe(true);
  });

  it("flags zero close price", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 0,
      ret1d: 0,
    });
    expect(result.issues.some((i) => i.includes("最新价无效"))).toBe(true);
  });

  it("flags extreme daily return", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 10,
      ret1d: 25,
    });
    expect(result.issues.some((i) => i.includes("涨跌幅"))).toBe(true);
  });

  it("flags zero volume streak", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: [...Array(25).fill(10000), ...Array(5).fill(0)],
      close: 10,
      ret1d: 1,
    });
    expect(result.issues.some((i) => i.includes("成交量"))).toBe(true);
  });

  it("flags price discrepancy", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 10,
      ret1d: 1,
      sourceCount: 1,
      priceDiscrepancy: true,
    });
    expect(result.issues.some((i) => i.includes("多源") || i.includes("数据源"))).toBe(true);
  });

  it("parses YYYYMMDD lastTradeDate and computes daysSince", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 10,
      ret1d: 1,
      todayStr: "2026-06-19",
      lastTradeDate: "20260617",
    });
    expect(typeof result.daysSinceLastTrade).toBe("number");
    expect(Number.isNaN(result.daysSinceLastTrade)).toBe(false);
    expect(result.daysSinceLastTrade).toBe(2);
  });

  it("reflects dynamic sourceCount", () => {
    const result = checkDataQuality({
      ticker: "000001.SZ",
      prices: Array(30).fill(10),
      volumes: Array(30).fill(10000),
      close: 10,
      ret1d: 1,
      sourceCount: 5,
    });
    expect(result.sourceCount).toBe(5);
  });
});
