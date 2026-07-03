import { fetchStockDailyHistory } from "./api/lib/momentum-pullback/fetcher";
import {
  detectPattern,
  // These functions may not be exported; if not, we'll inline them
} from "./api/lib/momentum-pullback/screener";

const ticker = "605178.SH";

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}
function calcMA(prices: number[], n: number): number {
  return prices.slice(-n).reduce((a, b) => a + b, 0) / Math.min(n, prices.length);
}
function toPctChange(now: number, prev: number): number {
  return prev === 0 ? 0 : ((now - prev) / prev) * 100;
}
function slopeAngle(now: number, prev: number, days: number): number {
  if (prev === 0 || days <= 0) return 0;
  const rise = (now - prev) / prev;
  return rise * 100 * 4.5;
}
function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function scoreTrend(bars: any[], cfg: any) {
  const closes = bars.map((b: any) => b.close);
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const return10d = toPctChange(closes[closes.length - 1], closes[closes.length - 11]);
  const ma5Prev = calcMA(closes.slice(0, -5), 5);
  const angle = slopeAngle(ma5, ma5Prev, 5);

  let returnScore = 0;
  if (return10d >= cfg.min10DayReturn && return10d <= cfg.max10DayReturn) {
    returnScore = ((return10d - cfg.min10DayReturn) / (cfg.max10DayReturn - cfg.min10DayReturn)) * 100;
  } else if (return10d > cfg.max10DayReturn) {
    returnScore = Math.max(0, 100 - (return10d - cfg.max10DayReturn) * 3);
  }

  const slopeScore = Math.min(100, (angle / cfg.minSlopeAngle) * 100);

  const close = closes[closes.length - 1];
  let alignmentScore = 0;
  if (ma5 > ma10 && ma10 > ma20) {
    if (close > ma5) alignmentScore = 100;
    else if (close > ma10) alignmentScore = 80;
    else alignmentScore = 60;
  } else if (ma5 > ma10) {
    alignmentScore = 40;
  } else if (close > ma5) {
    alignmentScore = 20;
  }

  const recent = bars.slice(-5);
  const limitUp = recent.some((b: any, i: number) => {
    if (i === 0) return false;
    const prev = bars[bars.length - 5 + i - 1].close;
    return toPctChange(b.close, prev) >= 9.8;
  });
  const limitUpPenalty = limitUp ? 30 : 0;

  const score = clamp(returnScore * 0.35 + slopeScore * 0.35 + alignmentScore * 0.3 - limitUpPenalty, 0, 100);
  return { score, ma5, ma10, ma20, return10d, angle, returnScore, slopeScore, alignmentScore, limitUpPenalty };
}

function scorePullback(bar: any, prevClose: number, ma10: number, cfg: any) {
  const closeDistance = toPctChange(bar.close, ma10);
  const lowDistance = toPctChange(bar.low, ma10);
  const effectiveDistance = Math.min(Math.abs(closeDistance), Math.abs(lowDistance));
  const distanceScore = Math.max(0, 100 - (effectiveDistance / cfg.maxDistanceToMa10) * 100);

  const bodySize = (Math.abs(bar.close - bar.open) / bar.open) * 100;
  const bodyScore = Math.max(0, 100 - (bodySize / cfg.idealBodySize) * 100);

  const bodyTop = Math.max(bar.open, bar.close);
  const upperShadow = bodyTop === 0 ? 0 : ((bar.high - bodyTop) / bodyTop) * 100;
  const upperShadowScore = Math.max(0, 100 - (upperShadow / cfg.maxUpperShadow) * 50);

  let patternBonus = 0;
  const pattern = detectPattern(bar, prevClose);
  if (pattern.type === "small_bull") patternBonus = 10;
  if (pattern.type === "fake_bear") patternBonus = 15;
  if (pattern.type === "doji") patternBonus = 5;

  const score = clamp(distanceScore * 0.4 + bodyScore * 0.25 + upperShadowScore * 0.25 + patternBonus, 0, 100);
  return { score, details: { distanceToMa10: closeDistance, bodySize, upperShadow }, pattern, distanceScore, bodyScore, upperShadowScore, patternBonus };
}

