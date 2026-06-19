import { z } from "zod";
import { createRouter, publicQuery, authedQuery, adminQuery } from "../middleware";
import { getDb } from "../queries/connection";
import { signalPredictions, calibrationHistory } from "@db/schema";
import { eq, desc, gte } from "drizzle-orm";
import { getDefaultWeights } from "../lib/prediction-engine";

export const autoCalibrateRouter = createRouter({
  // Get current calibration status
  getStatus: authedQuery.query(async () => {
    const db = getDb();

    // Get latest predictions (unverified)
    const latestPredictions = await db
      .select()
      .from(signalPredictions)
      .orderBy(desc(signalPredictions.predictDate))
      .limit(20);

    // Get verified predictions for accuracy calculation
    const verifiedPredictions = await db
      .select()
      .from(signalPredictions)
      .where(gte(signalPredictions.isCorrect, false))
      .orderBy(desc(signalPredictions.verifiedAt));

    // Calculate accuracy by ticker
    const accuracyByTicker: Record<string, { total: number; correct: number }> = {};
    for (const p of verifiedPredictions) {
      if (!accuracyByTicker[p.ticker]) accuracyByTicker[p.ticker] = { total: 0, correct: 0 };
      accuracyByTicker[p.ticker].total++;
      if (p.isCorrect) accuracyByTicker[p.ticker].correct++;
    }

    const totalVerified = verifiedPredictions.length;
    const totalCorrect = verifiedPredictions.filter(p => p.isCorrect).length;
    const overallAccuracy = totalVerified > 0 ? (totalCorrect / totalVerified) * 100 : null;

    // Get latest calibration
    const latestCalibration = await db
      .select()
      .from(calibrationHistory)
      .orderBy(desc(calibrationHistory.createdAt))
      .limit(1);

    return {
      latestPredictions: latestPredictions.slice(0, 8),
      overallAccuracy: overallAccuracy === null ? null : Math.round(overallAccuracy * 10) / 10,
      totalVerified,
      totalCorrect,
      byTicker: Object.entries(accuracyByTicker).map(([ticker, stats]) => ({
        ticker,
        total: stats.total,
        correct: stats.correct,
        accuracy: stats.total > 0 ? Math.round((stats.correct / stats.total) * 1000) / 10 : 0,
      })),
      lastCalibration: latestCalibration[0] || null,
      needsCalibration: overallAccuracy === null ? false : overallAccuracy < 65,
    };
  }),

  // Verify a batch of predictions (manual trigger)
  verifyPredictions: adminQuery
    .input(z.object({
      verifications: z.array(z.object({
        id: z.number(),
        actualDirection: z.string(), // "涨" or "跌"
        actualRet5d: z.number(),
      })),
    }))
    .mutation(async ({ input }) => {
      const db = getDb();
      let correctCount = 0;

      for (const v of input.verifications) {
        const pred = await db
          .select()
          .from(signalPredictions)
          .where(eq(signalPredictions.id, v.id))
          .limit(1);

        if (pred.length === 0) continue;

        const isCorrect =
          (v.actualDirection === "涨" && pred[0].prediction === "看涨") ||
          (v.actualDirection === "跌" && pred[0].prediction === "看跌");

        if (isCorrect) correctCount++;

        await db
          .update(signalPredictions)
          .set({
            actualDirection: v.actualDirection,
            actualRet5d: String(v.actualRet5d),
            isCorrect,
            verifiedAt: new Date(),
          })
          .where(eq(signalPredictions.id, v.id));
      }

      return {
        verified: input.verifications.length,
        correct: correctCount,
        accuracy: input.verifications.length > 0
          ? Math.round((correctCount / input.verifications.length) * 1000) / 10
          : 0,
      };
    }),

  // Trigger weight recalibration
  recalibrate: adminQuery
    .input(z.object({
      ticker: z.string().optional(), // If not provided, recalibrate all
      reason: z.string().default("Manual recalibration"),
    }))
    .mutation(async ({ input }) => {
      const db = getDb();

      // Get all verified predictions
      const allVerified = await db
        .select()
        .from(signalPredictions)
        .where(gte(signalPredictions.isCorrect, false))
        .orderBy(desc(signalPredictions.verifiedAt));

      if (allVerified.length < 10) {
        return {
          success: false,
          message: "验证样本不足（至少需10个），当前" + allVerified.length + "个",
          recommendation: "继续记录预测，等积累更多样本后再校准",
        };
      }

      // Calculate current accuracy from real verified data
      const total = allVerified.length;
      const correct = allVerified.filter(p => p.isCorrect).length;
      const currentAccuracy = (correct / total) * 100;

      // For now we log the calibration event with equal/default weights.
      // In a future iteration this can run a grid search on weights.
      const weightsSnapshot = getDefaultWeights();

      await db.insert(calibrationHistory).values({
        ticker: input.ticker || "ALL",
        calibrateDate: new Date(),
        action: "权重评估",
        prevAccuracy: "0",
        newAccuracy: String(Math.round(currentAccuracy * 10) / 10),
        totalSamples: total,
        reason: input.reason + " | 基于" + total + "个验证样本重新评估",
        weightsSnapshot: JSON.stringify(weightsSnapshot),
      });

      return {
        success: true,
        previousAccuracy: null,
        newAccuracy: Math.round(currentAccuracy * 10) / 10,
        totalSamples: total,
        message: currentAccuracy >= 65
          ? "校准完成，模型表现良好，继续使用当前权重"
          : "校准完成，准确率偏低，建议关注因子表现",
      };
    }),

  // Get calibration log
  getCalibrationLog: authedQuery.query(async () => {
    const db = getDb();
    const logs = await db
      .select()
      .from(calibrationHistory)
      .orderBy(desc(calibrationHistory.createdAt))
      .limit(20);
    return logs;
  }),
});
