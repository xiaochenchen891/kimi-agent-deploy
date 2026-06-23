import { describe, it, expect } from "vitest";
import { analyzeSentiment } from "./sentiment";
import { setSentimentConfig, DEFAULT_SENTIMENT_CONFIG } from "../config/sentiment-config";

describe("analyzeSentiment", () => {
  it("is bullish when sector up and news positive", () => {
    const result = analyzeSentiment({
      ticker: "000001.SZ",
      name: "平安银行",
      sector: "银行",
      marketContext: {
        stockSectorContext: { name: "银行", pctChg: 2.5, rankByPct: 3, position: "middle" },
        focusSectors: [{ name: "AI", pctChg: 3.2, rank: 1 }],
        limitUpStats: { total: 65, first: 40, second: 15, third: 6, fourth: 2, fifth: 1, ultra: 1 },
        usStockConcepts: [{ name: "NVIDIA", changePct: 4.2, label: "AI芯片" }],
      },
      announcements: [{ title: "公司中标重大订单，业绩预增" }],
      majorNews: [{ title: "行业景气度回升" }],
      hotNews: [{ title: "机构密集调研" }],
    });
    expect(result.score).toBeGreaterThan(60);
    expect(result.evidence.length).toBeGreaterThan(0);
  });

  it("is bearish when sector down and news negative", () => {
    const result = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {
        stockSectorContext: { name: "银行", pctChg: -2.5 },
        limitUpStats: { total: 12, first: 8, second: 3, third: 1, fourth: 0, fifth: 0, ultra: 0 },
      },
      announcements: [{ title: "监管处罚，盈利下滑" }],
      majorNews: [{ title: "行业需求萎缩" }],
    });
    expect(result.score).toBeLessThan(45);
  });

  it("throws when no context", () => {
    expect(() => analyzeSentiment({ ticker: "000001.SZ" })).toThrow("缺少市场情绪数据");
  });

  it("respects custom sentiment config", () => {
    const baseline = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {
        stockSectorContext: { name: "银行", pctChg: 2.5 },
      },
    });

    setSentimentConfig({
      ...DEFAULT_SENTIMENT_CONFIG,
      thresholds: { ...DEFAULT_SENTIMENT_CONFIG.thresholds, sectorPctChg: 5 },
      scores: { ...DEFAULT_SENTIMENT_CONFIG.scores, sectorBullish: 20 },
    });

    const withConfig = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {
        stockSectorContext: { name: "银行", pctChg: 2.5 },
      },
    });

    setSentimentConfig(DEFAULT_SENTIMENT_CONFIG);

    expect(withConfig.score).toBeLessThan(baseline.score);
  });

  it("boosts score when up/down ratio is high", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const bullish = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: { upDownRatio: 3.0 },
    });
    expect(bullish.score).toBeGreaterThan(baseline.score);
    expect(bullish.evidence.some((e) => e.includes("上涨/下跌家数比"))).toBe(true);
  });

  it("drops score when up/down ratio is low", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const bearish = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: { upDownRatio: 0.3 },
    });
    expect(bearish.score).toBeLessThan(baseline.score);
  });

  it("boosts score when yesterday limit-up stocks perform well", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const bullish = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: { yesterdayLimitUpReturn: 4.5, yesterdayLimitUpCount: 10 },
    });
    expect(bullish.score).toBeGreaterThan(baseline.score);
    expect(bullish.evidence.some((e) => e.includes("昨日涨停股"))).toBe(true);
  });

  it("ignores yesterday limit-up return when sample is too small", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const smallSample = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: { yesterdayLimitUpReturn: 10, yesterdayLimitUpCount: 2 },
    });
    expect(smallSample.score).toBe(baseline.score);
  });

  it("boosts score when mainline sectors are strong", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const strongMainline = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {
        mainlineSectorStats: { avgPctChg: 3.5, top10Count: 5, consecutiveDays: 1 },
      },
    });
    expect(strongMainline.score).toBeGreaterThan(baseline.score);
    expect(strongMainline.evidence.some((e) => e.includes("主线板块"))).toBe(true);
  });

  it("drops score when mainline sectors are weak", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const weakMainline = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {
        mainlineSectorStats: { avgPctChg: -0.5, top10Count: 0, consecutiveDays: 0 },
      },
    });
    expect(weakMainline.score).toBeLessThan(baseline.score);
  });

  it("boosts score when forum posts are bullish", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const bullishForum = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {},
      forumPosts: [
        { title: "涨停突破，大利好" },
        { title: "订单超预期，业绩爆发" },
      ],
    });
    expect(bullishForum.score).toBeGreaterThan(baseline.score);
    expect(bullishForum.evidence.some((e) => e.includes("论坛舆情"))).toBe(true);
  });

  it("drops score when forum posts are bearish", () => {
    const baseline = analyzeSentiment({ ticker: "000001.SZ", marketContext: {} });
    const bearishForum = analyzeSentiment({
      ticker: "000001.SZ",
      marketContext: {},
      forumPosts: [
        { title: "跌停跌破支撑，爆雷" },
        { title: "减持套现，利空" },
      ],
    });
    expect(bearishForum.score).toBeLessThan(baseline.score);
  });
});
