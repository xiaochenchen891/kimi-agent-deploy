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

function isCacheStale(cache: CalendarCache, now: number): boolean {
  // 时间 TTL 超过 1 天视为过期
  if (now - cache.fetchedAt >= ONE_DAY_MS) return true;
  // 缓存的最晚交易日若早于今天（北京时间），说明数据可能不完整，也刷新
  const todayBeijing = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const latestCached = cache.dates[0];
  if (!latestCached) return true;
  // 允许缓存包含到今天为止的交易日；若只到昨天，在收盘前也算正常，不强制刷新
  return latestCached < todayBeijing;
}

export async function getTradeCalendar(daysBack = 90): Promise<string[]> {
  const now = Date.now();
  if (calendarCache && !isCacheStale(calendarCache, now)) {
    return calendarCache.dates;
  }

  const { start, end } = getDateRange(daysBack);
  try {
    const res = await callTushare(
      "trade_cal",
      { exchange: "SSE", start_date: start, end_date: end, is_open: "1" },
      "cal_date,is_open"
    );
    const todayBeijing = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
    const dates = (res.data?.items || [])
      .map((item: any[]) => String(item[0]))
      .filter((d: string) => d <= todayBeijing)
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

// 从最近 10 个交易日中，找到已经有 Tushare 指数日线数据（000001.SH）的最新日期
// 用 index_daily 代替 limit_list_d 做存在性检查，避免消耗 limit_list_d 的日配额
const latestDateWithDataCache = new Map<string, { date: string; expiresAt: number }>();
const LATEST_DATE_TTL_MS = 30 * 60 * 1000;

export async function getLatestTradeDateWithData(): Promise<string> {
  const cacheKey = "latest";
  const cached = latestDateWithDataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.date;
  }

  const dates = await getRecentTradeDates(10);
  for (const date of dates) {
    try {
      const idxRes = await callTushare("index_daily", { ts_code: "000001.SH", trade_date: date }, "trade_date,close");
      if ((idxRes.data?.items || []).length > 0) {
        latestDateWithDataCache.set(cacheKey, { date, expiresAt: Date.now() + LATEST_DATE_TTL_MS });
        return date;
      }
    } catch (e: any) {
      console.warn(`[latestDate] ${date} 检查失败:`, e.message);
    }
  }
  // 兜底：返回最近一个交易日
  return await getLastTradeDate();
}

export async function getNextTradeDate(afterDate: string): Promise<string | null> {
  const start = afterDate;
  const endDateObj = new Date(
    `${afterDate.slice(0, 4)}-${afterDate.slice(4, 6)}-${afterDate.slice(6, 8)}T00:00:00`,
  );
  endDateObj.setDate(endDateObj.getDate() + 15);
  const end = fmtDate(endDateObj);
  try {
    const res = await callTushare(
      "trade_cal",
      { exchange: "SSE", start_date: start, end_date: end, is_open: "1" },
      "cal_date,is_open",
    );
    const dates = (res.data?.items || [])
      .map((item: any[]) => String(item[0]))
      .filter((d: string) => d > afterDate)
      .sort((a: string, b: string) => a.localeCompare(b));
    return dates[0] ?? null;
  } catch (e: any) {
    console.warn("[trade-calendar] 获取未来交易日失败:", e.message);
    return null;
  }
}

export function clearTradeCalendarCache(): void {
  calendarCache = null;
}
