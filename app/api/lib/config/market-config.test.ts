import { describe, it, expect } from "vitest";
import { DEFAULT_MARKET_CONFIG, getMarketConfig, setMarketConfig } from "./market-config";

describe("market-config", () => {
  it("has default focus keywords", () => {
    expect(DEFAULT_MARKET_CONFIG.defaultFocusSectorKeywords.length).toBeGreaterThan(0);
  });

  it("has US concept leaders", () => {
    expect(DEFAULT_MARKET_CONFIG.usConceptLeaders.length).toBeGreaterThan(0);
    expect(DEFAULT_MARKET_CONFIG.usConceptLeaders[0].symbol).toBeDefined();
  });

  it("market score rules are ordered from strongest to weakest", () => {
    const scores = DEFAULT_MARKET_CONFIG.marketScoreRules.map((r) => r.score);
    for (let i = 1; i < scores.length; i++) {
      // 允许相等，但总体应呈递减趋势（强规则在前）
      expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
    }
  });

  it("getMarketConfig returns current config", () => {
    const custom = { ...DEFAULT_MARKET_CONFIG, marketSentimentTTL: 1000 };
    setMarketConfig(custom);
    expect(getMarketConfig().marketSentimentTTL).toBe(1000);
    setMarketConfig(DEFAULT_MARKET_CONFIG);
  });
});
