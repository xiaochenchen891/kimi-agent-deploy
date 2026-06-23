/**
 * 趋势研究数据获取
 * 所有外部数据必须实时获取，取不到直接抛错。
 */

import { callTushare } from "../tushare";
import { fetchFundamentalData } from "../fundamental-fetcher";
import type { MarketContext } from "../analyzers/sentiment";
import type { Bar } from "./types";

const API_BASE = process.env.API_BASE || "http://localhost:3000/api/trpc";

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export async function fetchDailyBarsStrict(tsCode: string, years = 2): Promise<Bar[]> {
  const end = fmtDate(new Date());
  const start = fmtDate(new Date(Date.now() - years * 365 * 86400000));

  const res = await callTushare(
    "daily",
    { ts_code: tsCode, start_date: start, end_date: end },
    "trade_date,open,high,low,close,vol,amount",
  );

  const bars: Bar[] = (res.data?.items || [])
    .map((it: any[]) => ({
      date: String(it[0]),
      open: Number(it[1]),
      high: Number(it[2]),
      low: Number(it[3]),
      close: Number(it[4]),
      vol: Number(it[5]),
      amount: Number(it[6]),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (bars.length < 130) {
    throw new Error(
      `无法获取 ${tsCode} 足够的历史日线数据（当前 ${bars.length} 条），需要至少 130 条用于计算 MA120/ZigZag/ATR`,
    );
  }

  return bars;
}

async function trpcQuery<T = any>(procedure: string, input: Record<string, any>): Promise<T> {
  const inputJson = encodeURIComponent(JSON.stringify({ json: input }));
  const url = `${API_BASE}/${procedure}?input=${inputJson}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${procedure} HTTP ${res.status}`);
  const body = (await res.json()) as { error?: any; result?: { data?: { json?: T } } };
  if (body.error) throw new Error(`${procedure}: ${JSON.stringify(body.error)}`);
  return body.result?.data?.json as T;
}

export async function fetchMarketContextStrict(tsCode: string): Promise<MarketContext> {
  const marketSentiment = await trpcQuery<any>("stock.getMarketSentiment", { ticker: tsCode });

  if (marketSentiment.marketScore === null || marketSentiment.marketScore === undefined) {
    console.warn(
      `[fetchMarketContextStrict] ${tsCode} 的 limit_list_d 数据不可用（原因可能是非交易日、Tushare 频率/日配额超限），将使用其他可用市场情绪数据继续分析`,
    );
  }

  return {
    topGainers: marketSentiment.topGainers,
    topLosers: marketSentiment.topLosers,
    focusSectors: marketSentiment.focusSectors,
    stockSectorContext: marketSentiment.stockSectorContext,
    limitUpStats: marketSentiment.limitUpStats,
    ultraLimitUpList: marketSentiment.ultraLimitUpList,
    usStockConcepts: marketSentiment.usStockConcepts,
    upDownRatio: marketSentiment.upDownRatio,
    yesterdayLimitUpReturn: marketSentiment.yesterdayLimitUpReturn,
    yesterdayLimitUpCount: marketSentiment.yesterdayLimitUpCount,
    mainlineSectorStats: marketSentiment.mainlineSectorStats,
    compositeScore: marketSentiment.compositeScore,
    compositeSignal: marketSentiment.compositeSignal,
  };
}

export { fetchFundamentalData };
