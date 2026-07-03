import "dotenv/config";
import { callTushare } from "../api/lib/tushare";
import { getTradeCalendar } from "../api/lib/trade-calendar";
import { getCachedMarketDaily, setCachedMarketDaily } from "../api/lib/momentum-pullback/cache";

const DAILY_FIELDS = "ts_code,trade_date,open,high,low,close,vol,amount";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const startDate = process.argv[2] || "20230101";
  const endDate = process.argv[3] || "20231231";

  const todayBeijing = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const startObj = new Date(`${startDate.slice(0, 4)}-${startDate.slice(4, 6)}-${startDate.slice(6, 8)}T00:00:00`);
  const diffDays = Math.ceil((Date.now() - startObj.getTime()) / (24 * 60 * 60 * 1000));
  const allDates = await getTradeCalendar(Math.max(90, diffDays + 30));
  const dates = allDates.filter((d) => d >= startDate && d <= endDate && d <= todayBeijing).sort();

  console.log(`计划获取 ${dates.length} 个交易日，区间 ${startDate} ~ ${endDate}`);

  let fetched = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    if (getCachedMarketDaily(date) !== undefined) {
      skipped++;
      continue;
    }

    try {
      const res = await callTushare("daily", { trade_date: date }, DAILY_FIELDS);
      const items = res.data?.items || [];
      setCachedMarketDaily(date, items);
      fetched++;
      if (fetched % 10 === 0) {
        console.log(`[${date}] 已获取 ${fetched}，跳过 ${skipped}，失败 ${failed} / ${dates.length}`);
      }
    } catch (e: any) {
      failed++;
      console.warn(`[${date}] 获取失败:`, e.message);
      if (e.message?.includes("积分")) {
        console.error("积分不足，停止获取");
        break;
      }
    }

    // 控制频率：约 300 次/分钟，低于 500 次/分钟上限
    await sleep(200);
  }

  console.log(`完成：获取 ${fetched}，跳过 ${skipped}，失败 ${failed}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
