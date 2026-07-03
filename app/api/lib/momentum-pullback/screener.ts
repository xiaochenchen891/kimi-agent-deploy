/**
 * 突破新高选股核心算法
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

function entryLookback(cfg: ScreenerConfig): number {
  return cfg.entryLookbackDays ?? cfg.lookbackDays;
}

function breakoutMult(cfg: ScreenerConfig): number {
  return cfg.entryBreakoutMult ?? 1.001;
}

/**
 * 根据 entryMode 计算实际买入价。
 * - close：T 日收盘价买入（默认回测节奏）。
 * - breakout：跳空高开则按 T 日开盘价买入；否则按前高 × 触发倍数买入。
 * - gapUp：仅当开盘价高于前高时按开盘价买入，否则返回 Infinity（不触发）。
 */
function computeEntryPrice(
  bar: MarketBar,
  priorLookbackHigh: number,
  cfg: ScreenerConfig,
): number {
  if (cfg.entryMode === "gapUp") {
    return bar.open > priorLookbackHigh ? bar.open : Infinity;
  }
  if (cfg.entryMode === "breakout") {
    const trigger = priorLookbackHigh * breakoutMult(cfg);
    return Math.max(bar.open, trigger);
  }
  return bar.close;
}

export function scoreTrend(
  bars: MarketBar[],
  cfg: ScreenerConfig,
): { score: number; ma5: number; ma10: number; ma20: number; return10d: number; angle: number } {
  if (bars.length < 20) {
    return { score: 0, ma5: 0, ma10: 0, ma20: 0, return10d: 0, angle: 0 };
  }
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

export function scoreBreakout(
  bar: MarketBar,
  bars: MarketBar[],
  cfg: ScreenerConfig,
): { score: number; distanceToHigh: number } {
  const lookbackHigh = Math.max(...bars.slice(-cfg.lookbackDays).map((b) => b.high));
  const distanceToHigh = toPctChange(bar.close, lookbackHigh);
  const score = bar.close >= lookbackHigh * 0.999
    ? 100
    : Math.max(0, 100 + distanceToHigh * 20);
  return { score: clamp(score, 0, 100), distanceToHigh };
}

function volumeExpansionRatio(bars: MarketBar[]): number {
  const vols = bars.map((b) => b.vol);
  const vol3 = avg(vols.slice(-3));
  const vol20 = avg(vols.slice(-20));
  return vol20 === 0 ? 1 : vol3 / vol20;
}

export function scoreVolume(bars: MarketBar[]): number {
  const ratio = volumeExpansionRatio(bars);
  // 量能扩张得分：ratio >= 1 开始得分，ratio = 1.5 约 80 分，ratio = 2 约 100 分
  const score = ratio >= 1
    ? Math.min(100, (ratio - 1) * 100 + 60)
    : Math.max(0, ratio * 60);
  return clamp(score, 0, 100);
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

function passesEntryFilters(
  bar: MarketBar,
  bars: MarketBar[],
  trend: { score: number; return10d: number },
  cfg: ScreenerConfig,
): boolean {
  if (bars.length < cfg.lookbackDays) return false;

  const lookbackHigh = Math.max(...bars.slice(-cfg.lookbackDays).map((b) => b.high));
  if (bar.close < lookbackHigh * 0.999) return false;

  const ratio = volumeExpansionRatio(bars);
  if (ratio < cfg.minVolumeExpansion) return false;

  if (bar.close <= bar.open) return false;

  const bodySize = ((bar.close - bar.open) / bar.open) * 100;
  if (bodySize < cfg.minBodySize) return false;

  if (trend.return10d < cfg.min10DayReturn || trend.return10d > cfg.max10DayReturn) return false;

  if (trend.score < cfg.minTrendScore) return false;

  return true;
}

function backtestStock(bars: MarketBar[], cfg: ScreenerConfig): BacktestStats {
  const minHistory = Math.max(30, cfg.lookbackDays + 1);
  if (bars.length < minHistory) {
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

  for (let i = cfg.lookbackDays; i < bars.length - 1; i++) {
    const window = bars.slice(0, i + 1);
    const trend = scoreTrend(window, cfg);
    const last = bars[i];

    if (!passesEntryFilters(last, window, trend, cfg)) continue;

    const priorLookbackHigh = Math.max(...bars.slice(Math.max(0, i - entryLookback(cfg)), i).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    if (entryPrice > last.high) continue; // 突破价当天未触及，不买入

    const next = bars[i + 1];
    const openRet = toPctChange(next.open, entryPrice);
    const rawCloseRet = toPctChange(next.close, entryPrice);
    const closeRet = applyStopLossTakeProfit(rawCloseRet, cfg);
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
    if (bars.length < cfg.lookbackDays) continue;

    const trend = scoreTrend(bars, cfg);
    if (trend.return10d < cfg.min10DayReturn || trend.return10d > cfg.max10DayReturn) continue;

    const last = bars[bars.length - 1];
    if (!passesEntryFilters(last, bars, trend, cfg)) continue;

    const breakout = scoreBreakout(last, bars, cfg);
    const volScore = scoreVolume(bars);
    const sectorScore = scoreSector(industryReturns, industries.get(ticker) || "");

    const subScores: SubScores = {
      trend: Math.round(trend.score),
      breakout: Math.round(breakout.score),
      volume: Math.round(volScore),
      sector: sectorScore === null ? null : Math.round(sectorScore),
    };

    // 行业分缺失时，将其权重按比例分配给趋势/突破/量能
    const hasSector = subScores.sector !== null;
    const activeWeights = hasSector
      ? cfg.weights
      : {
          trend: cfg.weights.trend + cfg.weights.sector * (cfg.weights.trend / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
          breakout: cfg.weights.breakout + cfg.weights.sector * (cfg.weights.breakout / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
          volume: cfg.weights.volume + cfg.weights.sector * (cfg.weights.volume / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
          sector: 0,
        };

    const totalScore =
      subScores.trend * activeWeights.trend +
      subScores.breakout * activeWeights.breakout +
      subScores.volume * activeWeights.volume +
      (subScores.sector ?? 0) * activeWeights.sector;

    const bodySize = ((last.close - last.open) / last.open) * 100;
    const backtest = backtestStock(bars, cfg);

    const priorLookbackHigh = Math.max(...bars.slice(-entryLookback(cfg) - 1, -1).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    if (entryPrice > last.high) continue; // 突破价当天未触及，不买入

    scored.push({
      ticker,
      name: names.get(ticker) || ticker,
      industry: industries.get(ticker) || "-",
      close: last.close,
      entryPrice,
      ma5: trend.ma5,
      ma10: trend.ma10,
      ma20: trend.ma20,
      return10d: Number(trend.return10d.toFixed(2)),
      distanceToHigh: Number(breakout.distanceToHigh.toFixed(2)),
      bodySize: Number(bodySize.toFixed(2)),
      volumeExpansion: Number(volumeExpansionRatio(bars).toFixed(2)),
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

function applyStopLossTakeProfit(rawReturn: number, cfg: ScreenerConfig): number {
  if (rawReturn < cfg.stopLossPct) return cfg.stopLossPct;
  if (cfg.takeProfitPct > 0 && rawReturn > cfg.takeProfitPct) return cfg.takeProfitPct;
  return rawReturn;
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

  for (let di = 0; di < tradeDates.length - 1; di++) {
    const date = tradeDates[di];
    const exitDate = tradeDates[di + 1];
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
      const idx = idxMap.get(date);
      const exitIdx = idxMap.get(exitDate);
      if (idx === undefined || exitIdx === undefined) continue;
      const tBar = tickerBarsAll[idx];
      const nextBar = tickerBarsAll[exitIdx];

      const priorLookbackHigh = Math.max(
        ...tickerBarsAll.slice(Math.max(0, idx - entryLookback(cfg)), idx).map((b) => b.high),
      );
      const entryPrice = computeEntryPrice(tBar, priorLookbackHigh, cfg);
      if (entryPrice > tBar.high) continue; // 突破价当天未触及，不买入

      const openReturn = toPctChange(nextBar.open, entryPrice);
      const rawCloseReturn = toPctChange(nextBar.close, entryPrice);
      const closeReturn = applyStopLossTakeProfit(rawCloseReturn, cfg);

      signals.push({
        date,
        exitDate,
        ticker: c.ticker,
        name: c.name,
        industry: c.industry,
        close: c.close,
        nextOpen: nextBar.open,
        nextClose: nextBar.close,
        return10d: c.return10d,
        distanceToHigh: c.distanceToHigh,
        bodySize: c.bodySize,
        volumeExpansion: c.volumeExpansion,
        scores: c.scores,
        totalScore: c.totalScore,
        entryPrice,
        openReturn,
        closeReturn,
        breadth: breadthMap.get(date) || { advancers: 0, decliners: 0, flat: 0, limitUp: 0, limitDown: 0 },
      });
    }
  }

  return {
    params: cfg,
    totalSignals: signals.length,
    overall: segmentStats(signals),
    byScoreRange: bucketBy(signals, (s) => s.totalScore, [0, 50, 60, 70, 80, 100]),
    byTrendScore: bucketBy(signals, (s) => s.scores.trend, [0, 50, 60, 70, 80, 100]),
    byBreakoutScore: bucketBy(signals, (s) => s.scores.breakout, [0, 50, 60, 70, 80, 100]),
    byDistanceToHigh: bucketBy(signals, (s) => Math.abs(s.distanceToHigh), [0, 0.1, 0.5, 1, 2, 5, 100]),
    byReturn10d: bucketBy(signals, (s) => s.return10d, [0, 15, 25, 35, 50, 200]),
    signals,
  };
}
