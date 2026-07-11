/**
 * 每日收盘后核对任务：
 * 读取前一天生成的 strategy_signals，获取对应交易日实际行情，
 * 计算并写入 strategy_outcomes，用于后续自我进化反馈。
 */

import { getTradeCalendar } from "../lib/trade-calendar";
import { fetchMarketDailyHistory } from "../lib/momentum-pullback/fetcher";
import { getDb } from "../queries/connection";
import * as schema from "@db/schema";
import { eq, and, isNull } from "drizzle-orm";
import type { MarketBar } from "../lib/momentum-pullback/types";

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function formatSqlDate(ymd: string): string {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function toPctChange(next: number, base: number): number {
  return base > 0 ? Number((((next - base) / base) * 100).toFixed(2)) : 0;
}

export async function runReconcileStrategyOutcomesJob(): Promise<void> {
  const start = Date.now();
  console.log("[job:reconcile-strategy-outcomes] 开始核对信号实际收益...");

  const db = getDb();

  // 获取最近 5 个未核对的信号（按 tradeDate）
  const pendingSignals = await db
    .select()
    .from(schema.strategySignals)
    .leftJoin(
      schema.strategyOutcomes,
      eq(schema.strategySignals.id, schema.strategyOutcomes.signalId),
    )
    .where(isNull(schema.strategyOutcomes.id))
    .orderBy(schema.strategySignals.tradeDate)
    .limit(500);

  if (pendingSignals.length === 0) {
    console.log("[job:reconcile-strategy-outcomes] 没有待核对信号");
    return;
  }

  // 收集需要获取的交易日
  const tradeDates = new Set<string>();
  const signalDates = new Set<string>();
  for (const row of pendingSignals) {
    const s = row.strategy_signals;
    const tradeDate = toYmd(new Date(s.tradeDate));
    const signalDate = toYmd(new Date(s.signalDate));
    tradeDates.add(tradeDate);
    signalDates.add(signalDate);
  }

  // 多取一些历史日期，保证能拿到 baseDate（signalDate）数据用于止损判断
  const allDates = await getTradeCalendar(30);
  const neededDates = new Set<string>([...tradeDates, ...signalDates]);
  for (const d of tradeDates) {
    const idx = allDates.findIndex((date) => date <= d);
    if (idx >= 0 && idx + 1 < allDates.length) {
      neededDates.add(allDates[idx + 1]); // baseDate
    }
  }

  const sortedDates = Array.from(neededDates).sort();
  const marketBars = await fetchMarketDailyHistory(sortedDates);

  let inserted = 0;
  let skipped = 0;

  for (const row of pendingSignals) {
    const s = row.strategy_signals;
    const tradeDate = toYmd(new Date(s.tradeDate));
    const signalDate = toYmd(new Date(s.signalDate));

    const bars = marketBars.get(s.ticker);
    if (!bars) {
      skipped++;
      continue;
    }

    const signalBar = bars.find((b) => b.date === signalDate);
    const tradeBar = bars.find((b) => b.date === tradeDate);
    if (!signalBar || !tradeBar) {
      skipped++;
      continue;
    }

    const triggerPrice = Number(s.entryPrice);
    if (!triggerPrice || triggerPrice <= 0) {
      skipped++;
      continue;
    }

    // 是否触发：T 日高点达到触发价
    const priceHit = tradeBar.high >= triggerPrice;
    // 是否跌破 T-1 低点（stopLossLow 默认启用）
    const stopLossHit = tradeBar.low <= signalBar.low;
    // 是否放量：T 日成交量 >= T-1 的 breakoutVolumeRatio 倍
    const params = s.paramsSnapshot ? JSON.parse(s.paramsSnapshot) : {};
    const volRatio = typeof params.breakoutVolumeRatio === "number" ? params.breakoutVolumeRatio : 1.0;
    const volumeOk = tradeBar.vol >= signalBar.vol * volRatio;

    let actualHit: number;
    let actualNextOpen = tradeBar.open;
    let actualNextClose = tradeBar.close;
    let actualNextOpenReturn = 0;
    let actualNextCloseReturn = 0;

    if (!priceHit || stopLossHit || !volumeOk) {
      actualHit = 0;
      // 未触发时按 T 日开盘价计算机会成本/收益
      actualNextOpenReturn = toPctChange(tradeBar.open, signalBar.close);
      actualNextCloseReturn = toPctChange(tradeBar.close, signalBar.close);
    } else {
      actualHit = 1;
      actualNextOpenReturn = toPctChange(tradeBar.open, triggerPrice);
      actualNextCloseReturn = toPctChange(tradeBar.close, triggerPrice);
    }

    try {
      await db.insert(schema.strategyOutcomes).values({
        strategyName: s.strategyName,
        signalId: s.id,
        ticker: s.ticker,
        name: s.name,
        signalDate: new Date(formatSqlDate(signalDate)),
        tradeDate: new Date(formatSqlDate(tradeDate)),
        entryPrice: String(signalBar.close),
        triggerPrice: String(triggerPrice),
        actualNextOpen: String(actualNextOpen),
        actualNextClose: String(actualNextClose),
        actualNextOpenReturn: String(actualNextOpenReturn),
        actualNextCloseReturn: String(actualNextCloseReturn),
        actualHit,
        paramsSnapshot: s.paramsSnapshot,
      });
      inserted++;
    } catch (e: any) {
      console.warn(`[reconcile] ${s.ticker} ${tradeDate} 写入失败:`, e.message);
      skipped++;
    }
  }

  console.log(
    `[job:reconcile-strategy-outcomes] 完成 inserted=${inserted} skipped=${skipped} duration=${Date.now() - start}ms`,
  );
}
