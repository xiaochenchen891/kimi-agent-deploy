/**
 * 动量回踩选股核心算法
 * 纯函数，便于单元测试。
 */

import { computeMarketBreadth } from "./fetcher";
import type {
  MarketBar,
  MarketBreadth,
  ScreenerConfig,
  Candidate,
  ScreenResult,
  SubScores,
  PatternInfo,
  BacktestStats,
  WalkForwardSignal,
  WalkForwardResult,
  SegmentStats,
} from "./types";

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
  // 把 5 日 MA 涨幅映射到角度：MA5 近 5 日涨 10% 约等于 45°
  return rise * 100 * 4.5;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function detectPattern(bar: MarketBar, prevClose: number): PatternInfo {
  const bodySize = (Math.abs(bar.close - bar.open) / bar.open) * 100;
  const isBullish = bar.close > bar.open;
  const isUpDay = bar.close > prevClose;

  if (bodySize < 0.5) return { type: "doji", label: "十字星" };
  if (isBullish && bodySize < 2.5) return { type: "small_bull", label: "小阳线" };
  // 假阴线：日内收阴，但实际仍强于昨收（典型洗盘），或回踩均线后收阴企稳
  if (!isBullish && isUpDay && bodySize >= 0.5 && bodySize <= 4) {
    return { type: "fake_bear", label: "假阴线" };
  }
  return { type: "none", label: "-" };
}

function scoreTrend(
  bars: MarketBar[],
  cfg: ScreenerConfig,
): { score: number; ma5: number; ma10: number; ma20: number; return10d: number; angle: number } {
  const closes = bars.map((b) => b.close);
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const return10d = toPctChange(closes[closes.length - 1], closes[closes.length - 11]);

  const ma5Prev = calcMA(closes.slice(0, -5), 5);
  const angle = slopeAngle(ma5, ma5Prev, 5);

  // 10日涨幅得分：理想区间 [min, max]，过高开始扣分
  let returnScore = 0;
  if (return10d >= cfg.min10DayReturn && return10d <= cfg.max10DayReturn) {
    returnScore = ((return10d - cfg.min10DayReturn) / (cfg.max10DayReturn - cfg.min10DayReturn)) * 100;
  } else if (return10d > cfg.max10DayReturn) {
    returnScore = Math.max(0, 100 - (return10d - cfg.max10DayReturn) * 3);
  }

  // MA5 斜率得分
  const slopeScore = Math.min(100, (angle / cfg.minSlopeAngle) * 100);

  // 均线多头排列（允许回踩 MA10 时收盘价略低于 MA5）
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

  // 近 5 日涨停惩罚（剔除天天涨停的极端股）
  const recent = bars.slice(-5);
  const limitUp = recent.some((b, i) => {
    if (i === 0) return false;
    const prev = bars[bars.length - 5 + i - 1].close;
    return toPctChange(b.close, prev) >= 9.8;
  });
  const limitUpPenalty = limitUp ? 30 : 0;

  const score = clamp(returnScore * 0.35 + slopeScore * 0.35 + alignmentScore * 0.3 - limitUpPenalty, 0, 100);
  return { score, ma5, ma10, ma20, return10d, angle };
}

function scorePullback(bar: MarketBar, prevClose: number, ma10: number, cfg: ScreenerConfig): { score: number; details: any; pattern: PatternInfo } {
  const closeDistance = toPctChange(bar.close, ma10);
  const lowDistance = toPctChange(bar.low, ma10);
  // 允许收盘价或最低价回踩 MA10（日内下探后收回也计入）
  const effectiveDistance = Math.min(Math.abs(closeDistance), Math.abs(lowDistance));
  const distanceScore = Math.max(0, 100 - (effectiveDistance / cfg.maxDistanceToMa10) * 100);

  const bodySize = (Math.abs(bar.close - bar.open) / bar.open) * 100;
  const bodyScore = Math.max(0, 100 - (bodySize / cfg.idealBodySize) * 100);

  const bodyTop = Math.max(bar.open, bar.close);
  const upperShadow = bodyTop === 0 ? 0 : ((bar.high - bodyTop) / bodyTop) * 100;
  // 上影线评分：在 maxUpperShadow 处仍有 50 分，超过 2*maxUpperShadow 才归零
  const upperShadowScore = Math.max(0, 100 - (upperShadow / cfg.maxUpperShadow) * 50);

  let patternBonus = 0;
  const pattern = detectPattern(bar, prevClose);
  if (pattern.type === "small_bull") patternBonus = 10;
  if (pattern.type === "fake_bear") patternBonus = 15;
  if (pattern.type === "doji") patternBonus = 5;

  const score = clamp(distanceScore * 0.4 + bodyScore * 0.25 + upperShadowScore * 0.25 + patternBonus, 0, 100);
  return { score, details: { distanceToMa10: closeDistance, bodySize, upperShadow }, pattern };
}

