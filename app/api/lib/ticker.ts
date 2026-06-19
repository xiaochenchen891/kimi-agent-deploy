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
