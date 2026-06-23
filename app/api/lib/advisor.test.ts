import { describe, it, expect } from "vitest";
import { aiAdviceSchema, validateAdviceConsistency, type AIAdvice } from "./advisor";

function validAdvice() {
  return {
    summary: "技术面偏多，建议持仓观望",
    actions: [
      {
        type: "hold" as const,
        label: "维持当前仓位观望",
        reasoning: "RSI 中性，MACD 红柱，趋势震荡",
        timeFrame: "short" as const,
      },
    ],
    confidence: 65,
    riskLevel: "medium" as const,
    dataEvidence: ["技术面评分 55/100", "RSI 处于中性区间"],
  };
}

describe("aiAdviceSchema validation", () => {
  it("accepts valid LLM output", () => {
    const result = aiAdviceSchema.safeParse(validAdvice());
    expect(result.success).toBe(true);
  });

  it("rejects confidence out of range", () => {
    const data = { ...validAdvice(), confidence: 150 };
    const result = aiAdviceSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects invalid riskLevel", () => {
    const data = { ...validAdvice(), riskLevel: "critical" };
    const result = aiAdviceSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects empty dataEvidence", () => {
    const data = { ...validAdvice(), dataEvidence: [] };
    const result = aiAdviceSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects invalid action type", () => {
    const data = {
      ...validAdvice(),
      actions: [{ type: "strong_buy", label: "强烈加仓", reasoning: "test" }],
    };
    const result = aiAdviceSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects empty actions", () => {
    const data = { ...validAdvice(), actions: [] };
    const result = aiAdviceSchema.safeParse(data);
    expect(result.success).toBe(false);
  });
});

function makeAdvice(partial: Partial<AIAdvice>): AIAdvice {
  return {
    summary: "测试建议",
    actions: [
      {
        type: "buy",
        label: "测试买入",
        reasoning: "测试",
        timeFrame: "short",
      },
    ],
    confidence: 70,
    riskLevel: "medium",
    dataEvidence: ["测试"],
    ...partial,
  } as AIAdvice;
}

describe("validateAdviceConsistency", () => {
  it("downgrades buy advice with all-bearish evidence", () => {
    const advice = makeAdvice({
      actions: [{ type: "buy", label: "加仓", reasoning: "看好", timeFrame: "short" }],
      dataEvidence: ["MACD 死叉", "价格破位下跌", "缩量回调"],
    });
    const result = validateAdviceConsistency(advice, { ticker: "000001.SZ" }, "stock");
    expect(result.actions[0].type).toBe("wait");
    expect(result.confidence).toBeLessThanOrEqual(30);
    expect(result.dataEvidence.some((e) => e.includes("一致性校验"))).toBe(true);
  });

  it("downgrades sell advice with all-bullish evidence", () => {
    const advice = makeAdvice({
      actions: [{ type: "sell", label: "清仓", reasoning: "看空", timeFrame: "short" }],
      dataEvidence: ["放量突破", "金叉", "强势上涨"],
    });
    const result = validateAdviceConsistency(advice, { ticker: "000001.SZ" }, "stock");
    expect(result.actions[0].type).toBe("wait");
    expect(result.dataEvidence.some((e) => e.includes("一致性校验"))).toBe(true);
  });

  it("keeps consistent buy advice with bullish evidence", () => {
    const advice = makeAdvice({
      actions: [{ type: "buy", label: "加仓", reasoning: "看好", timeFrame: "short" }],
      dataEvidence: ["放量突破", "金叉", "强势上涨"],
    });
    const result = validateAdviceConsistency(advice, { ticker: "000001.SZ" }, "stock");
    expect(result.actions[0].type).toBe("buy");
  });

  it("keeps advice when evidence is mixed", () => {
    const advice = makeAdvice({
      actions: [{ type: "buy", label: "加仓", reasoning: "看好", timeFrame: "short" }],
      dataEvidence: ["放量突破", "MACD 死叉"],
    });
    const result = validateAdviceConsistency(advice, { ticker: "000001.SZ" }, "stock");
    expect(result.actions[0].type).toBe("buy");
  });
});
