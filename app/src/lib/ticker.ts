export type VolatilityClass = "low" | "normal" | "high" | "very-high";

export interface LevelMultipliers {
  supportDist: number;
  resistanceDist: number;
  exitDistLow: number;
  exitDistMa20: number;
  stopLossDist: number;
  addZoneDist: number;
}

/**
 * 根据股票代码和板块判断波动率等级，用于动态调整支撑位/压力位/加仓区的百分比。
 * - 科创板(688/689)、创业板(300/301) 涨跌幅 20%，波动率高
 * - 北交所(4/8/92/430/831/835) 涨跌幅 30%，波动率极高
 * - 银行板块波动率低
 * - 其他主板默认正常波动
 */
export function getVolatilityClass(ticker: string, sector?: string): VolatilityClass {
  const code = ticker.replace(/\.(SZ|SH|BJ)$/i, "");
  if (sector && /银行|Bank/i.test(sector)) return "low";
  if (/^(688|689|300|301)/.test(code)) return "high";
  if (/^(4|8|92|430|831|835)/.test(code)) return "very-high";
  return "normal";
}

export function getLevelMultipliers(ticker: string, sector?: string): LevelMultipliers {
  const cls = getVolatilityClass(ticker, sector);
  switch (cls) {
    case "low":
      return { supportDist: 0.02, resistanceDist: 0.02, exitDistLow: 0.04, exitDistMa20: 0.05, stopLossDist: 0.015, addZoneDist: 0.003 };
    case "high":
      return { supportDist: 0.05, resistanceDist: 0.05, exitDistLow: 0.08, exitDistMa20: 0.10, stopLossDist: 0.03, addZoneDist: 0.01 };
    case "very-high":
      return { supportDist: 0.07, resistanceDist: 0.07, exitDistLow: 0.10, exitDistMa20: 0.12, stopLossDist: 0.04, addZoneDist: 0.015 };
    default:
      return { supportDist: 0.03, resistanceDist: 0.03, exitDistLow: 0.05, exitDistMa20: 0.07, stopLossDist: 0.02, addZoneDist: 0.005 };
  }
}

/**
 * Normalize a user-entered stock ticker to the exchange-suffixed format
 * required by Tushare / Tencent / Eastmoney.
 *
 * Examples:
 *   "002460"   -> "002460.SZ"
 *   "600519"   -> "600519.SH"
 *   "430001"   -> "430001.BJ"
 *   "002460.SZ"-> "002460.SZ" (unchanged)
 */
export function normalizeTicker(ticker: string): string {
  const t = ticker.trim().toUpperCase();
  if (/\.(SZ|SH|BJ)$/.test(t)) return t;

  // Remove any existing suffix just in case
  const code = t.replace(/\.(SZ|SH|BJ)$/i, "");

  if (/^(600|601|603|605|688|689|900|730|700|710|701|711|72[0-7]|73[0-7])/.test(code)) {
    return `${code}.SH`;
  }
  if (/^(000|001|002|003|300|301|200|080|031|072|090)/.test(code)) {
    return `${code}.SZ`;
  }
  if (/^(4|8|92|430|831|835)/.test(code)) {
    return `${code}.BJ`;
  }

  // Fallback: assume Shenzhen for unknown 6-digit codes
  return `${code}.SZ`;
}
