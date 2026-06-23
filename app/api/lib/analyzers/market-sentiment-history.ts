/**
 * 历史市场情绪分数计算
 * 基于 Tushare 每日涨跌停数据（limit_list_d）和同花顺概念板块数据（ths_daily），
 * 计算每个交易日的情绪分，供回测模块使用，避免回测只依赖技术面。
 *
 * 所有数据均实时获取，不写入死数据；获取失败时返回 null，让调用方感知缺失。
 */

import { callTushare } from "../tushare";
import { analyzeSentiment } from "./sentiment";
import { getSectorRanking, getFocusSectors } from "../../routers/stock";
import type { MarketContext } from "./sentiment";

type LimitUpStats = { total: number; first: number; second: number; third: number; fourth: number; fifth: number; ultra: number };

const scoreCache = new Map<string, Promise<number | null>>();

function cacheKey(date: string, ticker: string, focusKeywords: string[]): string {
  return `${date}:${ticker}:${focusKeywords.join(",")}`;
}

function parseLimitItems(items: any[][]): { total: number; positive: number; negative: number } {
  let positive = 0;
  let negative = 0;
  for (const item of items) {
    const pct = Number(item[2]) || 0;
    if (pct > 0) positive++;
    else if (pct < 0) negative++;
  }
  return { total: items.length, positive, negative };
}

function buildLimitUpStats(total: number): LimitUpStats {
  return {
    total,
    first: 0,
    second: 0,
    third: 0,
    fourth: 0,
    fifth: 0,
    ultra: 0,
  };
}

async function getLimitSentiment(tradeDate: string): Promise<Pick<MarketContext, "limitUpStats" | "upDownRatio"> | null> {
  try {
    const [upRes, downRes] = await Promise.all([
      callTushare("limit_list_d", { trade_date: tradeDate, limit_type: "U" }, "ts_code,trade_date,pct_chg"),
      callTushare("limit_list_d", { trade_date: tradeDate, limit_type: "D" }, "ts_code,trade_date,pct_chg"),
    ]);

    const up = parseLimitItems(upRes.data?.items || []);
    const down = parseLimitItems(downRes.data?.items || []);

    return {
      limitUpStats: buildLimitUpStats(up.total),
      upDownRatio: down.positive === 0 ? up.positive : up.positive / down.positive,
    };
  } catch (e: any) {
    console.warn(`[market-sentiment-history] ${tradeDate} 涨跌停数据获取失败:`, e.message);
    return null;
  }
}

async function getSectorSentiment(tradeDate: string, ticker: string): Promise<Pick<MarketContext, "stockSectorContext" | "topGainers" | "topLosers"> | null> {
  try {
    const ranking = await getSectorRanking(tradeDate, ticker);
    return {
      stockSectorContext: ranking.stockSectorContext,
      topGainers: ranking.topGainers,
      topLosers: ranking.topLosers,
    };
  } catch (e: any) {
    console.warn(`[market-sentiment-history] ${tradeDate} 板块数据获取失败:`, e.message);
    return null;
  }
}

async function getFocusSentiment(tradeDate: string, focusKeywords: string[]): Promise<Pick<MarketContext, "focusSectors"> | null> {
  if (focusKeywords.length === 0) return null;
  try {
    const focusSectors = await getFocusSectors(tradeDate, focusKeywords);
    return { focusSectors };
  } catch (e: any) {
    console.warn(`[market-sentiment-history] ${tradeDate} 焦点概念数据获取失败:`, e.message);
    return null;
  }
}

async function getSentimentScoreForDate(
  tradeDate: string,
  ticker: string,
  focusKeywords: string[]
): Promise<number | null> {
  const [limitCtx, sectorCtx, focusCtx] = await Promise.all([
    getLimitSentiment(tradeDate),
    getSectorSentiment(tradeDate, ticker),
    getFocusSentiment(tradeDate, focusKeywords),
  ]);

  const marketContext: MarketContext = {
    ...limitCtx,
    ...sectorCtx,
    ...focusCtx,
  };

  // 如果所有情绪数据都拿不到，返回 null，让调用方明确感知失败
  if (!limitCtx && !sectorCtx && !focusCtx) {
    console.warn(`[market-sentiment-history] ${tradeDate} 所有情绪数据均获取失败`);
    return null;
  }

  const result = analyzeSentiment({ ticker, marketContext });
  return result.score;
}

/**
 * 获取一组交易日的市场情绪分数。
 * @param dates 交易日列表（YYYYMMDD）
 * @param ticker 股票代码，用于获取个股所属板块/概念表现
 * @param focusKeywords 焦点概念关键词列表
 * @returns 与 dates 一一对应的分数数组（0-100 或 null），任一日期失败时该日返回 null
 */
export function getHistoricalSentimentScores(
  dates: string[],
  ticker: string,
  focusKeywords: string[] = []
): Promise<(number | null)[]> {
  return Promise.all(
    dates.map((d) => {
      const key = cacheKey(d, ticker, focusKeywords);
      if (!scoreCache.has(key)) {
        scoreCache.set(key, getSentimentScoreForDate(d, ticker, focusKeywords));
      }
      return scoreCache.get(key)!;
    })
  );
}
