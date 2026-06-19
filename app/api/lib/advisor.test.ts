import { describe, it, expect } from "vitest";
import { aiAdviceSchema } from "./advisor";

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
