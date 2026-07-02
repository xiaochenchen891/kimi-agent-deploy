/**
 * 动量回踩选股数据获取
 */

import { callTushare } from "../tushare";
import { getLatestTradeDateWithData, getRecentTradeDates } from "../trade-calendar";
import type { MarketBar } from "./types";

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

/**
 * 获取最近 N 个交易日全市场日线数据
 */
export async function fetchMarketDailyHistory(
  tradeDates: string[],
): Promise<Map<string, MarketBar[]>> {
  const map = new Map<string, MarketBar[]>();

  for (const date of tradeDates) {
    try {
      const res = await callTushare("daily", { trade_date: date }, DAILY_FIELDS);
      for (const item of res.data?.items || []) {
        const bar = toMarketBar(item);
        if (!map.has(bar.ticker)) map.set(bar.ticker, []);
        map.get(bar.ticker)!.push(bar);
      }
    } catch (e: any) {
      console.warn(`[momentum-pullback] daily ${date} 失败:`, e.message);
    }
  }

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
    const res = await callTushare(
      "daily",
      { ts_code: ticker, start_date: startStr, end_date: endDate },
      "trade_date,open,high,low,close,vol,amount",
    );
    return (res.data?.items || [])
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
