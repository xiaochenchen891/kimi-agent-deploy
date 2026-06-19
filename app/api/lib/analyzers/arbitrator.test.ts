import { describe, it, expect } from "vitest";
import { arbitrateSignals } from "./arbitrator";

describe("arbitrateSignals", () => {
  it("returns high consistency when all dimensions agree", () => {
    const result = arbitrateSignals({
      technical: 90,
      sentiment: 88,
      fundamental: 92,
      risk: 10,
      hasTechnical: true,
      hasSentiment: true,
      hasFundamental: true,
    });
    expect(result.consistencyScore).toBeGreaterThan(70);
    expect(result.conservativeAction).toBe("strong_buy");
  });

  it("returns low consistency when dimensions conflict", () => {
    const result = arbitrateSignals({
      technical: 85,
      sentiment: 35,
      fundamental: 80,
      hasTechnical: true,
      hasSentiment: true,
      hasFundamental: true,
    });
    expect(result.consistencyScore).toBeLessThan(50);
    expect(result.reasons.some((r) => r.includes("分歧"))).toBe(true);
    expect(result.conservativeAction).toBe("hold");
  });

  it("penalizes missing dimensions", () => {
    const result = arbitrateSignals({
      technical: 70,
      sentiment: 70,
      fundamental: 70,
      hasTechnical: true,
      hasSentiment: true,
      hasFundamental: false,
    });
    expect(result.reliabilityWeights.fundamental).toBe(0);
    expect(result.reasons.some((r) => r.includes("缺失"))).toBe(true);
  });
});