function scoreVolume(bars: any[]) {
  const vols = bars.map((b) => b.vol);
  const vol3 = avg(vols.slice(-3));
  const vol20 = avg(vols.slice(-20));
  const ratio = vol20 === 0 ? 1 : vol3 / vol20;
  let score = Math.max(0, 100 - Math.abs(ratio - 1) * 80);
  if (ratio < 0.5 || ratio > 2.5) score = Math.max(0, score - 20);
  return { score, ratio };
}

async function main() {
  const bars = await fetchStockDailyHistory(ticker, "20260702", 240);
  console.log(`Fetched ${bars.length} days for ${ticker}`);
  if (bars.length < 30) {
    console.log("Not enough data");
    return;
  }
  const last = bars[bars.length - 1];
  const prevClose = bars[bars.length - 2].close;
  console.log(`\n2026-07-02 数据: 开=${last.open} 高=${last.high} 低=${last.low} 收=${last.close} 量=${last.vol}`);

  const cfg = {
    minSlopeAngle: 40,
    maxDistanceToMa10: 8,
    idealBodySize: 2,
    maxUpperShadow: 10,
    min10DayReturn: 18,
    max10DayReturn: 80,
  };

  const trend = scoreTrend(bars, cfg);
  const pullback = scorePullback(last, prevClose, trend.ma10, cfg);
  const vol = scoreVolume(bars);

  console.log(`\n=== 趋势评分 ===`);
  console.log(`MA5=${trend.ma5.toFixed(2)} MA10=${trend.ma10.toFixed(2)} MA20=${trend.ma20.toFixed(2)}`);
  console.log(`10日涨幅=${trend.return10d.toFixed(2)}% 斜率角度=${trend.angle.toFixed(2)}°`);
  console.log(`returnScore=${trend.returnScore.toFixed(1)} slopeScore=${trend.slopeScore.toFixed(1)} alignmentScore=${trend.alignmentScore.toFixed(1)} 涨停惩罚=${trend.limitUpPenalty}`);
  console.log(`趋势总分=${trend.score.toFixed(1)}`);

  console.log(`\n=== 回踩评分 ===`);
  console.log(`收盘价距MA10=${pullback.details.distanceToMa10.toFixed(2)}% 最低价距MA10=${toPctChange(last.low, trend.ma10).toFixed(2)}%`);
  console.log(`实体=${pullback.details.bodySize.toFixed(2)}% 上影线=${pullback.details.upperShadow.toFixed(2)}% 形态=${pullback.pattern.label}`);
  console.log(`distanceScore=${pullback.distanceScore.toFixed(1)} bodyScore=${pullback.bodyScore.toFixed(1)} upperShadowScore=${pullback.upperShadowScore.toFixed(1)} patternBonus=${pullback.patternBonus}`);
  console.log(`回踩总分=${pullback.score.toFixed(1)}`);

  console.log(`\n=== 量能评分 ===`);
  console.log(`3日均量/20日均量=${vol.ratio.toFixed(2)} 量能分=${vol.score.toFixed(1)}`);

  console.log(`\n=== 默认参数 [6,8] 是否入选 ===`);
  const passesDefault = trend.score >= 60 && pullback.score >= 45 && vol.score >= 50 &&
    Math.abs(pullback.details.distanceToMa10) >= 6 && Math.abs(pullback.details.distanceToMa10) <= 8 &&
    ["doji", "small_bull", "fake_bear"].includes(pullback.pattern.type);
  console.log(passesDefault ? "通过所有筛选" : "未通过筛选");

  console.log(`\n=== 如果放宽到 [6,20] ===`);
  const cfg2 = { ...cfg, maxDistanceToMa10: 20 };
  const trend2 = scoreTrend(bars, cfg2);
  const pullback2 = scorePullback(last, prevClose, trend2.ma10, cfg2);
  console.log(`回踩总分=${pullback2.score.toFixed(1)} 距MA10=${pullback2.details.distanceToMa10.toFixed(2)}% 形态=${pullback2.pattern.label}`);
}

main().catch(console.error);
