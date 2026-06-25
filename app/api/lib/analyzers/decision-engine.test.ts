import { describe, it, expect } from "vitest";
import { makeDecision } from "./decision-engine";

function baseTech(score: number) {
  return {
    score,
    trend: "up" as const,
    levels: {
      support: 90,
      resistance: 110,
      addPrice: 92,
      reducePrice: 108,
      exitPrice: 85,
      stopLoss: 88.2,
    },
    evidence: ["技术信号"],
    breakdown: {
      total: score,
      dimensions: [
        { name: "趋势", weight: 0.3, score, evidence: "mock" },
        { name: "动量", weight: 0.25, score, evidence: "mock" },
        { name: "超买超卖", weight: 0.2, score, evidence: "mock" },
        { name: "量价", weight: 0.15, score, evidence: "mock" },
        { name: "技术预警", weight: 0.1, score, evidence: "mock" },
      ],
    },
    dataIntegrity: { unavailable: [], reasons: [] },
  };
}

function baseSentiment(score: number) {
  return { score, evidence: ["情绪信号"] };
}

function baseFundamental(score: number) {
  return { score, growthScore: score, qualityScore: score, valueScore: score, evidence: ["基本面信号"] };
}

function baseInput({
  tech = 55,
  sent = 55,
  fund = 55,
  userPct = 40,
  close = 100,
  riskTolerance,
  riskContext,
  marketStress,
}: {
  tech?: number;
  sent?: number;
  fund?: number;
  userPct?: number;
  close?: number;
  riskTolerance?: Parameters<typeof makeDecision>[0]["riskTolerance"];
  riskContext?: Parameters<typeof makeDecision>[0]["riskContext"];
  marketStress?: Parameters<typeof makeDecision>[0]["marketStress"];
} = {}) {
  return {
    technical: baseTech(tech),
    sentiment: baseSentiment(sent),
    fundamental: baseFundamental(fund),
    close,
    userPositionPct: userPct,
    riskTolerance,
    riskContext,
    marketStress,
  };
}

describe("makeDecision", () => {
  it("generates strong buy when all dimensions bullish", () => {
    const result = makeDecision(baseInput({ tech: 85, sent: 80, fund: 85, userPct: 20 }));
    expect(result.action).toBe("strong_buy");
    expect(result.targetPositionPct).toBeGreaterThan(20);
    expect(result.compositeScore).toBeGreaterThan(75);
    expect(result.levels.addPrice).toBeLessThan(result.levels.reducePrice);
    expect(result.factors.length).toBeGreaterThanOrEqual(3);
    expect(result.dataAt).toBeDefined();
  });

  it("generates sell when all dimensions bearish", () => {
    const result = makeDecision(baseInput({ tech: 20, sent: 25, fund: 30, userPct: 60 }));
    expect(result.action).toBe("sell");
    expect(result.targetPositionPct).toBe(0);
    expect(result.riskLevel).toBe("high");
  });

  it("respects risk tolerance", () => {
    const high = makeDecision(baseInput({ tech: 70, sent: 70, fund: 70, userPct: 10, riskTolerance: "high" }));
    const low = makeDecision(baseInput({ tech: 70, sent: 70, fund: 70, userPct: 10, riskTolerance: "low" }));
    expect(high.targetPositionPct).toBeGreaterThan(low.targetPositionPct);
  });

  it("keeps final target aligned with risk tolerance when risk check does not override", () => {
    const result = makeDecision(baseInput({ tech: 70, sent: 70, fund: 70, userPct: 10, riskTolerance: "high" }));
    expect(result.finalTargetPositionPct).toBe(result.targetPositionPct);
  });

  it("includes trigger for each action", () => {
    const result = makeDecision(baseInput());
    expect(result.trigger.length).toBeGreaterThan(0);
  });

  it("exposes explainable factors", () => {
    const result = makeDecision(baseInput({ tech: 85, sent: 35, fund: 60 }));
    const techFactor = result.factors.find((f) => f.dimension === "technical");
    expect(techFactor).toBeDefined();
    expect(techFactor!.contribution).toBeGreaterThan(0);
    expect(result.conflictWarning).toBeDefined();
  });

  it("soft risk check suggests conservative action without overriding original", () => {
    const result = makeDecision(
      baseInput({
        tech: 80,
        sent: 80,
        fund: 80,
        userPct: 60,
        riskContext: {
          riskScore: 85,
          warnings: [{ level: "critical", type: "RSI超买", msg: "RSI=82 严重超买" }],
          totalPositionPct: 70,
        },
      })
    );
    // 原始 AI 动作保留
    expect(result.action).toBe("strong_buy");
    // 风控给出保守建议
    expect(result.riskCheck.suggestedAction).toBe("sell");
    expect(result.riskCheck.messages.length).toBeGreaterThan(0);
    // 最终有效建议应取更保守的一方
    expect(result.finalAction).toBe("sell");
    expect(result.finalTargetPositionPct).toBe(0);
    expect(result.finalActionLabel).toBe("清仓");
  });

  it("market stress adjusts final recommendation to conservative", () => {
    const result = makeDecision(
      baseInput({
        tech: 85,
        sent: 85,
        fund: 85,
        userPct: 20,
        marketStress: { level: "extreme", reasons: ["跌停家数超过 100 家"], individualLimitMove: false },
      })
    );
    expect(result.action).toBe("strong_buy");
    expect(result.riskCheck.suggestedAction).toBe("reduce");
    expect(result.finalAction).toBe("reduce");
  });

  it("does not suggest reduce for empty position under critical risk", () => {
    const result = makeDecision(
      baseInput({
        tech: 55,
        sent: 55,
        fund: 55,
        userPct: 0,
        riskContext: {
          riskScore: 60,
          warnings: [{ level: "critical", type: "业绩暴雷", msg: "业绩大幅下滑" }],
          totalPositionPct: 0,
        },
      })
    );
    expect(result.riskCheck.suggestedAction).toBe("hold");
    expect(result.riskCheck.suggestedTargetPct).toBe(0);
    expect(result.finalAction).toBe("hold");
  });

  it("keeps original recommendation when risk is low", () => {
    const result = makeDecision(baseInput({ tech: 80, sent: 80, fund: 80, userPct: 20 }));
    expect(result.action).toBe("strong_buy");
    expect(result.finalAction).toBe(result.action);
    expect(result.finalTargetPositionPct).toBe(result.targetPositionPct);
    expect(result.finalActionLabel).toBe(result.actionLabel);
  });

  it("detects signal conflicts", () => {
    const result = makeDecision(baseInput({ tech: 85, sent: 35, fund: 80 }));
    expect(result.conflictWarning).toContain("信号分歧");
  });

  it("passes frontend technical context to DecisionOutput", () => {
    const result = makeDecision(
      baseInput({
        riskContext: {
          riskScore: 30,
          warnings: [],
          totalPositionPct: 50,
          dim: { bias: 10, rsi: 20, up: 15, vol: 5, bb: 10, macd: 8, macdHist: 5, kdj: 7, obv: 6, adx: 4 },
          signals: ["RSI超买", "MACD红柱放大"],
          riskFactors: ["5日涨幅趋势偏强"],
          predScore: 72,
          entryZone: "回调至 95.0-96.0 可考虑加仓",
        },
      })
    );
    expect(result.dim).toBeDefined();
    expect(result.signals).toEqual(["RSI超买", "MACD红柱放大"]);
    expect(result.riskFactors).toEqual(["5日涨幅趋势偏强"]);
    expect(result.predScore).toBe(72);
    expect(result.entryZone).toBe("回调至 95.0-96.0 可考虑加仓");
  });
});
