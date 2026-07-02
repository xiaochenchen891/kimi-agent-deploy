import { getLatestTradeDateWithData, getRecentTradeDates } from "../trade-calendar";
import {
  fetchCITICFutures,
  fetchNorthbound,
  fetchMargin,
  fetchFuturesBasis,
  fetchMarketBreadth,
} from "./fetchers";
import { computeComposite } from "./scorer";
import type { MarketCompositeResult, RawDimension } from "./types";

export type { MarketCompositeResult, CompositeDimension } from "./types";

const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  result: MarketCompositeResult;
  fetchedAt: number;
}

const cache = new Map<string, CacheEntry>();

async function fetchDimensionsForDate(date: string): Promise<Record<string, RawDimension>> {
  const [citic, northbound, margin, basis, breadth] = await Promise.all([
    fetchCITICFutures(date),
    fetchNorthbound(date),
    fetchMargin(date),
    fetchFuturesBasis(date),
    fetchMarketBreadth(date),
  ]);
  return {
    citicFutures: citic,
    northbound,
    margin,
    futuresBasis: basis,
    marketBreadth: breadth,
  };
}

export async function getMarketComposite(tradeDate?: string): Promise<MarketCompositeResult> {
  const now = Date.now();
  const cacheKey = tradeDate || "latest";
  const cached = cache.get(cacheKey);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const dates = await getRecentTradeDates(3);
  if (dates.length === 0) {
    throw new Error("无法获取最近交易日");
  }

  let latestDate: string;
  let prevDate: string | null;
  if (tradeDate) {
    latestDate = tradeDate;
    const idx = dates.indexOf(tradeDate);
    prevDate = idx > 0 ? dates[idx - 1] : null;
  } else {
    // 默认取“已有数据”的最新交易日，避免盘中或早上数据未更新时全部异常
    latestDate = await getLatestTradeDateWithData();
    const idx = dates.indexOf(latestDate);
    prevDate = idx > 0 ? dates[idx - 1] : null;
  }

  const [latestRaw, prevRaw] = await Promise.all([
    fetchDimensionsForDate(latestDate),
    prevDate ? fetchDimensionsForDate(prevDate) : Promise.resolve(null),
  ]);

  const result = computeComposite(latestDate, latestRaw, prevRaw);
  cache.set(cacheKey, { result, fetchedAt: now });
  return result;
}
