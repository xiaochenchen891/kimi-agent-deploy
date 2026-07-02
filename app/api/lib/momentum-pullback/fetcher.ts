/**
 * 动量回踩选股数据获取
 */

import { callTushare } from "../tushare";
import { getLatestTradeDateWithData, getRecentTradeDates } from "../trade-calendar";
import type { MarketBar, MarketBreadth } from "./types";
import {
  getCachedMarketDaily,
  setCachedMarketDaily,
  getCachedStockDaily,
  setCachedStockDaily,
} from "./cache";

const DAILY_FIELDS = "ts_code,trade_date,open,high,low,close,vol,amount";

function toMarketBar(item: any[]): MarketBar {
  return {
    ticker: String(item[0]),
    date: String(item[1]),
    open: Number(item[2]),
    high: Number(item[3]),
    low: Number(item[4]),
    close: Number(item[5]),
    vol: Number(item[6]),
    amount: Number(item[7]),
  };
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchMarketDailyWithCache(date: string): Promise<any[]> {
  let items = getCachedMarketDaily(date);
  if (items !== undefined) return items;

  let lastError: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await callTushare("daily", { trade_date: date }, DAILY_FIELDS);
      items = res.data?.items || [];
      setCachedMarketDaily(date, items);
      return items;
    } catch (e: any) {
      lastError = e;
      const msg = e?.message || "";
      if (msg.includes("频率超限") || msg.includes("访问接口") || msg.includes("500次")) {
        console.warn(`[momentum-pullback] daily ${date} 频率超限，等待重试 ${attempt + 1}/3`);
        await sleep(5000 + attempt * 5000);
      } else if (msg.includes("aborted") || msg.includes("fetch failed")) {
        await sleep(2000 + attempt * 2000);
      } else {
        break;
      }
    }
  }
  throw lastError;
}

/**
 * 获取最近 N 个交易日全市场日线数据
 */
export async function fetchMarketDailyHistory(
  tradeDates: string[],
  concurrency = 5,
): Promise<Map<string, MarketBar[]>> {
  const map = new Map<string, MarketBar[]>();

  let idx = 0;
  async function worker() {
    while (idx < tradeDates.length) {
      const date = tradeDates[idx++];
      try {
        const items = await fetchMarketDailyWithCache(date);
        for (const item of items) {
          const bar = toMarketBar(item);
          if (!map.has(bar.ticker)) map.set(bar.ticker, []);
          map.get(bar.ticker)!.push(bar);
        }
      } catch (e: any) {
        console.warn(`[momentum-pullback] daily ${date} 失败:`, e.message);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));

  // 按日期排序并去重
  for (const [ticker, bars] of map) {
    const sorted = bars
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((b, i, arr) => i === 0 || b.date !== arr[i - 1].date);
    map.set(ticker, sorted);
  }

  return map;
}

/**
 * 获取单只股票更长的历史日线（用于回测）
 */
export async function fetchStockDailyHistory(
  ticker: string,
  endDate: string,
  days: number,
): Promise<MarketBar[]> {
  const end = new Date(
    `${endDate.slice(0, 4)}-${endDate.slice(4, 6)}-${endDate.slice(6, 8)}T00:00:00`,
  );
  const start = new Date(end.getTime() - days * 2 * 86400000);
  const startStr = fmtDate(start);

  try {
    let items = getCachedStockDaily(ticker, startStr, endDate);
    if (items === undefined) {
      const res = await callTushare(
        "daily",
        { ts_code: ticker, start_date: startStr, end_date: endDate },
        "trade_date,open,high,low,close,vol,amount",
      );
      items = res.data?.items || [];
      setCachedStockDaily(ticker, startStr, endDate, items);
    }
    return (items || [])
      .map((item: any[]) => ({
        ticker,
        date: String(item[0]),
        open: Number(item[1]),
        high: Number(item[2]),
        low: Number(item[3]),
        close: Number(item[4]),
        vol: Number(item[5]),
        amount: Number(item[6]),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch (e: any) {
    console.warn(`[momentum-pullback] ${ticker} 历史日线失败:`, e.message);
    return [];
  }
}

export async function fetchStockBasicMaps(): Promise<{
  names: Map<string, string>;
  industries: Map<string, string>;
}> {
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  try {
    const res = await callTushare("stock_basic", { list_status: "L" }, "ts_code,name,industry");
    for (const item of res.data?.items || []) {
      const ticker = String(item[0]);
      names.set(ticker, String(item[1] || ""));
      industries.set(ticker, String(item[2] || ""));
    }
  } catch (e: any) {
    console.warn("[momentum-pullback] stock_basic 失败:", e.message);
  }
  return { names, industries };
}

export { getLatestTradeDateWithData, getRecentTradeDates };

/**
 * 计算每个交易日的市场广度（涨跌家数、涨跌停家数）
 */
export function computeMarketBreadth(
  allBars: Map<string, MarketBar[]>,
  tradeDates: string[],
): Map<string, MarketBreadth> {
  const result = new Map<string, MarketBreadth>();
  for (const date of tradeDates) {
    result.set(date, { advancers: 0, decliners: 0, flat: 0, limitUp: 0, limitDown: 0 });
  }

  for (const [, bars] of allBars) {
    const sorted = bars.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < sorted.length; i++) {
      const today = sorted[i];
      const prev = sorted[i - 1];
      const pct = prev.close === 0 ? 0 : ((today.close - prev.close) / prev.close) * 100;
      const breadth = result.get(today.date);
      if (!breadth) continue;

      if (pct > 0) breadth.advancers++;
      else if (pct < 0) breadth.decliners++;
      else breadth.flat++;

      if (pct >= 9.8) breadth.limitUp++;
      if (pct <= -9.8) breadth.limitDown++;
    }
  }

  return result;
}
