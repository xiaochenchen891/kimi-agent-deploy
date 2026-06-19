/**
 * 数据质量校验
 * 检查价格/成交量序列的完整性、新鲜度与异常值。
 */

import type { DataQualityReport } from "@/types/decision";

export interface DataQualityInput {
  ticker: string;
  prices: number[];
  volumes: number[];
  close: number;
  ret1d: number;
  sourceCount?: number;
  priceDiscrepancy?: boolean;
  todayStr?: string;
  /** 最近一次交易日的日期（YYYY-MM-DD），用于真实计算 daysSinceLastTrade */
  lastTradeDate?: string;
}

function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseDateInput(d?: string): Date | null {
  if (!d) return null;
  // 兼容 Tushare 返回的 YYYYMMDD
  if (/^\d{8}$/.test(d)) {
    const y = d.slice(0, 4);
    const m = d.slice(4, 6);
    const day = d.slice(6, 8);
    const parsed = new Date(`${y}-${m}-${day}T00:00:00`);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function calendarDaysBetween(a: Date, b: Date): number {
  const msPerDay = 86400000;
  const start = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const end = new Date(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((end.getTime() - start.getTime()) / msPerDay);
}

function lastTradeDateFromPrices(prices: number[], todayStr?: string, lastTradeDate?: string): { date: string; daysSince: number } {
  const today = parseDateInput(todayStr) ?? new Date();

  // 优先使用真实的最近交易日
  if (lastTradeDate) {
    const last = parseDateInput(lastTradeDate);
    if (last) {
      const daysSince = calendarDaysBetween(last, today);
      return { date: fmtDate(last), daysSince: Math.max(0, daysSince) };
    }
  }

  // 有足够历史数据时，假设最近一个交易日为 today（Tushare 日线通常已更新到最新交易日）
  if (prices.length >= 30) {
    return { date: fmtDate(today), daysSince: 0 };
  }

  // 完全没有历史数据时，不编造最近交易日，避免显示误导性的“距今 N 天”
  if (prices.length === 0) {
    return { date: "未知", daysSince: 999 };
  }

  // 数据不足时，按缺失交易日数回推最近交易日，并计算与 today 的真实日历天数差
  const missingDays = Math.max(0, 30 - prices.length);
  let sub = 0;
  let traded = 0;
  while (traded < missingDays && sub < 60) {
    sub++;
    const td = new Date(today.getTime() - sub * 86400000);
    const dw = td.getDay();
    if (dw >= 1 && dw <= 5) traded++;
  }
  const last = new Date(today.getTime() - sub * 86400000);
  const daysSince = calendarDaysBetween(last, today);
  return { date: fmtDate(last), daysSince };
}

export function checkDataQuality(input: DataQualityInput): DataQualityReport {
  const issues: string[] = [];
  const { prices, volumes, close, ret1d, sourceCount = 1, priceDiscrepancy } = input;

  // 1. 长度不足
  if (prices.length === 0) {
    issues.push("未获取到历史行情数据，请检查股票代码或 Tushare 接口");
  } else if (prices.length < 30) {
    issues.push(`历史价格仅 ${prices.length} 天，不足 30 天，指标可靠性下降`);
  }
  if (volumes.length === 0) {
    issues.push("未获取到历史成交量数据");
  } else if (volumes.length < 30) {
    issues.push(`历史成交量仅 ${volumes.length} 天，不足 30 天`);
  }

  // 2. 最新价为正
  if (!close || close <= 0) {
    issues.push("最新价无效（<=0），无法生成可靠建议");
  }

  // 3. 异常涨跌幅（普通 A 股 ±20% 为正常跌停/涨停边界；超过则视为异常）
  const absRet = Math.abs(ret1d);
  if (absRet > 22) {
    issues.push(`单日涨跌幅 ${ret1d.toFixed(2)}% 异常，可能为数据错误或新股/复牌`);
  }

  // 4. 成交量连续为 0
  const recentVols = volumes.slice(-5);
  if (recentVols.length > 0 && recentVols.every((v) => v === 0)) {
    issues.push("最近 5 日成交量均为 0，数据可能缺失");
  }

  // 5. 价格序列中出现 0 或负值
  if (prices.some((p) => p <= 0)) {
    issues.push("历史价格中存在 0 或负值，数据异常");
  }

  // 6. 数据源交叉验证
  if (priceDiscrepancy) {
    issues.push("多源实时报价差异超过 2%，数据存在分歧");
  }
  if (sourceCount < 2) {
    issues.push("仅有一个数据源，缺少交叉验证");
  }

  const { date: lastTradeDate, daysSince } = lastTradeDateFromPrices(prices, input.todayStr, input.lastTradeDate);

  if (daysSince > 2) {
    issues.push(`最近交易日为 ${lastTradeDate}，距今 ${daysSince} 天，数据可能滞后`);
  }

  return {
    healthy: issues.length === 0,
    issues,
    lastTradeDate,
    daysSinceLastTrade: daysSince,
    sourceCount,
    priceDiscrepancy,
  };
}
