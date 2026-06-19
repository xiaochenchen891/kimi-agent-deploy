import { describe, it, expect } from "vitest";
import { normalizeTicker } from "./ticker";

describe("normalizeTicker", () => {
  it("adds .SH for Shanghai main boards", () => {
    expect(normalizeTicker("600519")).toBe("600519.SH");
    expect(normalizeTicker("601318")).toBe("601318.SH");
    expect(normalizeTicker("688981")).toBe("688981.SH");
  });

  it("adds .SZ for Shenzhen boards", () => {
    expect(normalizeTicker("000001")).toBe("000001.SZ");
    expect(normalizeTicker("002460")).toBe("002460.SZ");
    expect(normalizeTicker("300750")).toBe("300750.SZ");
  });

  it("adds .BJ for Beijing boards", () => {
    expect(normalizeTicker("430001")).toBe("430001.BJ");
    expect(normalizeTicker("831001")).toBe("831001.BJ");
    expect(normalizeTicker("835001")).toBe("835001.BJ");
  });

  it("returns already-suffixed tickers unchanged", () => {
    expect(normalizeTicker("002460.SZ")).toBe("002460.SZ");
    expect(normalizeTicker("600519.SH")).toBe("600519.SH");
    expect(normalizeTicker("430001.BJ")).toBe("430001.BJ");
  });

  it("trims whitespace and uppercases", () => {
    expect(normalizeTicker("  002460  ")).toBe("002460.SZ");
    expect(normalizeTicker("600519.sh")).toBe("600519.SH");
  });

  it("falls back to Shenzhen for unknown 6-digit codes", () => {
    expect(normalizeTicker("123456")).toBe("123456.SZ");
  });
});
