import { describe, it, expect } from "vitest";
import { detectMarketStress } from "./market-stress";
import { setMarketStressConfig, DEFAULT_MARKET_STRESS_CONFIG } from "../config/market-stress-config";

describe("detectMarketStress", () => {
  it("detects extreme market stress from low marketScore", () => {
    const result = detectMarketStress({ marketScore: 8, limitUpCount: 10, limitDownCount: 120, upCount: 200, downCount: 3000, ret1d: -2 });
    expect(result.level).toBe("extreme");
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it("detects elevated stress from many limit-down stocks", () => {
    const result = detectMarketStress({ marketScore: 25, limitUpCount: 30, limitDownCount: 50, upCount: 800, downCount: 2500, ret1d: -1 });
    expect(result.level).toBe("elevated");
  });

  it("detects individual limit move", () => {
    const result = detectMarketStress({ marketScore: 60, limitUpCount: 50, limitDownCount: 10, upCount: 2000, downCount: 1500, ret1d: 10.1 });
    expect(result.individualLimitMove).toBe(true);
    expect(result.reasons.some((r) => r.includes("涨跌停"))).toBe(true);
  });

  it("returns normal in calm market", () => {
    const result = detectMarketStress({ marketScore: 55, limitUpCount: 40, limitDownCount: 5, upCount: 2500, downCount: 1500, ret1d: 1.2 });
    expect(result.level).toBe("normal");
    expect(result.individualLimitMove).toBe(false);
  });

  it("respects custom market stress config", () => {
    const baseline = detectMarketStress({ marketScore: 25, limitUpCount: 40, limitDownCount: 5, upCount: 2500, downCount: 1500, ret1d: 1.2 });
    expect(baseline.level).toBe("elevated");

    setMarketStressConfig({
      ...DEFAULT_MARKET_STRESS_CONFIG,
      rules: DEFAULT_MARKET_STRESS_CONFIG.rules.map((r) =>
        r.marketScoreLe === 30 ? { ...r, marketScoreLe: 10 } : r
      ),
    });

    const withConfig = detectMarketStress({ marketScore: 25, limitUpCount: 40, limitDownCount: 5, upCount: 2500, downCount: 1500, ret1d: 1.2 });

    // 恢复默认避免影响其他测试
    setMarketStressConfig(DEFAULT_MARKET_STRESS_CONFIG);

    expect(withConfig.level).toBe("normal");
  });
});
