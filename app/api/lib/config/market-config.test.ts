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

  it("covers common market scenarios and has a default score", () => {
    const { marketScoreRules, defaultMarketScore } = DEFAULT_MARKET_CONFIG;
    expect(defaultMarketScore).toBeDefined();

    const scoreFor = (up: number, down: number) => {
      for (const rule of marketScoreRules) {
        const upOk = rule.limitUpGt === undefined || up > rule.limitUpGt;
        const upLowOk = rule.limitUpLt === undefined || up < rule.limitUpLt;
        const downOk = rule.limitDownGt === undefined || down > rule.limitDownGt;
        const downLowOk = rule.limitDownLt === undefined || down < rule.limitDownLt;
        if (upOk && upLowOk && downOk && downLowOk) return rule.score;
      }
      return defaultMarketScore;
    };

    // 真实出现过的 60/30 场景不再返回 null
    expect(scoreFor(60, 30)).toBe(55);
    // 温和的平衡行情有兜底中性分
    expect(scoreFor(10, 10)).toBe(defaultMarketScore);
  });

  it("getMarketConfig returns current config", () => {
    const custom = { ...DEFAULT_MARKET_CONFIG, marketSentimentTTL: 1000 };
    setMarketConfig(custom);
    expect(getMarketConfig().marketSentimentTTL).toBe(1000);
    setMarketConfig(DEFAULT_MARKET_CONFIG);
  });
});
