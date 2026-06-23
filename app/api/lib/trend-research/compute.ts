/**
 * 趋势研究评分计算
 * 纯函数，不调用外部 API。
 */

import { calcMA } from "@/lib/indicators";
import { getTrendResearchConfig } from "@/lib/config/trend-research-config";
import type { Bar, HHHLResult, Pivot, PivotType, Trend, TrendDirection, TechTrendScoreDetails } from "./types";

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

export function computeMAs(closes: number[], periods: number[]): Record<number, number> {
  const result: Record<number, number> = {};
  for (const p of periods) {
    result[p] = calcMA(closes, p);
  }
  return result;
}

export function computeATR(bars: Bar[], period: number): number {
  if (bars.length < period + 1) return 0;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      b.high - b.low,
      Math.abs(b.high - prevClose),
      Math.abs(b.low - prevClose),
    );
    trs.push(tr);
  }
  // 简单移动平均 ATR
  return avg(trs.slice(-period));
}

export function zigzag(bars: Bar[], threshold: number): { pivots: Pivot[]; trends: Trend[] } {
  const n = bars.length;
  if (n === 0) return { pivots: [], trends: [] };

  const pivots: Pivot[] = [
    { index: 0, date: bars[0].date, price: bars[0].close, type: "trough" },
  ];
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
      if ((close - extremePrice) / Math.abs(extremePrice) >= threshold) {
        pivots.push({ index: extremeIdx, date: bars[extremeIdx].date, price: extremePrice, type: "trough" });
        direction = 1;
        extremeIdx = i;
        extremePrice = close;
      }
    }
  }

  // 收尾点作为当前未确认极值，类型与当前方向相反
  const lastType: PivotType = direction === 1 ? "peak" : direction === -1 ? "trough" : "trough";
  pivots.push({ index: n - 1, date: bars[n - 1].date, price: bars[n - 1].close, type: lastType });

  const trends: Trend[] = [];
  for (let i = 0; i < pivots.length - 1; i++) {
    const p0 = pivots[i];
    const p1 = pivots[i + 1];
    const startIdx = Math.min(p0.index, p1.index);
    const endIdx = Math.max(p0.index, p1.index);
    const dir: TrendDirection = p1.price >= p0.price ? "up" : "down";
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

  return { pivots, trends };
}

export function computeHHHL(pivots: Pivot[]): HHHLResult {
  const peaks = pivots.filter((p) => p.type === "peak").map((p) => p.price);
  const troughs = pivots.filter((p) => p.type === "trough").map((p) => p.price);
  const highStructure =
    peaks.length < 2 ? "unknown" : peaks[peaks.length - 1] > peaks[peaks.length - 2] ? "HH" : "LH";
  const lowStructure =
    troughs.length < 2 ? "unknown" : troughs[troughs.length - 1] > troughs[troughs.length - 2] ? "HL" : "LL";
  return { highStructure, lowStructure };
}

function computeMAScore(close: number, maValues: Record<number, number>): number {
  const ma5 = maValues[5] ?? close;
  const ma10 = maValues[10] ?? close;
  const ma20 = maValues[20] ?? close;
  const ma60 = maValues[60] ?? close;
  const ma120 = maValues[120] ?? close;

  let score = 50;
  if (ma5 > ma10 && ma10 > ma20) score = 80;
  else if (ma5 < ma10 && ma10 < ma20) score = 20;

  // 中长期均线位置修正
  if (close > ma120 && ma60 > ma120) score += 10;
  else if (close < ma120 && ma60 < ma120) score -= 10;

  return Math.max(0, Math.min(100, score));
}

function computeZigzagScore(currentTrend: Trend, historicalTrends: Trend[]): number {
  const others = historicalTrends.filter((t) => t !== currentTrend);
  const avgAbsReturn = others.length ? avg(others.map((t) => Math.abs(t.returnPct))) : 20;
  const sign = currentTrend.direction === "up" ? 1 : -1;
  return Math.max(0, Math.min(100, 50 + sign * Math.min(40, (Math.abs(currentTrend.returnPct) / avgAbsReturn) * 40)));
}

function computeCycleScore(currentTrend: Trend, historicalTrends: Trend[]): number {
  const sameDir = historicalTrends.filter((t) => t.direction === currentTrend.direction && t !== currentTrend);
  const avgDuration = sameDir.length ? avg(sameDir.map((t) => t.tradingDays)) : 20;
  const avgAmp = sameDir.length ? avg(sameDir.map((t) => Math.abs(t.returnPct))) : 20;
  const durRatio = avgDuration > 0 ? currentTrend.tradingDays / avgDuration : 0;
  const ampRatio = avgAmp > 0 ? Math.abs(currentTrend.returnPct) / avgAmp : 0;
  const exhaustion = Math.min(1, (durRatio + ampRatio) / 2);
  return currentTrend.direction === "down" ? 50 + 50 * exhaustion : 50 - 50 * exhaustion;
}

