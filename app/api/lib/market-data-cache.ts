/**
 * 市场共性数据缓存
 * 把 limit_list_d 等日配额受限的接口做进程内缓存，减少重复请求。
 */

import { callTushare } from "./tushare";

const LIMIT_UP_DOWN_TTL_MS = 5 * 60 * 1000;

interface LimitUpDownEntry {
  up: number;
  down: number;
  upItems: any[][];
  downItems: any[][];
  fetchedAt: number;
}

const limitUpDownCache = new Map<string, LimitUpDownEntry>();

export interface LimitUpDownResult {
  up: number;
  down: number;
  upItems: any[][];
  downItems: any[][];
}

export async function getLimitUpDownCounts(tradeDate: string): Promise<LimitUpDownResult> {
  const cached = limitUpDownCache.get(tradeDate);
  if (cached && Date.now() - cached.fetchedAt < LIMIT_UP_DOWN_TTL_MS) {
    return { up: cached.up, down: cached.down, upItems: cached.upItems, downItems: cached.downItems };
  }

  const [upRes, downRes] = await Promise.all([
    callTushare("limit_list_d", { trade_date: tradeDate, limit_type: "U" }, "ts_code,pct_chg"),
    callTushare("limit_list_d", { trade_date: tradeDate, limit_type: "D" }, "ts_code,pct_chg"),
  ]);

  const upItems = (upRes.data?.items || []) as any[][];
  const downItems = (downRes.data?.items || []) as any[][];
  const up = upItems.filter((it) => (Number(it[1]) || 0) > 0).length;
  const down = downItems.filter((it) => (Number(it[1]) || 0) < 0).length;

  limitUpDownCache.set(tradeDate, { up, down, upItems, downItems, fetchedAt: Date.now() });
  return { up, down, upItems, downItems };
}

export function clearLimitUpDownCache(): void {
  limitUpDownCache.clear();
}
