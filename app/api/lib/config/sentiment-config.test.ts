import { describe, it, expect } from "vitest";
import { DEFAULT_SENTIMENT_CONFIG, getSentimentConfig, setSentimentConfig } from "./sentiment-config";

describe("sentiment-config", () => {
  it("has non-empty lexicons", () => {
    expect(DEFAULT_SENTIMENT_CONFIG.lexicon.bullish.length).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.lexicon.bearish.length).toBeGreaterThan(0);
  });

  it("scores are symmetric around zero", () => {
    expect(DEFAULT_SENTIMENT_CONFIG.scores.newsBullish).toBe(
      -DEFAULT_SENTIMENT_CONFIG.scores.newsBearish
    );
    expect(DEFAULT_SENTIMENT_CONFIG.scores.sectorBullish).toBe(
      -DEFAULT_SENTIMENT_CONFIG.scores.sectorBearish
    );
  });

  it("includes new sentiment factor thresholds", () => {
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.upDownRatioHot).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.upDownRatioCold).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.yesterdayLimitUpReturnHot).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.yesterdayLimitUpReturnCold).toBeLessThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.yesterdayLimitUpMinCount).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.mainlineAvgHot).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.thresholds.mainlineTop10CountHot).toBeGreaterThan(0);
  });

  it("includes new sentiment factor scores", () => {
    expect(DEFAULT_SENTIMENT_CONFIG.scores.upDownRatioBullish).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.scores.upDownRatioBearish).toBeLessThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.scores.yesterdayLimitUpReturnBullish).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.scores.yesterdayLimitUpReturnBearish).toBeLessThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.scores.mainlineStrong).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.scores.mainlineWeak).toBeLessThan(0);
  });

  it("includes message filter config", () => {
    expect(DEFAULT_SENTIMENT_CONFIG.messageFilters.maxAgeDays).toBe(7);
    expect(DEFAULT_SENTIMENT_CONFIG.messageFilters.spamKeywords.length).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.messageFilters.minTitleLength).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.messageFilters.watchlistNewsMaxItems).toBeGreaterThan(0);
    expect(DEFAULT_SENTIMENT_CONFIG.messageFilters.dedupSimilarityThreshold).toBeGreaterThan(0);
  });

  it("getSentimentConfig returns current config", () => {
    const custom = { ...DEFAULT_SENTIMENT_CONFIG, thresholds: { ...DEFAULT_SENTIMENT_CONFIG.thresholds, newsMaxItems: 5 } };
    setSentimentConfig(custom);
    expect(getSentimentConfig().thresholds.newsMaxItems).toBe(5);
    setSentimentConfig(DEFAULT_SENTIMENT_CONFIG);
  });
});
