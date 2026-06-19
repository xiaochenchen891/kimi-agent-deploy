import "../api/lib/env";
import { callTushare } from "../api/lib/tushare";

async function main() {
  try {
    const daily = await callTushare(
      "daily",
      { ts_code: "000001.SZ", start_date: "20240501", end_date: "20240619" },
      "trade_date,open,high,low,close,vol"
    );
    console.log("daily items count:", daily.data?.items?.length ?? 0);
    console.log("first:", daily.data?.items?.[0]);
    console.log("last:", daily.data?.items?.[daily.data.items.length - 1]);
  } catch (e: any) {
    console.error("Tushare daily 失败:", e.message);
  }

  try {
    const tradeCal = await callTushare(
      "trade_cal",
      { exchange: "SSE", start_date: "20240601", end_date: "20240619", is_open: "1" },
      "cal_date,is_open"
    );
    console.log("trade_cal items:", tradeCal.data?.items?.slice(0, 5));
  } catch (e: any) {
    console.error("Tushare trade_cal 失败:", e.message);
  }
}

main();
