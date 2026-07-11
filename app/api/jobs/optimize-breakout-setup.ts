/**
 * 定时任务：每日收盘后自动优化突破预埋策略参数
 * 运行方式：
 * 1. 通过 api/lib/scheduler 在应用启动时调度
 * 2. 或通过外部 curl 调用 POST /api/jobs/optimize-breakout-setup
 */

import { getTradeCalendar } from "../lib/trade-calendar";
import { fetchMarketDailyHistory, fetchStockBasicMaps } from "../lib/momentum-pullback/fetcher";
import { optimizeBreakoutSetupParams, smoothParams, DAILY_PARAM_SPACE } from "../lib/momentum-pullback/optimizer";
import { getDb } from "../queries/connection";
import * as schema from "@db/schema";
import { desc, eq } from "drizzle-orm";

function toSqlDate(ymd: string): string {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

export async function runOptimizeBreakoutSetupJob(): Promise<void> {
  const start = Date.now();
  console.log("[job:optimize-breakout-setup] 开始参数优化...");

  const allDates = await getTradeCalendar(180);
  if (allDates.length < 30) {
    console.warn("[job:optimize-breakout-setup] 交易日数据不足，跳过");
    return;
  }

  const tradeDates = allDates.slice(0, Math.min(40, allDates.length)).reverse();
  const fetchDates = allDates.slice(0, Math.min(55, allDates.length)).reverse();

  const marketBars = await fetchMarketDailyHistory(fetchDates);
  const { names, industries } = await fetchStockBasicMaps();

  const optimized = await optimizeBreakoutSetupParams(marketBars, names, industries, tradeDates, DAILY_PARAM_SPACE);

  // 平滑参数：结合最近 4 次优化结果做 5 日移动平均
  const db = getDb();
  const recentHistory = await db
    .select({ params: schema.paramOptimizationHistory.params })
    .from(schema.paramOptimizationHistory)
    .where(eq(schema.paramOptimizationHistory.strategyName, "breakoutSetup"))
    .orderBy(desc(schema.paramOptimizationHistory.id))
    .limit(4);

  const recentParams = recentHistory
    .map((h) => {
      try {
        return JSON.parse(h.params) as import("../lib/momentum-pullback/optimizer").OptimizedParams["params"];
      } catch {
        return null;
      }
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  console.log(
    `[job:optimize-breakout-setup] 交易日窗口=${tradeDates.length} 参数组合数估算中...`,
  );

  const smoothed = smoothParams(optimized.params, recentParams);

  const today = new Date();
  const optimizedDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  await db.insert(schema.paramOptimizationHistory).values({
    strategyName: "breakoutSetup",
    optimizedDate: new Date(optimizedDate),
    params: JSON.stringify(smoothed),
    metrics: JSON.stringify(optimized.metrics),
    backtestStartDate: new Date(toSqlDate(optimized.backtestStartDate)),
    backtestEndDate: new Date(toSqlDate(optimized.backtestEndDate)),
  });

  console.log(
    `[job:optimize-breakout-setup] 完成 sharpe=${optimized.metrics.sharpeRatio} ` +
      `winRate=${optimized.metrics.nextCloseWinRate.toFixed(1)}% ` +
      `duration=${Date.now() - start}ms`,
  );
}
