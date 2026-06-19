import { describe, it, expect, beforeEach } from "vitest";
import {
  calculateStockIndicators,
  aggregateSectorIndicators,
  calculateFactorScores,
  predictSectors,
  calibrateWeights,
  getDefaultWeights,
  setSectorDefinitions,
  setModelParams,
  type StockDailyData,
  type SectorIndicator,
} from "./prediction-engine";

describe("prediction-engine", () => {
  beforeEach(() => {
    setSectorDefinitions([]);
    setModelParams(null);
  });

  describe("calculateStockIndicators", () => {
    it("returns null indicators for insufficient data", () => {
      const data: StockDailyData[] = [
        { ticker: "000001.SZ", date: "2024-01-01", open: 10, high: 11, low: 9, close: 10, volume: 1000 },
      ];
      const result = calculateStockIndicators(data);
      expect(result).toHaveLength(1);
      expect(result[0].rsi14).toBeNull();
      expect(result[0].ma20).toBeNull();
    });

    it("computes returns and moving averages for enough days", () => {
      const data: StockDailyData[] = Array.from({ length: 25 }, (_, i) => ({
        ticker: "000001.SZ",
        date: `2024-01-${String(i + 1).padStart(2, "0")}`,
        open: 10 + i,
        high: 11 + i,
        low: 9 + i,
        close: 10 + i,
        volume: 1000 + i * 10,
      }));
      const result = calculateStockIndicators(data);
      const last = result[result.length - 1];
      expect(last.ret1d).toBeCloseTo(1 / 33, 4);
      expect(last.ma5).toBeCloseTo(32, 1);
      expect(last.ma20).toBeCloseTo(24.5, 1);
      expect(last.rsi14).not.toBeNull();
      expect(last.volumeRatio).not.toBeNull();
    });
  });

  describe("aggregateSectorIndicators", () => {
    it("returns null when no data for date", () => {
      const result = aggregateSectorIndicators([], "2024-01-01");
      expect(result).toBeNull();
    });

    it("averages indicators across stocks for a date", () => {
      const indicators = [
        { ticker: "A", date: "2024-01-01", ret1d: 0.01, ret5d: 0.05, rsi14: 55 },
        { ticker: "B", date: "2024-01-01", ret1d: 0.03, ret5d: 0.07, rsi14: 65 },
      ];
      const result = aggregateSectorIndicators(indicators as unknown as Array<{ [key: string]: number | null | string }>, "2024-01-01");
      expect(result).not.toBeNull();
      expect(result!.return1d).toBeCloseTo(0.02, 4);
      expect(result!.rsi14).toBeCloseTo(60, 1);
      expect(result!.numStocks).toBe(2);
    });
  });

  describe("calculateFactorScores", () => {
    it("returns empty array when fewer than 3 sectors", () => {
      const result = calculateFactorScores([], "2024-01-01");
      expect(result).toEqual([]);
    });

    it("produces scores and probabilities for 3+ sectors", () => {
      const sectors = [
        { sector: "A", date: "2024-01-01", return5d: 0.05, return10d: 0.08, return20d: 0.12, rsi14: 60, macdHist: 0.1, maAlignment: 1, volumeRatio: 1.2, bbPosition: 0.6, distFromLow: 0.05, distFromHigh: -0.05, volatility: 0.2, breadth1d: 0.6, breadth5d: 0.7, atrRatio: 0.01, rsi6: 55, numStocks: 2 },
        { sector: "B", date: "2024-01-01", return5d: -0.02, return10d: -0.03, return20d: -0.05, rsi14: 40, macdHist: -0.1, maAlignment: -1, volumeRatio: 0.9, bbPosition: 0.4, distFromLow: -0.02, distFromHigh: 0.02, volatility: 0.25, breadth1d: 0.4, breadth5d: 0.3, atrRatio: 0.012, rsi6: 45, numStocks: 2 },
        { sector: "C", date: "2024-01-01", return5d: 0.01, return10d: 0.02, return20d: 0.03, rsi14: 50, macdHist: 0, maAlignment: 0, volumeRatio: 1, bbPosition: 0.5, distFromLow: 0, distFromHigh: 0, volatility: 0.22, breadth1d: 0.5, breadth5d: 0.5, atrRatio: 0.011, rsi6: 50, numStocks: 2 },
      ];
      const result = calculateFactorScores(sectors as SectorIndicator[], "2024-01-01");
      expect(result).toHaveLength(3);
      for (const r of result) {
        expect(r.upProbability).toBeGreaterThan(0);
        expect(r.upProbability).toBeLessThan(1);
        expect(r.compositeScore).not.toBeNaN();
      }
    });
  });

  describe("predictSectors", () => {
    it("aggregates and scores sectors from stock data", () => {
      const makeStocks = (ticker: string, offset: number): StockDailyData[] =>
        Array.from({ length: 22 }, (_, i) => ({
          ticker,
          date: `2024-01-${String(i + 1).padStart(2, "0")}`,
          open: 10 + i + offset,
          high: 11 + i + offset,
          low: 9 + i + offset,
          close: 10 + i + offset,
          volume: 1000,
        }));
      setSectorDefinitions([
        { name: "银行", stocks: ["000001.SZ"], stockNames: ["平安银行"] },
        { name: "白酒", stocks: ["600519.SH"], stockNames: ["贵州茅台"] },
        { name: "新能源", stocks: ["300750.SZ"], stockNames: ["宁德时代"] },
      ]);
      const result = predictSectors(
        {
          "000001.SZ": makeStocks("000001.SZ", 0),
          "600519.SH": makeStocks("600519.SH", 100),
          "300750.SZ": makeStocks("300750.SZ", 200),
        },
        "2024-01-22"
      );
      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result.map(r => r.sector).sort()).toContain("银行");
    });
  });

  describe("calibrateWeights", () => {
    it("returns current weights when not enough predictions", () => {
      const weights = getDefaultWeights();
      const result = calibrateWeights([], weights);
      expect(result.weights).toEqual(weights);
      expect(result.improvement).toBe(0);
    });

    it("adjusts weights based on prediction history", () => {
      const weights = getDefaultWeights();
      const predictions = Array.from({ length: 12 }, (_, i) => ({
        factorScores: { ...weights, f_rsi: i % 2 === 0 ? 1 : -1 },
        correct: i % 2 === 0,
        actualReturn: i % 2 === 0 ? 0.05 : -0.05,
      }));
      const result = calibrateWeights(predictions, weights);
      expect(Object.values(result.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    });
  });
});