function computeVolumeScore(currentTrend: Trend, historicalTrends: Trend[]): number {
  const sameDir = historicalTrends.filter((t) => t.direction === currentTrend.direction && t !== currentTrend);
  const avgDirVol = sameDir.length ? avg(sameDir.map((t) => t.avgVol)) : currentTrend.avgVol;
  if (avgDirVol === 0) return 50;
  const ratio = currentTrend.avgVol / avgDirVol;
  if (currentTrend.direction === "up") {
    if (ratio > 1.2) return 75;
    if (ratio < 0.8) return 40;
    return 60;
  } else {
    if (ratio > 1.2) return 25;
    if (ratio < 0.8) return 60;
    return 40;
  }
}

function parseTushareDate(s: string): Date {
  return new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00`);
}

export function computeTechTrendScore(
  bars: Bar[],
  sectorPctChg: number | null | undefined,
): { score: number; details: TechTrendScoreDetails } {
  const cfg = getTrendResearchConfig();
  const closes = bars.map((b) => b.close);
  const maValues = computeMAs(closes, cfg.maPeriods);
  const close = closes[closes.length - 1];
  const lastBar = bars[bars.length - 1];

  const { pivots, trends } = zigzag(bars, cfg.zigzagThreshold);
  const currentTrend = trends[trends.length - 1];

  const maScore = computeMAScore(close, maValues);
  const zigzagScore = currentTrend ? computeZigzagScore(currentTrend, trends) : 50;
  const cycleScore = currentTrend ? computeCycleScore(currentTrend, trends) : 50;
  const volumeScore = currentTrend ? computeVolumeScore(currentTrend, trends) : 50;

  const score = Math.round(
    maScore * cfg.scoreWeights.maStructure +
      zigzagScore * cfg.scoreWeights.zigzagState +
      cycleScore * cfg.scoreWeights.cycleExhaustion +
      volumeScore * cfg.scoreWeights.volumeConfirm,
  );

  const hhhl = computeHHHL(pivots);
  const atr14 = computeATR(bars, cfg.atrPeriod);

  // 相对强弱：个股 1 日收益 - 板块当日涨跌幅（板块上下文只有当日数据）
  let relativeStrengthPct: number | null = null;
  if (bars.length >= 2 && sectorPctChg !== undefined && sectorPctChg !== null) {
    const prevClose = closes[closes.length - 2];
    const stockReturn = prevClose ? ((close - prevClose) / prevClose) * 100 : 0;
    relativeStrengthPct = stockReturn - sectorPctChg;
  }

  const dataFreshnessDays = Math.round(
    (new Date().getTime() - parseTushareDate(lastBar.date).getTime()) / 86400000,
  );

  return {
    score,
    details: {
      maScore: Math.round(maScore),
      zigzagScore: Math.round(zigzagScore),
      cycleScore: Math.round(cycleScore),
      volumeScore: Math.round(volumeScore),
      currentTrend: currentTrend?.direction ?? "down",
      currentTrendDays: currentTrend?.tradingDays ?? 0,
      currentTrendReturnPct: Number((currentTrend?.returnPct ?? 0).toFixed(2)),
      maValues: Object.fromEntries(
        Object.entries(maValues).map(([k, v]) => [Number(k), Number(v.toFixed(2))]),
      ),
      hhhl,
      atr14: Number(atr14.toFixed(2)),
      relativeStrengthPct: relativeStrengthPct !== null ? Number(relativeStrengthPct.toFixed(2)) : null,
      dataFreshnessDays,
    },
  };
}

export function computeCompositeScore(
  techScore: number,
  sentimentScore: number,
  fundamentalScore: number,
): number {
  const cfg = getTrendResearchConfig();
  return Math.round(
    techScore * cfg.compositeWeights.technical +
      sentimentScore * cfg.compositeWeights.sentiment +
      fundamentalScore * cfg.compositeWeights.fundamental,
  );
}

export function trendFromScore(score: number): TrendDirection | "sideways" {
  const cfg = getTrendResearchConfig();
  if (score >= cfg.directionThresholds.bullish) return "up";
  if (score <= cfg.directionThresholds.bearish) return "down";
  return "sideways";
}

export function suggestionFromScore(score: number): { label: string; action: string } {
  if (score >= 80) return { label: "强势", action: "趋势较强，可依托均线持有或分批加仓" };
  if (score >= 65) return { label: "偏多", action: "中期方向向上，回调至支撑位可轻仓跟进" };
  if (score >= 55) return { label: "震荡偏强", action: "方向尚未明朗，但偏多信号占优，建议小仓位试多或观望" };
  if (score >= 45) return { label: "震荡", action: "多空交织，建议保持观望，等待突破方向确认" };
  if (score >= 35) return { label: "震荡偏弱", action: "偏弱信号占优，建议减仓或空仓观望" };
  return { label: "弱势", action: "趋势向下，建议空仓或 strictly 控制风险" };
}
