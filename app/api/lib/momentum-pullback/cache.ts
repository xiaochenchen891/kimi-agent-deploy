/**
 * 本地文件缓存 Tushare daily 数据，减少长区间回测时的 API 调用与耗时。
 * 缓存目录默认：项目根目录下的 .cache/tushare
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

const CACHE_DIR = process.env.TUSHARE_CACHE_DIR || join(process.cwd(), ".cache", "tushare");

function ensureDir(dir: string) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function marketCachePath(date: string): string {
  ensureDir(join(CACHE_DIR, "market"));
  return join(CACHE_DIR, "market", `${date}.json`);
}

function stockCachePath(ticker: string, startDate: string, endDate: string): string {
  ensureDir(join(CACHE_DIR, "stock"));
  const safeTicker = ticker.replace(/\//g, "_");
  return join(CACHE_DIR, "stock", `${safeTicker}_${startDate}_${endDate}.json`);
}

export function getCachedMarketDaily(date: string): any[] | undefined {
  const path = marketCachePath(date);
  if (!existsSync(path)) return undefined;
  try {
    const json = JSON.parse(readFileSync(path, "utf-8"));
    if (Array.isArray(json)) return json;
  } catch {
    return undefined;
  }
  return undefined;
}

export function setCachedMarketDaily(date: string, items: any[]): void {
  if (!items || items.length === 0) return;
  const path = marketCachePath(date);
  try {
    writeFileSync(path, JSON.stringify(items));
  } catch (e: any) {
    console.warn(`[momentum-pullback cache] 写入失败 ${path}:`, e.message);
  }
}

export function getCachedStockDaily(ticker: string, startDate: string, endDate: string): any[] | undefined {
  const path = stockCachePath(ticker, startDate, endDate);
  if (!existsSync(path)) return undefined;
  try {
    const json = JSON.parse(readFileSync(path, "utf-8"));
    if (Array.isArray(json)) return json;
  } catch {
    return undefined;
  }
  return undefined;
}

export function setCachedStockDaily(ticker: string, startDate: string, endDate: string, items: any[]): void {
  if (!items || items.length === 0) return;
  const path = stockCachePath(ticker, startDate, endDate);
  try {
    writeFileSync(path, JSON.stringify(items));
  } catch (e: any) {
    console.warn(`[momentum-pullback cache] 写入失败 ${path}:`, e.message);
  }
}
