import "../api/lib/env";
import { callTushare } from "../api/lib/tushare";
import * as fs from "fs";

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  amount: number;
}

interface Pivot {
  index: number;
  date: string;
  price: number;
  type: "peak" | "trough" | "start" | "end";
}

interface Trend {
  direction: "up" | "down";
  startDate: string;
  endDate: string;
  startIndex: number;
  endIndex: number;
  startPrice: number;
  endPrice: number;
  returnPct: number;
  tradingDays: number;
  calendarDays: number;
  avgVol: number;
  maxDrawdownPct: number; // within trend, relative to trend high
  maxRunupPct: number;    // within trend, relative to trend low
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function parseTushareDate(s: string): Date {
  return new Date(
    `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00`
  );
}

function calendarDaysBetween(a: string, b: string): number {
  return Math.round(
    (parseTushareDate(b).getTime() - parseTushareDate(a).getTime()) / 86400000
  );
}

async function fetchDaily(tsCode: string, start: string, end: string): Promise<Bar[]> {
  const res = await callTushare(
    "daily",
    { ts_code: tsCode, start_date: start, end_date: end },
    "trade_date,open,high,low,close,vol,amount"
  );
  const items = res.data?.items || [];
  const bars: Bar[] = items
    .map((it: any[]) => ({
      date: String(it[0]),
      open: Number(it[1]),
      high: Number(it[2]),
      low: Number(it[3]),
      close: Number(it[4]),
      vol: Number(it[5]),
      amount: Number(it[6]),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return bars;
}

function zigzag(bars: Bar[], threshold: number): { pivots: Pivot[]; trends: Trend[] } {
  const n = bars.length;
  if (n === 0) return { pivots: [], trends: [] };

  const pivots: Pivot[] = [{ index: 0, date: bars[0].date, price: bars[0].close, type: "start" }];
  let direction: 0 | 1 | -1 = 0;
  let extremeIdx = 0;
  let extremePrice = bars[0].close;

  for (let i = 1; i < n; i++) {
    const close = bars[i].close;
    if (direction === 0) {
      const moveFromStart = (close - bars[0].close) / bars[0].close;
      if (moveFromStart >= threshold) {
        direction = 1;
        extremeIdx = i;
        extremePrice = close;
      } else if (moveFromStart <= -threshold) {
        direction = -1;
        extremeIdx = i;
        extremePrice = close;
      }
      continue;
    }

    if (direction === 1) {
      if (close > extremePrice) {
        extremePrice = close;
        extremeIdx = i;
      }
      const retrace = (extremePrice - close) / extremePrice;
      if (retrace >= threshold) {
        pivots.push({ index: extremeIdx, date: bars[extremeIdx].date, price: extremePrice, type: "peak" });
        direction = -1;
        extremeIdx = i;
        extremePrice = close;
      }
    } else {
      if (close < extremePrice) {
        extremePrice = close;
        extremeIdx = i;
      }
      const rebound = (close - extremePrice) / Math.abs(extremePrice);
      if (rebound >= threshold) {
        pivots.push({ index: extremeIdx, date: bars[extremeIdx].date, price: extremePrice, type: "trough" });
        direction = 1;
        extremeIdx = i;
        extremePrice = close;
      }
    }
  }

  // 收尾：把最后一个点作为终点
  pivots.push({ index: n - 1, date: bars[n - 1].date, price: bars[n - 1].close, type: "end" });

  const trends: Trend[] = [];
  for (let i = 0; i < pivots.length - 1; i++) {
    const p0 = pivots[i];
    const p1 = pivots[i + 1];
    const startIdx = Math.min(p0.index, p1.index);
    const endIdx = Math.max(p0.index, p1.index);
    const isUp = p1.price >= p0.price;
    const dir: "up" | "down" = isUp ? "up" : "down";

    let maxDrawdown = 0;
    let maxRunup = 0;
    let runningHigh = bars[startIdx].close;
    let runningLow = bars[startIdx].close;
    let totalVol = 0;
    for (let j = startIdx; j <= endIdx; j++) {
      const b = bars[j];
      runningHigh = Math.max(runningHigh, b.high);
      runningLow = Math.min(runningLow, b.low);
      totalVol += b.vol;
      // 趋势内的回撤/反弹：以上涨趋势为例，回撤 = (阶段高点 - 当前low)/阶段高点
      if (dir === "up") {
        const dd = (runningHigh - b.low) / runningHigh;
        if (dd > maxDrawdown) maxDrawdown = dd;
      } else {
        const ru = (b.high - runningLow) / runningLow;
        if (ru > maxRunup) maxRunup = ru;
      }
    }

    trends.push({
      direction: dir,
      startDate: bars[startIdx].date,
      endDate: bars[endIdx].date,
      startIndex: startIdx,
      endIndex: endIdx,
      startPrice: bars[startIdx].close,
      endPrice: bars[endIdx].close,
      returnPct: (p1.price - p0.price) / p0.price * 100,
      tradingDays: endIdx - startIdx,
      calendarDays: calendarDaysBetween(bars[startIdx].date, bars[endIdx].date),
      avgVol: totalVol / (endIdx - startIdx + 1),
      maxDrawdownPct: dir === "up" ? maxDrawdown * 100 : 0,
      maxRunupPct: dir === "down" ? maxRunup * 100 : 0,
    });
  }

  return { pivots, trends };
}

function ma(values: number[], period: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      out.push(NaN);
      continue;
    }
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += values[j];
    out.push(sum / period);
  }
  return out;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const k = (sorted.length - 1) * p;
  const f = Math.floor(k);
  const c = Math.ceil(k);
  if (f === c) return sorted[f];
  return sorted[f] * (c - k) + sorted[c] * (k - f);
}

function bucketDurations(trends: Trend[]) {
  const bins = [
    { label: "≤10 天", count: 0, examples: [] as number[] },
    { label: "11-20 天", count: 0, examples: [] as number[] },
    { label: "21-40 天", count: 0, examples: [] as number[] },
    { label: "41-80 天", count: 0, examples: [] as number[] },
    { label: ">80 天", count: 0, examples: [] as number[] },
  ];
  for (const t of trends) {
    const d = t.tradingDays;
    if (d <= 10) bins[0].count++;
    else if (d <= 20) bins[1].count++;
    else if (d <= 40) bins[2].count++;
    else if (d <= 80) bins[3].count++;
    else bins[4].count++;
  }
  return bins;
}

function summarize(name: string, trends: Trend[], bars: Bar[], threshold: number) {
  const ups = trends.filter((t) => t.direction === "up");
  const downs = trends.filter((t) => t.direction === "down");
  const durations = trends.map((t) => t.tradingDays).sort((a, b) => a - b);
  const upReturns = ups.map((t) => t.returnPct).sort((a, b) => a - b);
  const downReturns = downs.map((t) => t.returnPct).sort((a, b) => a - b);

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  const lastBar = bars[bars.length - 1];
  const currentTrend = trends[trends.length - 1];
  const currentMAs = {
    ma20: ma(bars.map((b) => b.close), 20).at(-1),
    ma60: ma(bars.map((b) => b.close), 60).at(-1),
    ma120: ma(bars.map((b) => b.close), 120).at(-1),
  };

  const pivotPeaks = trends.filter((t) => t.direction === "up").map((t) => t.endPrice);
  const pivotTroughs = trends.filter((t) => t.direction === "down").map((t) => t.endPrice);

  // 判断高低点结构
  const hhhl =
    pivotPeaks.length >= 2 && pivotTroughs.length >= 2
      ? {
          higherHighs: pivotPeaks[pivotPeaks.length - 1] > pivotPeaks[pivotPeaks.length - 2],
          higherLows: pivotTroughs[pivotTroughs.length - 1] > pivotTroughs[pivotTroughs.length - 2],
        }
      : null;

  const lines: string[] = [];
  lines.push(`\n==================== 阈值 ${(threshold * 100).toFixed(0)}% ====================`);
  lines.push(`数据区间：${bars[0].date} ~ ${lastBar.date}，共 ${bars.length} 个交易日`);
  lines.push(`期间总涨跌：${((lastBar.close - bars[0].close) / bars[0].close * 100).toFixed(2)}%`);
  lines.push(`识别到的波段总数：${trends.length}（上涨 ${ups.length} 次，下跌 ${downs.length} 次）`);
  lines.push(`\n--- 持续时间统计 ---`);
  lines.push(`全部波段平均：${avg(durations).toFixed(1)} 个交易日 | 中位数：${percentile(durations, 0.5)} 天`);
  lines.push(`上涨波段平均：${avg(ups.map((t) => t.tradingDays)).toFixed(1)} 天 | 下跌波段平均：${avg(downs.map((t) => t.tradingDays)).toFixed(1)} 天`);
  lines.push(`最长上涨：${Math.max(...ups.map((t) => t.tradingDays), 0)} 天 | 最长下跌：${Math.max(...downs.map((t) => t.tradingDays), 0)} 天`);
  lines.push(`最短上涨：${Math.min(...ups.map((t) => t.tradingDays), Infinity)} 天 | 最短下跌：${Math.min(...downs.map((t) => t.tradingDays), Infinity)} 天`);

  lines.push(`\n--- 涨跌幅统计 ---`);
  lines.push(`上涨平均涨幅：${avg(upReturns).toFixed(2)}% | 中位数：${percentile(upReturns, 0.5).toFixed(2)}%`);
  lines.push(`下跌平均跌幅：${avg(downReturns).toFixed(2)}% | 中位数：${percentile(downReturns, 0.5).toFixed(2)}%`);
  lines.push(`最大单次涨幅：${Math.max(...upReturns, 0).toFixed(2)}% | 最大单次跌幅：${Math.min(...downReturns, 0).toFixed(2)}%`);

  lines.push(`\n--- 波段内波动 ---`);
  lines.push(`上涨趋势中平均最大回撤：${avg(ups.map((t) => t.maxDrawdownPct)).toFixed(2)}%`);
  lines.push(`下跌趋势中平均最大反弹：${avg(downs.map((t) => t.maxRunupPct)).toFixed(2)}%`);

  lines.push(`\n--- 成交量对比 ---`);
  lines.push(`上涨波段平均成交量：${(avg(ups.map((t) => t.avgVol)) / 10000).toFixed(2)} 万手`);
  lines.push(`下跌波段平均成交量：${(avg(downs.map((t) => t.avgVol)) / 10000).toFixed(2)} 万手`);

  lines.push(`\n--- 持续天数分布 ---`);
  for (const b of bucketDurations(trends)) {
    lines.push(`${b.label}: ${b.count} 次`);
  }

  lines.push(`\n--- 当前状态 ---`);
  lines.push(`最新价：${lastBar.close.toFixed(2)} (${lastBar.date})`);
  lines.push(`当前波段：${currentTrend.direction === "up" ? "上涨" : "下跌"}，已持续 ${currentTrend.tradingDays} 个交易日`);
  lines.push(`当前波段起点：${currentTrend.startDate} ${currentTrend.startPrice.toFixed(2)} -> 现在 ${lastBar.close.toFixed(2)}，幅度 ${currentTrend.returnPct.toFixed(2)}%`);
  if (!Number.isNaN(currentMAs.ma20!)) lines.push(`MA20=${currentMAs.ma20!.toFixed(2)} MA60=${currentMAs.ma60!.toFixed(2)} MA120=${currentMAs.ma120!.toFixed(2)}`);
  if (hhhl) {
    lines.push(`最近两个高点：${hhhl.higherHighs ? "抬高（HH）" : "降低（LH）"} | 最近两个低点：${hhhl.higherLows ? "抬高（HL）" : "降低（LL）"}`);
  }

  lines.push(`\n--- 波段明细 ---`);
  lines.push(`方向 | 起点日期 | 终点日期 | 交易日 | 幅度% | 起点价 | 终点价 | 波段内最大反向波动%`);
  for (const t of trends) {
    const reverse = t.direction === "up" ? t.maxDrawdownPct.toFixed(2) : t.maxRunupPct.toFixed(2);
    lines.push(
      `${t.direction === "up" ? "上涨" : "下跌"} | ${t.startDate} | ${t.endDate} | ${t.tradingDays.toString().padStart(3)} | ${t.returnPct.toFixed(2).padStart(7)} | ${t.startPrice.toFixed(2)} | ${t.endPrice.toFixed(2)} | ${reverse}`
    );
  }

  return lines.join("\n");
}

async function main() {
  const tsCode = "002460.SZ";
  const name = "赣锋锂业";
  const end = fmtDate(new Date());
  const start = fmtDate(new Date(Date.now() - 365 * 2 * 86400000));
  console.log(`正在获取 ${name}(${tsCode}) ${start} ~ ${end} 的日线数据...`);

  const bars = await fetchDaily(tsCode, start, end);
  if (bars.length === 0) {
    console.error("未获取到数据");
    return;
  }
  console.log(`获取到 ${bars.length} 条日线，最新 ${bars[bars.length - 1].date} 收盘价 ${bars[bars.length - 1].close}`);

  const thresholds = [0.1, 0.15, 0.2];
  let report = `# 赣锋锂业（002460.SZ）近两年趋势研究报告\n`;
  report += `生成时间：${new Date().toISOString()}\n`;
  report += `\n研究目标：通过 ZigZag 算法识别显著波段（以收盘价为基准，反向波动达到阈值即视为趋势转折），统计上涨/下跌次数、周期、幅度、成交量与结构特征，辅助判断趋势方向。\n`;

  for (const th of thresholds) {
    const { trends } = zigzag(bars, th);
    report += summarize(name, trends, bars, th);
  }

  report += `\n\n==================== 总结与判断参考 ====================\n`;
  report += `1. 波段数量随阈值增大而减少：阈值越小越敏感（短线噪音多），阈值越大越反映中级趋势。\n`;
  report += `2. 若当前处于上涨波段，且高点/低点均在抬高（HH+HL），说明趋势结构偏多；反之偏空。\n`;
  report += `3. 当价格上涨但成交量萎缩，或下跌放量，往往预示当前波段动能减弱，需警惕反转。\n`;
  report += `4. 若最新价位于 MA20/MA60/MA120 之上且均线多头排列，方向偏上；反之偏下。\n`;

  const outPath = "scripts/gfzy-trend-research-report.txt";
  fs.writeFileSync(outPath, report, "utf-8");
  console.log(report);
  console.log(`\n报告已保存到 ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
