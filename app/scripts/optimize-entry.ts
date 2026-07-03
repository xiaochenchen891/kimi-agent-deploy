/**
 * 网格搜索最优突破买入参数（胜率 / 收益）。
 */
import "dotenv/config";
import { readFileSync, existsSync, writeFileSync, readdirSync } from "fs";
import { join } from "path";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import { fetchStockBasicMaps } from "../api/lib/momentum-pullback/fetcher";
import type { MarketBar, ScreenerConfig } from "../api/lib/momentum-pullback/types";

const CACHE_DIR = join(process.cwd(), ".cache", "tushare_market_long");
const BASIC_CACHE = join(process.cwd(), ".cache", "stock_basic.json");

function loadMarketData(startDate: string, endDate: string) {
  const map = new Map<string, MarketBar[]>();
  for (const file of readdirSync(CACHE_DIR).filter((f) => f.endsWith(".json"))) {
    const date = file.replace(".json", "");
    if (date < startDate || date > endDate) continue;
    const items = JSON.parse(readFileSync(join(CACHE_DIR, file), "utf-8")) as any[];
    if (!Array.isArray(items) || items.length === 0) continue;
    for (const it of items) {
      const bar: MarketBar = {
        ticker: String(it.ts_code),
        date: String(it.trade_date),
        open: Number(it.open),
        high: Number(it.high),
        low: Number(it.low),
        close: Number(it.close),
        vol: Number(it.vol),
        amount: Number(it.amount),
      };
      if (!map.has(bar.ticker)) map.set(bar.ticker, []);
      map.get(bar.ticker)!.push(bar);
    }
  }
  for (const [ticker, bars] of map) {
    bars.sort((a, b) => a.date.localeCompare(b.date));
    map.set(ticker, bars.filter((b, i, arr) => i === 0 || b.date !== arr[i - 1].date));
  }
  return map;
}

async function loadBasicMaps() {
  if (existsSync(BASIC_CACHE)) {
    const raw = JSON.parse(readFileSync(BASIC_CACHE, "utf-8"));
    return { names: new Map(raw.names), industries: new Map(raw.industries) };
  }
  const maps = await fetchStockBasicMaps();
  writeFileSync(
    BASIC_CACHE,
    JSON.stringify({ names: Array.from(maps.names.entries()), industries: Array.from(maps.industries.entries()) }),
  );
  return maps;
}

const baseCfg: ScreenerConfig = {
  tradeDate: "20240101",
  universeSize: 300,
  topCount: 10,
  minSlopeAngle: 40,
  lookbackDays: 20,
  minVolumeExpansion: 1.2,
  minBodySize: 2,
  min10DayReturn: 18,
  max10DayReturn: 80,
  minTrendScore: 60,
  stopLossPct: -3,
  takeProfitPct: 0,
  entryMode: "close",
  weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
  backtestDays: 240,
};

function stats(rets: number[]) {
  if (rets.length === 0) return { count: 0, winRate: 0, avg: 0, maxDd: 0 };
  const wins = rets.filter((r) => r > 0).length;
  return { count: rets.length, winRate: (wins / rets.length) * 100, avg: rets.reduce((a, b) => a + b, 0) / rets.length, maxDd: Math.min(...rets) };
}

async function main() {
  const startDate = "20250101";
  const endDate = "20250630";
  const allBars = loadMarketData(startDate, endDate);
  const { names, industries } = await loadBasicMaps();
  const tradeDates = Array.from(new Set(Array.from(allBars.values()).flatMap((b) => b.map((x) => x.date))))
    .filter((d) => d >= startDate && d <= endDate)
    .sort();

  console.log("dates", tradeDates.length, "tickers", allBars.size);

  // 先拿 close 买入信号集合
  const signals = runWalkForward(allBars, names, industries, baseCfg, tradeDates).signals;
  console.log("signals", signals.length);

  // 为每个信号准备 T 日 bar 和不同 lookback 的前高
  const enriched = signals
    .map((s) => {
      const bars = allBars.get(s.ticker);
      if (!bars) return null;
      const idx = bars.findIndex((b) => b.date === s.date);
      if (idx < 1) return null;
      return { s, bars, idx, tBar: bars[idx] };
    })
    .filter(Boolean) as { s: any; bars: MarketBar[]; idx: number; tBar: MarketBar }[];

  const results: { lookback: number; mult: number; gapOnly: boolean; count: number; winRate: number; avg: number; maxDd: number }[] = [];
  const lookbacks = [5, 10, 15, 20, 30, 40, 60];
  const mults = [1.0, 1.001, 1.005, 1.01, 1.02];
  const gapOnlyOptions = [false, true];

  for (const lookback of lookbacks) {
    for (const mult of mults) {
      for (const gapOnly of gapOnlyOptions) {
        const rets: number[] = [];
        for (const { s, bars, idx, tBar } of enriched) {
          const priorHigh = Math.max(...bars.slice(Math.max(0, idx - lookback), idx).map((b) => b.high));
          const isGap = tBar.open > priorHigh;
          if (gapOnly && !isGap) continue;
          const entry = Math.max(tBar.open, priorHigh * mult);
          // 如果 entry 高于 T 最高价，说明当天没触发，跳过
          if (entry > tBar.high + 1e-6) continue;
          const rawRet = ((s.nextClose - entry) / entry) * 100;
          const ret = rawRet < baseCfg.stopLossPct ? baseCfg.stopLossPct : rawRet;
          rets.push(ret);
        }
        const st = stats(rets);
        results.push({ lookback, mult, gapOnly, ...st });
      }
    }
  }

  // 按不同目标排序
  console.log("\n=== 按平均收益排序 Top 10 ===");
  results
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 10)
    .forEach((r) => console.log(r));

  console.log("\n=== 按胜率排序 Top 10 ===");
  results
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, 10)
    .forEach((r) => console.log(r));

  // 输出 CSV
  const header = "lookback,mult,gapOnly,count,winRate,avg,maxDd";
  const lines = results.map((r) => `${r.lookback},${r.mult},${r.gapOnly},${r.count},${r.winRate.toFixed(2)},${r.avg.toFixed(2)},${r.maxDd.toFixed(2)}`);
  const out = "/tmp/entry_optimization.csv";
  writeFileSync(out, [header, ...lines].join("\n"));
  console.log("\nsaved", out);
}

main().catch((e) => { console.error(e); process.exit(1); });
