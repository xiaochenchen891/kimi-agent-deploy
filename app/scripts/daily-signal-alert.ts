import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, fetchStockBasicMaps, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { screenCandidates } from "../api/lib/momentum-pullback/screener";
import { sendEmail } from "../api/lib/email";
import type { ScreenerConfig } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = path.resolve(".cache/tushare/market");

function readStockBasicMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = new Map<string, string>();
  const industries = new Map<string, string>();
  for (const [ticker, name] of raw.names || []) names.set(String(ticker), String(name));
  for (const [ticker, industry] of raw.industries || []) industries.set(String(ticker), String(industry));
  return { names, industries };
}

function getCachedTradeDates(endDate: string, count: number): string[] {
  const all = fs
    .readdirSync(CACHE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""))
    .filter((d) => d <= endDate)
    .sort();
  return all.slice(-count);
}

function fmtDate(d: Date) {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

async function main() {
  const alertEmail = process.env.ALERT_EMAIL;
  const today = process.argv[2] || fmtDate(new Date());

  // 取最近 40 个交易日（含今天），保证指标计算有足够历史
  const fetchDates = getCachedTradeDates(today, 40);
  if (fetchDates.length === 0) {
    console.log(`[daily-alert] ${today} 无缓存行情数据`);
    return;
  }
  const tradeDate = fetchDates[fetchDates.length - 1];

  const marketBars = await fetchMarketDailyHistory(fetchDates, 5);
  const { names, industries } = readStockBasicMaps();

  const cfg: ScreenerConfig = {
    tradeDate,
    universeSize: 300,
    topCount: 10,
    minSlopeAngle: 40,
    lookbackDays: 20,
    minVolumeExpansion: 1.5,
    minBodySize: 2,
    min10DayReturn: 30,
    max10DayReturn: 80,
    minTrendScore: 60,
    minTotalScore: 75,
    minIndustryRankPct: 40,
    minMarketAdvancerRatio: 0.35,
    stopLossPct: -5,
    takeProfitPct: 0,
    weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    backtestDays: 35,
    entryMode: "breakout",
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
    excludeSt: true,
    minPrice: 5,
    excludeLimitUp: false,
    exitMode: "nextOpen",
    minCloseToHighRatio: 0.999,
  } as ScreenerConfig;

  const breadth = computeMarketBreadth(marketBars, [tradeDate]).get(tradeDate);
  const result = screenCandidates(marketBars, names, industries, cfg, breadth);

  if (result.candidates.length === 0) {
    console.log(`[daily-alert] ${tradeDate} 无突破信号`);
    return;
  }

  const lines = result.candidates.map(
    (c, i) =>
      `${i + 1}. ${c.name} ${c.ticker}（${c.industry}）买入参考价 ${c.entryPrice.toFixed(2)}，总分 ${c.totalScore.toFixed(1)}，10日涨幅 ${c.return10d.toFixed(1)}%，量能比 ${c.volumeExpansion.toFixed(2)}，趋势/突破/量能/行业 ${c.scores.trend}/${c.scores.breakout}/${c.scores.volume}/${c.scores.sector ?? "-"}，历史胜率 ${c.backtest.winRateOpen.toFixed(1)}%，历史均收益 ${c.backtest.avgReturnOpen.toFixed(2)}%`,
  );

  const subject = `【突破新高】${tradeDate} 选出 ${result.candidates.length} 只信号`;
  const text = `${subject}\n\n${lines.join("\n")}\n\n明日开盘若价格 ≥ 买入参考价即可关注，T+1 开盘退出。`;

  console.log(text);

  if (alertEmail) {
    try {
      await sendEmail(alertEmail, subject, text);
      console.log(`[daily-alert] 邮件已发送至 ${alertEmail}`);
    } catch (e: any) {
      console.error("[daily-alert] 邮件发送失败:", e.message);
    }
  } else {
    console.log("[daily-alert] 未配置 ALERT_EMAIL，仅打印到控制台");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
