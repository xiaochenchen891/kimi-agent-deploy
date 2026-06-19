import "../api/lib/env";
import { callTushare } from "../api/lib/tushare";

async function main() {
  const endDate = "20240619"; // Tushare 实际有数据的最近交易日（从 tushare-test.ts 验证）
  const end = new Date(`${endDate.slice(0, 4)}-${endDate.slice(4, 6)}-${endDate.slice(6, 8)}T00:00:00`);
  const days = 60;
  const start = new Date(end.getTime() - days * 2 * 86400000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const startStr = fmt(start);
  console.log("query range:", startStr, "-", endDate);

  for (const code of ["300136.SZ", "688313.SH", "000001.SZ"]) {
    try {
      const r = await callTushare("daily", { ts_code: code, start_date: startStr, end_date: endDate }, "trade_date,close,vol");
      console.log(code, "=>", r.data?.items?.length ?? 0, "rows");
    } catch (e: any) {
      console.error(code, "error:", e.message);
    }
  }
}

main();
