import "../api/lib/env";
import { callTushare } from "../api/lib/tushare";

function fmt(d: Date) { return d.toISOString().slice(0,10).replace(/-/g,""); }

async function main() {
  const tsCode = "002460.SZ";
  const end = fmt(new Date());
  const start = fmt(new Date(Date.now() - 60*86400000));
  console.log("recent range", start, "-", end);
  try {
    const r = await callTushare("daily", { ts_code: tsCode, start_date: start, end_date: end }, "trade_date,close,vol");
    const items = r.data?.items || [];
    console.log("rows", items.length, "latest", items[0]?.[0], "oldest", items[items.length-1]?.[0]);
  } catch (e: any) { console.error("recent error:", e.message); }

  try {
    const r2 = await callTushare("daily", { ts_code: tsCode, start_date: "20240501", end_date: "20240619" }, "trade_date,close,vol");
    console.log("past rows", r2.data?.items?.length);
  } catch (e: any) { console.error("past error:", e.message); }
}
main();
