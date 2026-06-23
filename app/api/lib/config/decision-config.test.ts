import { describe, it, expect } from "vitest";
import { getAdaptiveDecisionWeights, DEFAULT_DECISION_WEIGHTS } from "@/lib/config/decision-config";

describe("decision-config", () => {
  it("returns default weights under normal conditions", () => {
    const weights = getAdaptiveDecisionWeights({ level: "normal" }, { sentiment: true, fundamental: true });
    expect(weights.technical).toBeCloseTo(DEFAULT_DECISION_WEIGHTS.technical, 4);
    expect(weights.sentiment).toBeCloseTo(DEFAULT_DECISION_WEIGHTS.sentiment, 4);
    expect(weights.fundamental).toBeCloseTo(DEFAULT_DECISION_WEIGHTS.fundamental, 4);
    expect(weights.technical + weights.sentiment + weights.fundamental).toBe(1);
  });

  it("raises technical weight in extreme market stress", () => {
    const weights = getAdaptiveDecisionWeights({ level: "extreme" }, { sentiment: true, fundamental: true });
    expect(weights.technical).toBeGreaterThan(DEFAULT_DECISION_WEIGHTS.technical);
    expect(weights.fundamental).toBeLessThan(DEFAULT_DECISION_WEIGHTS.fundamental);
    expect(weights.technical + weights.sentiment + weights.fundamental).toBe(1);
  });

  it("redistributes missing sentiment weight to technical and fundamental", () => {
    const weights = getAdaptiveDecisionWeights({ level: "normal" }, { sentiment: false, fundamental: true });
    expect(weights.sentiment).toBe(0);
    expect(weights.technical).toBeGreaterThan(DEFAULT_DECISION_WEIGHTS.technical);
    expect(weights.fundamental).toBeGreaterThan(DEFAULT_DECISION_WEIGHTS.fundamental);
    expect(weights.technical + weights.sentiment + weights.fundamental).toBe(1);
  });

  it("redistributes missing fundamental weight to technical and sentiment", () => {
    const weights = getAdaptiveDecisionWeights({ level: "normal" }, { sentiment: true, fundamental: false });
    expect(weights.fundamental).toBe(0);
    expect(weights.technical).toBeGreaterThan(DEFAULT_DECISION_WEIGHTS.technical);
    expect(weights.sentiment).toBeGreaterThan(DEFAULT_DECISION_WEIGHTS.sentiment);
    expect(weights.technical + weights.sentiment + weights.fundamental).toBe(1);
  });

  it("gives all missing weight to technical when both sentiment and fundamental are missing", () => {
    const weights = getAdaptiveDecisionWeights({ level: "normal" }, { sentiment: false, fundamental: false });
    expect(weights.sentiment).toBe(0);
    expect(weights.fundamental).toBe(0);
    expect(weights.technical).toBe(1);
    expect(weights.technical + weights.sentiment + weights.fundamental).toBe(1);
  });
});
