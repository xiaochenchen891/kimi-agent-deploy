/**
 * 简单的应用内定时调度器
 * 每小时检查一次，在 A 股收盘后（工作日 16:00-16:59）触发一次参数优化任务。
 * 使用内存锁避免重复执行；应用重启后会重新判断。
 */

import { runOptimizeBreakoutSetupJob } from "../jobs/optimize-breakout-setup";
import { runReconcileStrategyOutcomesJob } from "../jobs/reconcile-strategy-outcomes";
import { getTradeCalendar } from "../lib/trade-calendar";

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 小时
const EXECUTION_HOUR = 16; // 北京时间 16 点
let lastExecutedDate = "";

function getBeijingNow(): Date {
  return new Date(Date.now() + 8 * 60 * 60 * 1000);
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

async function tick(): Promise<void> {
  const now = getBeijingNow();
  const dateKey = now.toISOString().slice(0, 10);
  const hour = now.getUTCHours();

  if (lastExecutedDate === dateKey) return;
  if (hour !== EXECUTION_HOUR) return;

  // 只有当天是 A 股交易日才执行（避免周末/节假日空跑）
  const tradeDates = await getTradeCalendar(30);
  const todayYmd = ymd(now);
  if (!tradeDates.includes(todayYmd)) {
    console.log(`[scheduler] ${dateKey} 非交易日，跳过优化任务`);
    lastExecutedDate = dateKey;
    return;
  }

  console.log("[scheduler] 触发每日收盘后任务");
  lastExecutedDate = dateKey;

  try {
    // 1. 先核对昨日信号实际收益
    await runReconcileStrategyOutcomesJob();
  } catch (e: any) {
    console.error("[scheduler] 信号收益核对失败:", e.message);
  }

  try {
    // 2. 再运行参数优化
    await runOptimizeBreakoutSetupJob();
  } catch (e: any) {
    console.error("[scheduler] 参数优化任务失败:", e.message);
  }
}

export function startScheduler(): void {
  console.log("[scheduler] 启动定时调度器，每小时检查一次 16:00 任务");
  tick(); // 启动时立即检查一次
  setInterval(tick, CHECK_INTERVAL_MS);
}
