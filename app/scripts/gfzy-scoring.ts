import "../api/lib/env";
import { callTushare } from "../api/lib/tushare";
import { analyzeTechnical, type TechnicalInput, type WarningItem } from "../api/lib/analyzers/technical";
import { analyzeSentiment, type MarketContext } from "../api/lib/analyzers/sentiment";
import {
  calcMA,
  calcRSI,
  calcEMA,
  detectMACDCross,
  detectKDJCross,
  calcDMI,
  calcOBV,
  calcBBPos,
  calcVolRatio,
} from "../src/lib/indicators";

const API_BASE = process.env.API_BASE || "http://localhost:3000/api/trpc";
const TS_CODE = "002460.SZ";
const NAME = "赣锋锂业";

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  amount: number;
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
  avgVol: number;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function parseTushareDate(s: string): Date {
  return new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00`);
}

async function fetchDaily(tsCode: string, start: string, end: string): Promise<Bar[]> {
  const res = await callTushare(
    "daily",
    { ts_code: tsCode, start_date: start, end_date: end },
    "trade_date,open,high,low,close,vol,amount"
  );
  return (res.data?.items || [])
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
}

function zigzag(bars: Bar[], threshold: number): Trend[] {
  const n = bars.length;
  if (n === 0) return [];

  const pivots: { index: number; price: number }[] = [{ index: 0, price: bars[0].close }];
  let direction: 0 | 1 | -1 = 0;
  let extremeIdx = 0;
  let extremePrice = bars[0].close;

  for (let i = 1; i < n; i++) {
    const close = bars[i].close;
    if (direction === 0) {
      const move = (close - bars[0].close) / bars[0].close;
      if (move >= threshold) {
        direction = 1;
        extremeIdx = i;
        extremePrice = close;
      } else if (move <= -threshold) {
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
      if ((extremePrice - close) / extremePrice >= threshold) {
        pivots.push({ index: extremeIdx, price: extremePrice });
        direction = -1;
        extremeIdx = i;
        extremePrice = close;
      }
    } else {
      if (close < extremePrice) {
        extremePrice = close;
        extremeIdx = i;
      }
      if ((close - extremePrice) / Math.abs(extremePrice) >= threshold) {
        pivots.push({ index: extremeIdx, price: extremePrice });
        direction = 1;
        extremeIdx = i;
        extremePrice = close;
      }
    }
  }
  pivots.push({ index: n - 1, price: bars[n - 1].close });

  const trends: Trend[] = [];
  for (let i = 0; i < pivots.length - 1; i++) {
    const p0 = pivots[i];
    const p1 = pivots[i + 1];
    const startIdx = Math.min(p0.index, p1.index);
    const endIdx = Math.max(p0.index, p1.index);
    const dir: "up" | "down" = p1.price >= p0.price ? "up" : "down";
    let totalVol = 0;
    for (let j = startIdx; j <= endIdx; j++) totalVol += bars[j].vol;
    trends.push({
      direction: dir,
      startDate: bars[startIdx].date,
      endDate: bars[endIdx].date,
      startIndex: startIdx,
      endIndex: endIdx,
      startPrice: bars[startIdx].close,
      endPrice: bars[endIdx].close,
      returnPct: ((p1.price - p0.price) / p0.price) * 100,
      tradingDays: endIdx - startIdx,
      avgVol: totalVol / (endIdx - startIdx + 1),
    });
  }
  return trends;
}

function calcMACDSeries(prices: number[]) {
  const e12 = calcEMA(prices, 12);
  const e26 = calcEMA(prices, 26);
  const dif = e12.map((v, i) => v - e26[i]);
  const dea = calcEMA(dif, 9);
  const hist = dif.map((v, i) => v - dea[i]);
  return { dif, dea, hist };
}

function calcKDJSeries(closes: number[], highs: number[], lows: number[], n = 9, m1 = 3, m2 = 3) {
  const kArr: number[] = [];
  const dArr: number[] = [];
  const jArr: number[] = [];
  let k = 50;
  let d = 50;
  for (let i = 0; i < closes.length; i++) {
    if (i < n - 1) {
      kArr.push(50);
      dArr.push(50);
      jArr.push(50);
      continue;
    }
    const highN = Math.max(...highs.slice(i - n + 1, i + 1));
    const lowN = Math.min(...lows.slice(i - n + 1, i + 1));
    const rsv = highN === lowN ? 0 : ((closes[i] - lowN) / (highN - lowN)) * 100;
    k = (k * (m1 - 1) + rsv) / m1;
    d = (d * (m2 - 1) + k) / m2;
    const j = 3 * k - 2 * d;
    kArr.push(k);
    dArr.push(d);
    jArr.push(j);
  }
  return { kArr, dArr, jArr };
}

function avg(arr: number[]) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function computeTechTrendScore(bars: Bar[], trends: Trend[]): { score: number; details: Record<string, number | string> } {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const ma60 = calcMA(closes, 60);
  const ma120 = calcMA(closes, 120);
  const close = closes[n - 1];

  // 1. 均线结构分 (40%)
  let maScore = 50;
  if (ma5 > ma10 && ma10 > ma20) maScore = 80;
  else if (ma5 < ma10 && ma10 < ma20) maScore = 20;
  // 加入中长期均线位置修正
  if (close > ma120 && ma60 > ma120) maScore += 10;
  else if (close < ma120 && ma60 < ma120) maScore -= 10;
  maScore = Math.max(0, Math.min(100, maScore));

  // 2. ZigZag 当前波段分 (30%)
  const cur = trends[trends.length - 1];
  const avgAbsReturn = avg(trends.map((t) => Math.abs(t.returnPct)));
  const sign = cur.direction === "up" ? 1 : -1;
  const zzScore = Math.max(0, Math.min(100, 50 + sign * Math.min(40, (Math.abs(cur.returnPct) / avgAbsReturn) * 40)));

  // 3. 周期/幅度疲劳分 (20%)：下跌越充分越偏多头，上涨越充分越偏空头
  const sameDir = trends.filter((t) => t.direction === cur.direction && t !== cur);
  const avgDuration = sameDir.length ? avg(sameDir.map((t) => t.tradingDays)) : 20;
  const avgAmp = sameDir.length ? avg(sameDir.map((t) => Math.abs(t.returnPct))) : 20;
  const durRatio = avgDuration > 0 ? cur.tradingDays / avgDuration : 0;
  const ampRatio = avgAmp > 0 ? Math.abs(cur.returnPct) / avgAmp : 0;
  const exhaustion = Math.min(1, (durRatio + ampRatio) / 2);
  const cycleScore = cur.direction === "down" ? 50 + 50 * exhaustion : 50 - 50 * exhaustion;

  // 4. 成交量确认分 (10%)
  const avgDirVol = sameDir.length ? avg(sameDir.map((t) => t.avgVol)) : cur.avgVol;
  let volScore = 50;
  if (cur.avgVol > avgDirVol * 1.2) volScore = cur.direction === "up" ? 75 : 25;
  else if (cur.avgVol < avgDirVol * 0.8) volScore = cur.direction === "up" ? 40 : 60;
  else volScore = cur.direction === "up" ? 60 : 40;

  const score = Math.round(maScore * 0.4 + zzScore * 0.3 + cycleScore * 0.2 + volScore * 0.1);
  return {
    score,
    details: {
      maScore: Math.round(maScore),
      zzScore: Math.round(zzScore),
      cycleScore: Math.round(cycleScore),
      volScore: Math.round(volScore),
      currentTrend: cur.direction === "up" ? "上涨" : "下跌",
      currentTrendDays: cur.tradingDays,
      currentTrendReturnPct: Number(cur.returnPct.toFixed(2)),
      ma5: Number(ma5.toFixed(2)),
      ma10: Number(ma10.toFixed(2)),
      ma20: Number(ma20.toFixed(2)),
      ma60: Number(ma60.toFixed(2)),
      ma120: Number(ma120.toFixed(2)),
    },
  };
}

async function trpcQuery<T = any>(procedure: string, input: Record<string, any>): Promise<T> {
  const inputJson = encodeURIComponent(JSON.stringify({ json: input }));
  const url = `${API_BASE}/${procedure}?input=${inputJson}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${procedure} HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`${procedure}: ${JSON.stringify(body.error)}`);
  return body.result?.data?.json as T;
}