function scoreVolume(bars: MarketBar[]): number {
  const vols = bars.map((b) => b.vol);
  const vol3 = avg(vols.slice(-3));
  const vol20 = avg(vols.slice(-20));
  const ratio = vol20 === 0 ? 1 : vol3 / vol20;
  let score = Math.max(0, 100 - Math.abs(ratio - 1) * 80);
  if (ratio < 0.5 || ratio > 2.5) score = Math.max(0, score - 20);
  return score;
}

function scoreSector(industryReturns: Map<string, number>, industry: string): number | null {
  if (!industry || industryReturns.size === 0) return null;
  const ret = industryReturns.get(industry);
  if (ret === undefined) return null;
  const values = Array.from(industryReturns.values()).sort((a, b) => a - b);
  const rank = values.filter((v) => v < ret).length;
  return (rank / values.length) * 100;
}

function computeIndustryReturns(
  tickerBars: Map<string, MarketBar[]>,
  industries: Map<string, string>,
): Map<string, number> {
  const groups = new Map<string, number[]>();
  for (const [ticker, bars] of tickerBars) {
    const industry = industries.get(ticker);
    if (!industry || bars.length < 6) continue;
    const ret5d = toPctChange(bars[bars.length - 1].close, bars[bars.length - 6].close);
    if (!groups.has(industry)) groups.set(industry, []);
    groups.get(industry)!.push(ret5d);
  }
  const result = new Map<string, number>();
  for (const [industry, rets] of groups) {
    result.set(industry, avg(rets));
  }
  return result;
}

function backtestStock(bars: MarketBar[], cfg: ScreenerConfig): BacktestStats {
  if (bars.length < 30) {
    return {
      totalSignals: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgReturnOpen: 0,
      avgReturnClose: 0,
      maxDrawdownOpen: 0,
      profitLossRatio: 0,
    };
  }

  const signals: { openRet: number; closeRet: number }[] = [];

  for (let i = 20; i < bars.length - 1; i++) {
    const window = bars.slice(0, i + 1);
    const trend = scoreTrend(window, cfg);
    const last = bars[i];
    const prevClose = i > 0 ? bars[i - 1].close : last.open;
    const pullback = scorePullback(last, prevClose, trend.ma10, cfg);
    const volScore = scoreVolume(window);

    // 触发门槛：趋势分>55、回踩分>55、量能分>35（略宽于实时筛选，增加样本量）
    if (trend.score < 55 || pullback.score < 55 || volScore < 35) continue;
    // 收盘价必须在 MA10 附近（低吸核心）
    if (Math.abs(pullback.details.distanceToMa10) > cfg.maxDistanceToMa10) continue;

    const next = bars[i + 1];
    const openRet = toPctChange(next.open, last.close);
    const closeRet = toPctChange(next.close, last.close);
    signals.push({ openRet, closeRet });
  }

  if (signals.length === 0) {
    return {
      totalSignals: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgReturnOpen: 0,
      avgReturnClose: 0,
      maxDrawdownOpen: 0,
      profitLossRatio: 0,
    };
  }

  const winsOpen = signals.filter((s) => s.openRet > 0).length;
  const winsClose = signals.filter((s) => s.closeRet > 0).length;
  const avgOpen = avg(signals.map((s) => s.openRet));
  const avgClose = avg(signals.map((s) => s.closeRet));
  const maxDd = Math.min(...signals.map((s) => s.openRet));

  const positives = signals.filter((s) => s.openRet > 0).map((s) => s.openRet);
  const negatives = signals.filter((s) => s.openRet <= 0).map((s) => s.openRet);
  const plRatio = negatives.length === 0 || avg(negatives) === 0 ? 999 : avg(positives) / Math.abs(avg(negatives));

  return {
    totalSignals: signals.length,
    winRateOpen: (winsOpen / signals.length) * 100,
    winRateClose: (winsClose / signals.length) * 100,
    avgReturnOpen: avgOpen,
    avgReturnClose: avgClose,
    maxDrawdownOpen: maxDd,
    profitLossRatio: plRatio,
  };
}

