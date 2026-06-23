import { describe, it, expect } from "vitest";
import { analyzeFundamental } from "./fundamental";

describe("analyzeFundamental", () => {
  it("throws when no data", () => {
    expect(() => analyzeFundamental(null)).toThrow("缺少基本面财务指标数据");
    expect(() => analyzeFundamental({ ticker: "000001.SZ" })).toThrow("缺少基本面财务指标数据");
  });

  it("scores high for strong growth and quality", () => {
    const result = analyzeFundamental({
      ticker: "000001.SZ",
      latestIndicator: {
        annDate: "20240425",
        endDate: "20240331",
        qSalesYoy: 35,
        qProfitYoy: 42,
        qOpProfitYoy: 38,
        roe: 18,
        grossprofitMargin: 38,
        netprofitMargin: 22,
        debtToAssets: 35,
        ocfps: 2.5,
        eps: 2.8,
      },
      forecast: { annDate: "20240425", type: "预增", pChangeMin: 30, pChangeMax: 50 },
    });
    expect(result.score).toBeGreaterThanOrEqual(75);
    expect(result.growthScore).toBeGreaterThan(70);
    expect(result.qualityScore).toBeGreaterThan(70);
    expect(result.evidence.some((e) => e.includes("高成长"))).toBe(true);
  });

  it("scores low for declining fundamentals", () => {
    const result = analyzeFundamental({
      ticker: "000001.SZ",
      latestIndicator: {
        annDate: "20240425",
        endDate: "20240331",
        qSalesYoy: -15,
        qProfitYoy: -30,
        roe: 2,
        grossprofitMargin: 10,
        netprofitMargin: 1,
        debtToAssets: 78,
        ocfps: -0.5,
        eps: 0.2,
      },
      express: { annDate: "20240425", endDate: "20240331", revenueYoy: -12, profitYoy: -25 },
    });
    expect(result.score).toBeLessThan(40);
    expect(result.evidence.some((e) => e.includes("承压"))).toBe(true);
  });
});
