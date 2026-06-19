import { describe, it, expect } from "vitest";
import { DEFAULT_MARKET_STRESS_CONFIG, getMarketStressConfig, setMarketStressConfig } from "./market-stress-config";

describe("market-stress-config", () => {
  it("extreme rules come before elevated rules", () => {
    const levels = DEFAULT_MARKET_STRESS_CONFIG.rules.map((r) => r.level);
    const firstElevated = levels.indexOf("elevated");
    const lastExtreme = levels.lastIndexOf("extreme");
    expect(lastExtreme).toBeLessThan(firstElevated);
  });

  it("individual limit move threshold is positive", () => {
    expect(DEFAULT_MARKET_STRESS_CONFIG.individualLimitMoveThreshold).toBeGreaterThan(0);
  });

  it("getMarketStressConfig returns current config", () => {
    const custom = { ...DEFAULT_MARKET_STRESS_CONFIG, individualLimitMoveThreshold: 15 };
    setMarketStressConfig(custom);
    expect(getMarketStressConfig().individualLimitMoveThreshold).toBe(15);
    setMarketStressConfig(DEFAULT_MARKET_STRESS_CONFIG);
  });
});
