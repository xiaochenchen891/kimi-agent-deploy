import { z } from "zod";
import { createRouter, publicQuery, adminQuery } from "../middleware";
import { getDb } from "../queries/connection";
import { signalPredictions, backtestResults, calibrationHistory } from "@db/schema";
import { eq, desc } from "drizzle-orm";

export const predictionRouter = createRouter({
  // Get latest signal predictions for holdings
  getLatestSignals: publicQuery.query(async () => {
    const db = getDb();
    const predictions = await db
      .select()
      .from(signalPredictions)
      .orderBy(desc(signalPredictions.predictDate))
      .limit(20);
    return predictions;
  }),

  // Get signals for a specific ticker
  getSignalsByTicker: publicQuery
    .input(z.object({ ticker: z.string() }))
    .query(async ({ input }) => {
      const db = getDb();
      const predictions = await db
        .select()
        .from(signalPredictions)
        .where(eq(signalPredictions.ticker, input.ticker))
        .orderBy(desc(signalPredictions.predictDate));
      return predictions;
    }),

  // Get backtest results
  getBacktestResults: publicQuery
    .input(z.object({ ticker: z.string().optional() }))
    .query(async ({ input }) => {
      const db = getDb();
      if (input.ticker) {
        return await db
          .select()
          .from(backtestResults)
          .where(eq(backtestResults.ticker, input.ticker))
          .orderBy(desc(backtestResults.generatedAt));
      }
      return await db.select().from(backtestResults).orderBy(desc(backtestResults.generatedAt));
    }),

  // Get calibration history
  getCalibrationHistory: publicQuery
    .input(z.object({ ticker: z.string().optional() }))
    .query(async ({ input }) => {
      const db = getDb();
      if (input.ticker) {
        return await db
          .select()
          .from(calibrationHistory)
          .where(eq(calibrationHistory.ticker, input.ticker))
          .orderBy(desc(calibrationHistory.createdAt));
      }
      return await db.select().from(calibrationHistory).orderBy(desc(calibrationHistory.createdAt));
    }),

  // Record daily prediction (for cron job or manual entry)
  recordPrediction: adminQuery
    .input(z.object({
      ticker: z.string(),
      name: z.string(),
      predictDate: z.string(),
      closePrice: z.number(),
      score: z.number(),
      prediction: z.string(),
      confidence: z.number(),
      bias5: z.number(),
      bias20: z.number(),
      rsi: z.number(),
      macdHist: z.number(),
      volRatio: z.number(),
      bbPos: z.number(),
      ret5dMean: z.number(),
      signals: z.string(),
    }))
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.insert(signalPredictions).values({
        ticker: input.ticker,
        name: input.name,
        predictDate: new Date(input.predictDate),
        closePrice: String(input.closePrice),
        score: String(input.score),
        prediction: input.prediction,
        confidence: String(input.confidence),
        bias5: String(input.bias5),
        bias20: String(input.bias20),
        rsi: String(input.rsi),
        macdHist: String(input.macdHist),
        volRatio: String(input.volRatio),
        bbPos: String(input.bbPos),
        ret5dMean: String(input.ret5dMean),
        signals: input.signals,
        actualDirection: "待验证",
      });
      return { success: true };
    }),

  // Verify a prediction (after 5 trading days)
  verifyPrediction: adminQuery
    .input(z.object({
      id: z.number(),
      actualDirection: z.string(),
      actualRet5d: z.number(),
    }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const pred = await db
        .select()
        .from(signalPredictions)
        .where(eq(signalPredictions.id, input.id))
        .limit(1);
      
      if (pred.length === 0) return { success: false, error: "Prediction not found" };
      
      const isCorrect = 
        (input.actualDirection === "涨" && pred[0].prediction === "看涨") ||
        (input.actualDirection === "跌" && pred[0].prediction === "看跌");

      await db
        .update(signalPredictions)
        .set({
          actualDirection: input.actualDirection,
          actualRet5d: String(input.actualRet5d),
          isCorrect,
          verifiedAt: new Date(),
        })
        .where(eq(signalPredictions.id, input.id));

      return { success: true, isCorrect };
    }),

  // Get prediction accuracy summary
  getAccuracySummary: publicQuery.query(async () => {
    const db = getDb();
    const allPredictions = await db.select().from(signalPredictions);

    const verified = allPredictions.filter(p => p.isCorrect !== null);
    const total = verified.length;
    const correct = verified.filter(p => p.isCorrect).length;
    const accuracy = total > 0 ? (correct / total) * 100 : 0;
    const pending = allPredictions.filter(p => p.isCorrect === null).length;

    // By ticker
    const byTicker: Record<string, { total: number; correct: number; pending: number }> = {};
    for (const p of allPredictions) {
      if (!byTicker[p.ticker]) byTicker[p.ticker] = { total: 0, correct: 0, pending: 0 };
      if (p.isCorrect !== null) {
        byTicker[p.ticker].total++;
        if (p.isCorrect) byTicker[p.ticker].correct++;
      } else {
        byTicker[p.ticker].pending++;
      }
    }

    return {
      overall: { total, correct, accuracy: Math.round(accuracy * 10) / 10, pending },
      byTicker: Object.entries(byTicker).map(([ticker, stats]) => ({
        ticker,
        total: stats.total,
        correct: stats.correct,
        pending: stats.pending,
        accuracy: stats.total > 0 ? Math.round((stats.correct / stats.total) * 1000) / 10 : 0,
      })),
    };
  }),
});