export function screenCandidates(
  tickerBars: Map<string, MarketBar[]>,
  names: Map<string, string>,
  industries: Map<string, string>,
  cfg: ScreenerConfig,
  breadth?: MarketBreadth,
): ScreenResult {
  // 0. 市场情绪过滤
  if (breadth) {
    if (cfg.maxAdvancers !== undefined && breadth.advancers > cfg.maxAdvancers) {
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
    if (cfg.maxLimitUp !== undefined && breadth.limitUp > cfg.maxLimitUp) {
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
  }

  // 1. 计算行业 5 日涨幅
  const industryReturns = computeIndustryReturns(tickerBars, industries);

  // 2. 计算每只股票评分
  const scored: Candidate[] = [];
  for (const [ticker, bars] of tickerBars) {
    if (bars.length < 20) continue;

    const trend = scoreTrend(bars, cfg);
    if (trend.return10d < cfg.min10DayReturn || trend.angle < cfg.minSlopeAngle * 0.55) continue;

    const last = bars[bars.length - 1];
    const prevClose = bars.length > 1 ? bars[bars.length - 2].close : last.open;
    const pullback = scorePullback(last, prevClose, trend.ma10, cfg);
    const volScore = scoreVolume(bars);
    const sectorScore = scoreSector(industryReturns, industries.get(ticker) || "");

    const subScores: SubScores = {
      trend: Math.round(trend.score),
      pullback: Math.round(pullback.score),
      volume: Math.round(volScore),
      sector: sectorScore === null ? null : Math.round(sectorScore),
    };

    // 行业分缺失时，将其权重按比例分配给趋势/回踩/量能
    const hasSector = subScores.sector !== null;
    const activeWeights = hasSector
      ? cfg.weights
      : {
          trend: cfg.weights.trend + cfg.weights.sector * (cfg.weights.trend / (cfg.weights.trend + cfg.weights.pullback + cfg.weights.volume)),
          pullback: cfg.weights.pullback + cfg.weights.sector * (cfg.weights.pullback / (cfg.weights.trend + cfg.weights.pullback + cfg.weights.volume)),
          volume: cfg.weights.volume + cfg.weights.sector * (cfg.weights.volume / (cfg.weights.trend + cfg.weights.pullback + cfg.weights.volume)),
          sector: 0,
        };

    const totalScore =
      subScores.trend * activeWeights.trend +
      subScores.pullback * activeWeights.pullback +
      subScores.volume * activeWeights.volume +
      (subScores.sector ?? 0) * activeWeights.sector;

    const pattern = pullback.pattern;
    // 核心约束：收盘价落在 MA10 附近，且不能是纯粹无形态的 K 线
    if (Math.abs(pullback.details.distanceToMa10) > cfg.maxDistanceToMa10) {
      continue;
    }
    if (cfg.minDistanceToMa10 !== undefined && Math.abs(pullback.details.distanceToMa10) < cfg.minDistanceToMa10) {
      continue;
    }
    if (pattern.type === "none" && pullback.score < 50) continue;

    // 高概率模式过滤
    if (cfg.minPullbackScore !== undefined && pullback.score < cfg.minPullbackScore) continue;
    if (cfg.allowedPatterns !== undefined && !cfg.allowedPatterns.includes(pattern.type)) continue;
    if (cfg.minVolumeScore !== undefined && volScore < cfg.minVolumeScore) continue;
    if (cfg.maxVolumeScore !== undefined && volScore > cfg.maxVolumeScore) continue;
    if (cfg.minTrendScore !== undefined && trend.score < cfg.minTrendScore) continue;
    if (cfg.minBodySize !== undefined && pullback.details.bodySize < cfg.minBodySize) continue;
    if (cfg.maxBodySize !== undefined && pullback.details.bodySize > cfg.maxBodySize) continue;

    const backtest = backtestStock(bars, cfg);

    scored.push({
      ticker,
      name: names.get(ticker) || ticker,
      industry: industries.get(ticker) || "-",
      close: last.close,
      ma5: trend.ma5,
      ma10: trend.ma10,
      ma20: trend.ma20,
      return10d: Number(trend.return10d.toFixed(2)),
      distanceToMa10: Number(pullback.details.distanceToMa10.toFixed(2)),
      bodySize: Number(pullback.details.bodySize.toFixed(2)),
      upperShadow: Number(pullback.details.upperShadow.toFixed(2)),
      pattern,
      scores: subScores,
      totalScore: Number(totalScore.toFixed(2)),
      backtest,
    });
  }

  // 3. 排序并截取
  scored.sort((a, b) => b.totalScore - a.totalScore);
  const candidates = scored.slice(0, cfg.topCount);
  const avgScore = candidates.length ? avg(candidates.map((c) => c.totalScore)) : 0;

  return {
    tradeDate: cfg.tradeDate,
    totalScreened: scored.length,
    avgScore: Number(avgScore.toFixed(2)),
    candidates,
  };
}

// ═══════════════════════════════════════════════════════════
//   Walk-forward analysis
// ═══════════════════════════════════════════════════════════

function segmentStats(signals: WalkForwardSignal[]): SegmentStats {
  if (signals.length === 0) {
    return {
      count: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgOpenReturn: 0,
      avgCloseReturn: 0,
      maxDrawdownOpen: 0,
    };
  }
  const winsOpen = signals.filter((s) => s.openReturn > 0).length;
  const winsClose = signals.filter((s) => s.closeReturn > 0).length;
  return {
    count: signals.length,
    winRateOpen: (winsOpen / signals.length) * 100,
    winRateClose: (winsClose / signals.length) * 100,
    avgOpenReturn: avg(signals.map((s) => s.openReturn)),
    avgCloseReturn: avg(signals.map((s) => s.closeReturn)),
    maxDrawdownOpen: Math.min(...signals.map((s) => s.openReturn)),
  };
}

function bucketBy(
  signals: WalkForwardSignal[],
  getter: (s: WalkForwardSignal) => number,
  edges: number[],
): { range: string; stats: SegmentStats }[] {
  const result: { range: string; stats: SegmentStats }[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const subset = signals.filter((s) => {
      const v = getter(s);
      return v >= lo && v < hi;
    });
    result.push({ range: `[${lo},${hi})`, stats: segmentStats(subset) });
  }
  return result;
}

export function runWalkForward(
  allBars: Map<string, MarketBar[]>,
  names: Map<string, string>,
  industries: Map<string, string>,
  cfg: ScreenerConfig,
  tradeDates: string[],
): WalkForwardResult {
  // 预计算市场广度
  const breadthMap = computeMarketBreadth(allBars, tradeDates);

  // 预计算每只股票 date -> index
  const dateIndexMap = new Map<string, Map<string, number>>();
  for (const [ticker, bars] of allBars) {
    const map = new Map<string, number>();
    for (let i = 0; i < bars.length; i++) {
      map.set(bars[i].date, i);
    }
    dateIndexMap.set(ticker, map);
  }

  const signals: WalkForwardSignal[] = [];

  for (let di = 0; di < tradeDates.length - 2; di++) {
    const date = tradeDates[di];
    const exitDate = tradeDates[di + 1];
    const exitDate2 = tradeDates[di + 2];
    cfg.tradeDate = date;

    // 构建截至 date 的 bars
    const tickerBars = new Map<string, MarketBar[]>();
    for (const [ticker, bars] of allBars) {
      const idxMap = dateIndexMap.get(ticker);
      if (!idxMap) continue;
      const idx = idxMap.get(date);
      if (idx === undefined) continue; // 该股票当日未交易
      tickerBars.set(ticker, bars.slice(0, idx + 1));
    }

    const breadth = breadthMap.get(date);
    const result = screenCandidates(tickerBars, names, industries, cfg, breadth);

    for (const c of result.candidates) {
      const tickerBarsAll = allBars.get(c.ticker);
      const idxMap = dateIndexMap.get(c.ticker);
      if (!tickerBarsAll || !idxMap) continue;
      const exitIdx = idxMap.get(exitDate);
      const exit2Idx = idxMap.get(exitDate2);
      if (exitIdx === undefined || exit2Idx === undefined) continue;
      const nextBar = tickerBarsAll[exitIdx];
      const nextNextBar = tickerBarsAll[exit2Idx];

      signals.push({
        date,
        exitDate,
        exitDate2,
        ticker: c.ticker,
        name: c.name,
        industry: c.industry,
        close: c.close,
        nextOpen: nextBar.open,
        nextClose: nextBar.close,
        nextNextOpen: nextNextBar.open,
        nextNextClose: nextNextBar.close,
        return10d: c.return10d,
        distanceToMa10: c.distanceToMa10,
        bodySize: c.bodySize,
        upperShadow: c.upperShadow,
        pattern: c.pattern,
        scores: c.scores,
        totalScore: c.totalScore,
        openReturn: ((nextBar.open - c.close) / c.close) * 100,
        closeReturn: ((nextBar.close - c.close) / c.close) * 100,
        delayedOpenReturn: ((nextNextBar.open - nextBar.close) / nextBar.close) * 100,
        delayedCloseReturn: ((nextNextBar.close - nextBar.close) / nextBar.close) * 100,
        breadth: breadthMap.get(date) || { advancers: 0, decliners: 0, flat: 0, limitUp: 0, limitDown: 0 },
      });

      // 执行时过滤：T+1 开盘跌幅过大则放弃该信号
      if (
        cfg.maxT1OpenDropPct !== undefined &&
        ((nextBar.open - c.close) / c.close) * 100 < -cfg.maxT1OpenDropPct
      ) {
        signals.pop();
        continue;
      }

      // 执行时过滤：T+1 收盘涨幅/跌幅超出区间则放弃该信号
      const closeReturn = ((nextBar.close - c.close) / c.close) * 100;
      if (
        cfg.maxT1CloseReturnPct !== undefined &&
        closeReturn > cfg.maxT1CloseReturnPct
      ) {
        signals.pop();
        continue;
      }
      if (
        cfg.minT1CloseReturnPct !== undefined &&
        closeReturn < cfg.minT1CloseReturnPct
      ) {
        signals.pop();
        continue;
      }
    }
  }

  return {
    params: cfg,
    totalSignals: signals.length,
    overall: segmentStats(signals),
    delayedOverall: segmentStats(
      signals.map((s) => ({ ...s, openReturn: s.delayedOpenReturn, closeReturn: s.delayedCloseReturn })),
    ),
    byPattern: Object.fromEntries(
      ["small_bull", "fake_bear", "doji", "none"].map((type) => [
        type,
        segmentStats(signals.filter((s) => s.pattern.type === type)),
      ]),
    ),
    byScoreRange: bucketBy(signals, (s) => s.totalScore, [0, 50, 60, 70, 80, 100]),
    byTrendScore: bucketBy(signals, (s) => s.scores.trend, [0, 50, 60, 70, 80, 100]),
    byPullbackScore: bucketBy(signals, (s) => s.scores.pullback, [0, 50, 60, 70, 80, 100]),
    byDistanceToMa10: bucketBy(
      signals,
      (s) => Math.abs(s.distanceToMa10),
      [0, 2, 4, 6, 8, 10, 100],
    ),
    byReturn10d: bucketBy(signals, (s) => s.return10d, [0, 15, 25, 35, 50, 200]),
    signals,
  };
}
