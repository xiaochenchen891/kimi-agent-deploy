/**
 * 决策逻辑一致性自查测试
 *
 * 这些不变量用于捕获界面文案、关键价位与操作建议之间的潜在矛盾。
 * 未来修改 trigger 模板、动作映射或价位计算时，若违反以下规则会立即失败。
 */

import { describe, it, expect } from "vitest";
import { makeDecision } from "./decision-engine";
import type { ActionType } from "@/types/decision";

const ACTION_CONSERVATIVENESS: Record<ActionType, number> = {
  strong_buy: 0,
  buy: 1,
  hold: 2,
  reduce: 3,
  sell: 4,
};

function baseTech(score: number, overrides: Record<string, number> = {}) {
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
      ...overrides,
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
  riskContext,
  marketStress,
}: {
  tech?: number;
  sent?: number;
  fund?: number;
  userPct?: number;
  close?: number;
  riskContext?: Parameters<typeof makeDecision>[0]["riskContext"];
  marketStress?: Parameters<typeof makeDecision>[0]["marketStress"];
} = {}) {
  return {
    technical: baseTech(tech),
    sentiment: baseSentiment(sent),
    fundamental: baseFundamental(fund),
    close,
    userPositionPct: userPct,
    riskContext,
    marketStress,
  };
}

describe("decision consistency invariants", () => {
  it("price levels form a valid top-to-bottom gradient", () => {
    const result = makeDecision(baseInput());
    const { levels } = result;
    // 压力 >= 支撑，减仓点高于加仓点
    expect(levels.support).toBeLessThanOrEqual(levels.resistance);
    expect(levels.addPrice).toBeLessThanOrEqual(levels.reducePrice);
    // 下行梯度：清仓点 <= 止损线 <= 支撑位
    expect(levels.stopLoss).toBeLessThanOrEqual(levels.support);
    expect(levels.exitPrice).toBeLessThanOrEqual(levels.stopLoss);
  });

  it("buy/strong_buy trigger references addPrice and resistance", () => {
    const result = makeDecision(baseInput({ tech: 85, sent: 85, fund: 85, userPct: 20 }));
    expect(["buy", "strong_buy"]).toContain(result.finalAction);
    expect(result.trigger).toContain(result.levels.addPrice.toFixed(2));
    expect(result.trigger).toContain(result.levels.resistance.toFixed(2));
  });

  it("reduce trigger references stopLoss and reducePrice, not addPrice", () => {
    const result = makeDecision(baseInput({ tech: 50, sent: 50, fund: 50, userPct: 100 }));
    expect(result.finalAction).toBe("reduce");
    expect(result.trigger).toContain(result.levels.reducePrice.toFixed(2));
    expect(result.trigger).toContain(result.levels.stopLoss.toFixed(2));
    // 核心自查：不得以“加仓点”作为跌破减仓的阈值
    expect(result.trigger).not.toContain(result.levels.addPrice.toFixed(2));
  });

  it("sell trigger references exitPrice", () => {
    const result = makeDecision(baseInput({ tech: 20, sent: 20, fund: 20, userPct: 60 }));
    expect(result.finalAction).toBe("sell");
    expect(result.trigger).toContain(result.levels.exitPrice.toFixed(2));
  });

  it("final recommendation is at least as conservative as risk check", () => {
    const result = makeDecision(
      baseInput({
        tech: 85,
        sent: 85,
        fund: 85,
        userPct: 60,
        riskContext: {
          riskScore: 85,
          warnings: [{ level: "critical", type: "RSI超买", msg: "RSI=82 严重超买" }],
          totalPositionPct: 70,
        },
      })
    );
    expect(ACTION_CONSERVATIVENESS[result.finalAction]).toBeGreaterThanOrEqual(
      ACTION_CONSERVATIVENESS[result.riskCheck.suggestedAction]
    );
  });

  it("final target is not more aggressive than original when final action is more conservative", () => {
    const result = makeDecision(
      baseInput({
        tech: 85,
        sent: 85,
        fund: 85,
        userPct: 60,
        riskContext: {
          riskScore: 85,
          warnings: [{ level: "critical", type: "看跌吞噬", msg: "看跌吞噬形态" }],
          totalPositionPct: 70,
        },
      })
    );
    if (result.finalAction !== result.action) {
      expect(result.finalTargetPositionPct).toBeLessThanOrEqual(result.targetPositionPct);
    }
  });

  it("final recommendation is at least as conservative as market-stress-adjusted risk check", () => {
    const result = makeDecision(
      baseInput({
        tech: 85,
        sent: 85,
        fund: 85,
        userPct: 20,
        marketStress: { level: "extreme", reasons: ["跌停家数超过 100 家"], individualLimitMove: false },
      })
    );
    expect(ACTION_CONSERVATIVENESS[result.finalAction]).toBeGreaterThanOrEqual(
      ACTION_CONSERVATIVENESS[result.riskCheck.suggestedAction]
    );
  });
});