async function main() {
  const end = fmtDate(new Date());
  const start = fmtDate(new Date(Date.now() - 365 * 2 * 86400000));
  console.log(`获取 ${NAME}(${TS_CODE}) 日线 ${start} ~ ${end}...`);
  const bars = await fetchDaily(TS_CODE, start, end);
  if (bars.length < 60) throw new Error(`数据不足: ${bars.length}`);
  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const volumes = bars.map((b) => b.vol);
  const close = closes[closes.length - 1];

  // 计算项目已有技术指标
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const rsi = calcRSI(closes)!;
  const { dif, dea, hist } = calcMACDSeries(closes);
  const macd = dif[dif.length - 1];
  const macdDea = dea[dea.length - 1];
  const macdHist = hist[hist.length - 1];
  const macdCross = detectMACDCross(dif, dea);
  const { kArr, dArr, jArr } = calcKDJSeries(closes, highs, lows);
  const kdjK = kArr[kArr.length - 1];
  const kdjD = dArr[dArr.length - 1];
  const kdjJ = jArr[jArr.length - 1];
  const kdjCross = detectKDJCross(kArr, dArr);
  const { obv, obvMa5 } = calcOBV(closes, volumes)!;
  const { pdi, mdi, adx } = calcDMI(highs, lows, closes)!;
  const bbPos = calcBBPos(closes)!;
  const volRatio = calcVolRatio(volumes)!;
  const ret1d = ((close - closes[closes.length - 2]) / closes[closes.length - 2]) * 100;
  const ret5d = ((close - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;
  const bias5 = ((close - ma5) / ma5) * 100;

  const techInput: TechnicalInput = {
    prices: closes,
    volumes,
    close,
    ticker: TS_CODE,
    rsi,
    macd,
    macdDea,
    macdHist,
    macdCross,
    kdjK,
    kdjD,
    kdjJ,
    kdjCross,
    obv,
    obvMa5,
    pdi,
    mdi,
    adx,
    ma5,
    ma10,
    ma20,
    volRatio,
    ret1d,
    ret5d,
    bbPos,
    bias5,
    warnings: [] as WarningItem[],
  };
  const technical = analyzeTechnical(techInput);

  // 自定义趋势评分
  const zzThreshold = 0.15;
  const trends = zigzag(bars, zzThreshold);
  const trendScoreObj = computeTechTrendScore(bars, trends);

  // 消息面
  const marketSentiment = await trpcQuery<any>("stock.getMarketSentiment", { ticker: TS_CODE });
  const marketContext: MarketContext = {
    topGainers: marketSentiment.topGainers,
    topLosers: marketSentiment.topLosers,
    focusSectors: marketSentiment.focusSectors,
    stockSectorContext: marketSentiment.stockSectorContext,
    limitUpStats: marketSentiment.limitUpStats,
    ultraLimitUpList: marketSentiment.ultraLimitUpList,
    usStockConcepts: marketSentiment.usStockConcepts,
    upDownRatio: marketSentiment.upDownRatio,
    yesterdayLimitUpReturn: marketSentiment.yesterdayLimitUpReturn,
    yesterdayLimitUpCount: marketSentiment.yesterdayLimitUpCount,
    mainlineSectorStats: marketSentiment.mainlineSectorStats,
  };
  const sentiment = analyzeSentiment({ ticker: TS_CODE, name: NAME, marketContext });

  // 基本面
  const fundamentalRes = await trpcQuery<{ analysis: { score: number; growthScore: number; qualityScore: number; valueScore: number; evidence: string[] } }>(
    "fundamental.getFundamental",
    { ticker: TS_CODE }
  );
  const fundamental = fundamentalRes.analysis;

  // 综合打分
  const weights = {
    balanced: { technical: 0.45, sentiment: 0.25, fundamental: 0.30 },
    technical: { technical: 0.60, sentiment: 0.25, fundamental: 0.15 },
    value: { technical: 0.30, sentiment: 0.20, fundamental: 0.50 },
  };
  const composites = {
    balanced: Math.round(trendScoreObj.score * weights.balanced.technical + sentiment.score * weights.balanced.sentiment + fundamental.score * weights.balanced.fundamental),
    technical: Math.round(trendScoreObj.score * weights.technical.technical + sentiment.score * weights.technical.sentiment + fundamental.score * weights.technical.fundamental),
    value: Math.round(trendScoreObj.score * weights.value.technical + sentiment.score * weights.value.sentiment + fundamental.score * weights.value.fundamental),
  };

  const trendDirection = trendScoreObj.score >= 60 ? "上升趋势" : trendScoreObj.score <= 40 ? "下降趋势" : "震荡/无明显趋势";

  console.log("\n========== 赣锋锂业（002460.SZ）综合评分 ==========");
  console.log(`最新价: ${close.toFixed(2)} (${bars[bars.length - 1].date})`);
  console.log(`\n【技术面（项目内置）】`);
  console.log(`  技术面评分: ${technical.score}/100, 趋势: ${technical.trend}`);
  console.log(`  明细: ${technical.evidence.slice(0, 4).join("\n         ")}`);

  console.log(`\n【技术面（趋势研究法）】`);
  console.log(`  趋势方向值: ${trendScoreObj.score}/100 → ${trendDirection}`);
  console.log(`  分解: MA结构=${trendScoreObj.details.maScore}, 波段状态=${trendScoreObj.details.zzScore}, 周期疲劳=${trendScoreObj.details.cycleScore}, 量能确认=${trendScoreObj.details.volScore}`);
  console.log(`  当前波段: ${trendScoreObj.details.currentTrend}, 已持续 ${trendScoreObj.details.currentTrendDays} 天, 幅度 ${trendScoreObj.details.currentTrendReturnPct}%`);
  console.log(`  MA5/10/20/60/120: ${trendScoreObj.details.ma5}/${trendScoreObj.details.ma10}/${trendScoreObj.details.ma20}/${trendScoreObj.details.ma60}/${trendScoreObj.details.ma120}`);

  console.log(`\n【消息面/情绪面】`);
  console.log(`  情绪评分: ${sentiment.score}/100`);
  console.log(`  关键证据: ${sentiment.evidence.slice(0, 3).join("；")}`);

  console.log(`\n【基本面】`);
  console.log(`  基本面评分: ${fundamental.score}/100（成长${fundamental.growthScore} 盈利${fundamental.qualityScore} 财务安全${fundamental.valueScore}）`);
  console.log(`  证据: ${fundamental.evidence.slice(0, 3).join("；")}`);

  console.log(`\n【综合得分（使用趋势研究技术面）】`);
  console.log(`  均衡风格: ${composites.balanced}/100`);
  console.log(`  技术风格: ${composites.technical}/100`);
  console.log(`  价值风格: ${composites.value}/100`);

  // 判断标签
  const label = (score: number) => (score >= 70 ? "偏多/上升" : score >= 55 ? "震荡偏多" : score >= 45 ? "中性震荡" : score >= 30 ? "震荡偏空" : "偏空/下降");
  console.log(`\n【结论】以均衡风格为准: ${composites.balanced}/100 — ${label(composites.balanced)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
