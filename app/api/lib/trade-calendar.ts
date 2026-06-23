/**
 * 交易日历共享缓存
 * 把 trade_cal 调用集中在这里，避免 stock.ts / market-composite 重复请求导致频率/日配额超限。
 */

import { callTushare } from "./tushare";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function getDateRange(daysBack: number): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 86400000);
  return { start: fmtDate(start), end: fmtDate(end) };
}

interface CalendarCache {
  dates: string[];
  fetchedAt: number;
}

let calendarCache: CalendarCache | null = null;

export async function getTradeCalendar(daysBack = 90): Promise<string[]> {
  const now = Date.now();
  if (calendarCache && now - calendarCache.fetchedAt < ONE_DAY_MS) {
    return calendarCache.dates;
  }

  const { start, end } = getDateRange(daysBack);
  try {
    const res = await callTushare(
      "trade_cal",
      { exchange: "SSE", start_date: start, end_date: end, is_open: "1" },
      "cal_date,is_open"
    );
    const dates = (res.data?.items || [])
      .map((item: any[]) => String(item[0]))
      .sort((a: string, b: string) => b.localeCompare(a));
    calendarCache = { dates, fetchedAt: now };
    return dates;
  } catch (e: any) {
    console.warn("[trade-calendar] trade_cal 失败，回退到工作日推算:", e.message);
    // 兜底：生成工作日序列，尽量保证业务不中断
    const dates: string[] = [];
    const d = new Date();
    while (dates.length < daysBack && d.getTime() > Date.now() - daysBack * 86400000) {
      const dw = d.getDay();
      if (dw >= 1 && dw <= 5) dates.push(fmtDate(d));
      d.setDate(d.getDate() - 1);
    }
    return dates;
  }
}

export async function getRecentTradeDates(count: number): Promise<string[]> {
  const dates = await getTradeCalendar();
  return dates.slice(0, count);
}

export async function getLastTradeDate(): Promise<string> {
  const dates = await getRecentTradeDates(1);
  return dates[0] ?? fmtDate(new Date());
}

export function clearTradeCalendarCache(): void {
  calendarCache = null;
}
