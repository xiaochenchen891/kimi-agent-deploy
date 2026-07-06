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
  TomorrowSetup,
  SetupBacktestSignal,
  SetupBacktestResult,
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

function isStStock(name: string): boolean {
  return name.startsWith("*ST") || name.startsWith("ST") || name.startsWith("退市");
}

function isLimitUpBar(bar: MarketBar, prevClose: number): boolean {
  if (!prevClose) return false;
  // 收盘价接近最高价，且较前一日涨幅 ≥9.8%，视为涨停/买不到
  return bar.close >= prevClose * 1.098 && bar.close >= bar.high * 0.999;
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
  const limitUpPenalty = limitUp ? (cfg.limitUpPenalty ?? 30) : 0;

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
  const ratio = cfg.minCloseToHighRatio ?? 0.999;
  const score = bar.close >= lookbackHigh * ratio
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

  const ratio = volumeExpansionRatio(bars);
  if (ratio < cfg.minVolumeExpansion) return false;

  if (trend.return10d < cfg.min10DayReturn || trend.return10d > cfg.max10DayReturn) return false;

  if (trend.score < cfg.minTrendScore) return false;

  // gapUp 模式：只要求开盘买入，不强制收盘创新高/收阳线
  if (cfg.entryMode === "gapUp") return true;

  const lookbackHigh = Math.max(...bars.slice(-cfg.lookbackDays).map((b) => b.high));
  if (bar.close < lookbackHigh * (cfg.minCloseToHighRatio ?? 0.999)) return false;

  if (bar.close <= bar.open) return false;

  const bodySize = ((bar.close - bar.open) / bar.open) * 100;
  if (bodySize < cfg.minBodySize) return false;

  return true;
}

function backtestStock(bars: MarketBar[], cfg: ScreenerConfig): BacktestStats {
  const isGapUp = cfg.entryMode === "gapUp";
  const sameDayExit = cfg.exitMode === "sameDay";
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
  const maxI = sameDayExit ? bars.length : bars.length - 1;

  for (let i = cfg.lookbackDays; i < maxI; i++) {
    const last = bars[i];
    // gapUp 用 T-1 日收盘前的数据做过滤，避免用当天收盘价/成交量偷看未来
    const filterIdx = isGapUp ? i - 1 : i;
    if (filterIdx < cfg.lookbackDays - 1) continue;
    const filterWindow = bars.slice(0, filterIdx + 1);
    const filterBar = bars[filterIdx];
    const trend = scoreTrend(filterWindow, cfg);

    if (!passesEntryFilters(filterBar, filterWindow, trend, cfg)) continue;

    const priorLookbackHigh = Math.max(...bars.slice(Math.max(0, i - entryLookback(cfg)), i).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    if (entryPrice > last.high) continue; // 突破价当天未触及，不买入

    if (cfg.minAmount !== undefined && last.amount * 1000 < cfg.minAmount) continue;
    const entryGapPct = ((entryPrice - last.open) / last.open) * 100;
    if (cfg.maxEntryGapPct !== undefined && entryGapPct > cfg.maxEntryGapPct) continue;

    if (sameDayExit) {
      const ret = applyIntradayStopLossTakeProfit(entryPrice, last, cfg);
      signals.push({ openRet: ret, closeRet: ret });
    } else if (cfg.exitMode === "nextOpen") {
      const next = bars[i + 1];
      const ret = toPctChange(next.open, entryPrice);
      signals.push({ openRet: ret, closeRet: ret });
    } else {
      const next = bars[i + 1];
      const openRet = toPctChange(next.open, entryPrice);
      const rawCloseRet = toPctChange(next.close, entryPrice);
      const closeRet = applyStopLossTakeProfit(openRet, rawCloseRet, cfg);
      signals.push({ openRet, closeRet });
    }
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
      console.log(`[screenCandidates] date=${cfg.tradeDate} market_filtered=advancers(${breadth.advancers})>max(${cfg.maxAdvancers})`);
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
    if (cfg.maxLimitUp !== undefined && breadth.limitUp > cfg.maxLimitUp) {
      console.log(`[screenCandidates] date=${cfg.tradeDate} market_filtered=limitUp(${breadth.limitUp})>max(${cfg.maxLimitUp})`);
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
    if (cfg.minMarketAdvancerRatio !== undefined) {
      const total = breadth.advancers + breadth.decliners + breadth.flat;
      const ratio = total > 0 ? breadth.advancers / total : 0;
      if (total > 0 && ratio < cfg.minMarketAdvancerRatio) {
        console.log(`[screenCandidates] date=${cfg.tradeDate} market_filtered=advancerRatio(${ratio.toFixed(3)})<min(${cfg.minMarketAdvancerRatio})`);
        return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
      }
    }
  }

  // 调试计数器：记录每一步过滤淘汰多少只股票
  const debug = {
    input: tickerBars.size,
    afterLookback: 0,
    afterBasicFilters: 0,
    afterReturn10d: 0,
    afterTrendScore: 0,
    afterEntryFilters: 0,
    afterTotalScore: 0,
    afterIndustryRank: 0,
    afterBacktest: 0,
    afterEntryGap: 0,
    afterEntryPrice: 0,
    finalScored: 0,
  };

  // 1. 计算行业 5 日涨幅
  const industryReturns = computeIndustryReturns(tickerBars, industries);

  // 2. 计算每只股票评分
  const scored: Candidate[] = [];
  const isGapUp = cfg.entryMode === "gapUp";
  for (const [ticker, bars] of tickerBars) {

    if (bars.length < cfg.lookbackDays) continue;
    debug.afterLookback++;

    const last = bars[bars.length - 1];
    const name = names.get(ticker) || "";
    if (cfg.excludeSt && isStStock(name)) continue;
    if (cfg.minPrice !== undefined && last.close < cfg.minPrice) continue;
    if (cfg.minAmount !== undefined && last.amount * 1000 < cfg.minAmount) continue;
    const prevClose = bars[bars.length - 2]?.close;
    if (cfg.excludeLimitUp && isLimitUpBar(last, prevClose)) continue;
    debug.afterBasicFilters++;

    // gapUp 模式用 T-1 日收盘前数据做过滤，避免用 T 日收盘价偷看未来
    const filterBar = isGapUp ? bars[bars.length - 2] : last;
    const filterBars = isGapUp ? bars.slice(0, -1) : bars;
    if (!filterBar) continue;

    // 先用廉价条件过滤，避免对每个股票重复计算趋势分
    if (filterBars.length < 11) continue;
    const return10d = toPctChange(filterBar.close, filterBars[filterBars.length - 11].close);
    if (return10d < cfg.min10DayReturn || return10d > cfg.max10DayReturn) continue;
    debug.afterReturn10d++;

    const trend = scoreTrend(filterBars, cfg);
    if (trend.score < cfg.minTrendScore) continue;
    debug.afterTrendScore++;

    if (!passesEntryFilters(filterBar, filterBars, trend, cfg)) continue;
    debug.afterEntryFilters++;

    const breakout = scoreBreakout(filterBar, filterBars, cfg);
    const volScore = scoreVolume(filterBars);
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

    if (cfg.minTotalScore !== undefined && totalScore < cfg.minTotalScore) continue;
    debug.afterTotalScore++;

    if (
      cfg.minIndustryRankPct !== undefined &&
      (sectorScore === null || sectorScore < cfg.minIndustryRankPct)
    ) continue;
    debug.afterIndustryRank++;

    const bodySize = ((last.close - last.open) / last.open) * 100;

    // 止损/放量过滤（仅当参数开启时）
    const prevBar = bars[bars.length - 2];
    if (cfg.stopLossLow === true && prevBar && last.low <= prevBar.low) continue;
    if (cfg.breakoutVolumeRatio !== undefined && cfg.breakoutVolumeRatio > 0 && prevBar && last.vol < prevBar.vol * cfg.breakoutVolumeRatio) continue;

    const backtest = backtestStock(bars, cfg);
    debug.afterBacktest++;

    const priorLookbackHigh = Math.max(...bars.slice(-entryLookback(cfg) - 1, -1).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    const entryGapPct = ((entryPrice - last.open) / last.open) * 100;
    if (cfg.maxEntryGapPct !== undefined && entryGapPct > cfg.maxEntryGapPct) continue;
    debug.afterEntryGap++;

    if (entryPrice > last.high) continue; // 突破价当天未触及，不买入
    debug.afterEntryPrice++;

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
  debug.finalScored = scored.length;

  console.log(
    `[screenCandidates] date=${cfg.tradeDate} input=${debug.input} ` +
      `lookback=${debug.afterLookback} basic=${debug.afterBasicFilters} ` +
      `return10d=${debug.afterReturn10d} trend=${debug.afterTrendScore} ` +
      `entryFilter=${debug.afterEntryFilters} totalScore=${debug.afterTotalScore} ` +
      `industryRank=${debug.afterIndustryRank} backtest=${debug.afterBacktest} ` +
      `entryGap=${debug.afterEntryGap} entryPrice=${debug.afterEntryPrice} ` +
      `scored=${debug.finalScored} candidates=${candidates.length}`
  );

  return {
    tradeDate: cfg.tradeDate,
    totalScreened: scored.length,
    avgScore: Number(avgScore.toFixed(2)),
    candidates,
  };
}

export function screenTomorrowSetups(
  tickerBars: Map<string, MarketBar[]>,
  names: Map<string, string>,
  industries: Map<string, string>,
  cfg: ScreenerConfig,
  breadth?: MarketBreadth,
): TomorrowSetup[] {
  // 市场情绪过滤（基于T-1日广度）
  if (breadth) {
    if (cfg.maxAdvancers !== undefined && breadth.advancers > cfg.maxAdvancers) {
      return [];
    }
    if (cfg.maxLimitUp !== undefined && breadth.limitUp > cfg.maxLimitUp) {
      return [];
    }
    if (cfg.minMarketAdvancerRatio !== undefined) {
      const total = breadth.advancers + breadth.decliners + breadth.flat;
      const ratio = total > 0 ? breadth.advancers / total : 0;
      if (total > 0 && ratio < cfg.minMarketAdvancerRatio) {
        return [];
      }
    }
  }

  const industryReturns = computeIndustryReturns(tickerBars, industries);
  const setups: import("./types.ts").TomorrowSetup[] = [];

  for (const [ticker, bars] of tickerBars) {
    if (bars.length < cfg.lookbackDays) continue;

    const base = bars[bars.length - 1]; // T-1
    const basePrevClose = bars[bars.length - 2]?.close;
    const name = names.get(ticker) || "";

    if (cfg.excludeSt && isStStock(name)) continue;
    if (cfg.minPrice !== undefined && base.close < cfg.minPrice) continue;
    if (cfg.minAmount !== undefined && base.amount * 1000 < cfg.minAmount) continue;
    if (cfg.excludeLimitUp && isLimitUpBar(base, basePrevClose)) continue;

    // 用T-1数据做全部过滤，避免偷看T日未来
    if (bars.length < 11) continue;
    const return10d = toPctChange(base.close, bars[bars.length - 11].close);
    if (return10d < cfg.min10DayReturn || return10d > cfg.max10DayReturn) continue;

    const trend = scoreTrend(bars, cfg);
    if (trend.score < cfg.minTrendScore) continue;

    // 突破预埋：T-1 日收盘不需要创新高，只需在触发价下方一定距离内
    const breakoutSetupCfg: ScreenerConfig = {
      ...cfg,
      minCloseToHighRatio: 0, // 不强制收盘接近前高
      minBodySize: 0,         // 允许小阳线/十字星
    };
    if (!passesEntryFilters(base, bars, trend, breakoutSetupCfg)) continue;

    const breakout = scoreBreakout(base, bars, cfg);
    const volScore = scoreVolume(bars);
    const sectorScore = scoreSector(industryReturns, industries.get(ticker) || "");

    const subScores: SubScores = {
      trend: Math.round(trend.score),
      breakout: Math.round(breakout.score),
      volume: Math.round(volScore),
      sector: sectorScore === null ? null : Math.round(sectorScore),
    };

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

    if (cfg.minTotalScore !== undefined && totalScore < cfg.minTotalScore) continue;
    if (cfg.minIndustryRankPct !== undefined && (sectorScore === null || sectorScore < cfg.minIndustryRankPct)) continue;

    // 触发价：前lookback日高点（含T-1）× 突破倍数
    const lookback = entryLookback(cfg);
    const priorLookbackHigh = Math.max(...bars.slice(Math.max(0, bars.length - lookback), bars.length).map((b) => b.high));
    const triggerPrice = priorLookbackHigh * breakoutMult(cfg);

    // 相对T-1收盘价的触发距离（预估明日需要涨多少才触发）
    const triggerGapPct = Number((((triggerPrice - base.close) / base.close) * 100).toFixed(2));
    const openTriggerGapPct = Number((((triggerPrice - base.open) / base.open) * 100).toFixed(2));

    // 突破预埋：要求 T-1 收盘位于触发价下方一定距离内（已突破或太近的跳过）
    const minGap = cfg.minSetupGapPct ?? 0.5;
    const maxGap = cfg.maxSetupGapPct ?? 5;
    if (triggerGapPct < minGap || triggerGapPct > maxGap) continue;

    let operability: TomorrowSetup["operability"] = "条件单可买";
    if (isLimitUpBar(base, basePrevClose)) {
      operability = "已涨停/放弃";
    } else if (triggerGapPct > 2 || openTriggerGapPct > 2) {
      operability = "高开慎追";
    }

    setups.push({
      setupDate: cfg.tradeDate,
      baseDate: base.date,
      ticker,
      name: names.get(ticker) || ticker,
      industry: industries.get(ticker) || "-",
      baseClose: Number(base.close.toFixed(2)),
      baseOpen: Number(base.open.toFixed(2)),
      triggerPrice: Number(triggerPrice.toFixed(2)),
      triggerGapPct,
      openTriggerGapPct,
      return10d: Number(trend.return10d.toFixed(2)),
      volumeExpansion: Number(volumeExpansionRatio(bars).toFixed(2)),
      scores: subScores,
      totalScore: Number(totalScore.toFixed(2)),
      operability,
    });
  }

  setups.sort((a, b) => b.totalScore - a.totalScore);
  return setups.slice(0, cfg.topCount);
}

// ═══════════════════════════════════════════════════════════
//   Setup backtest: T-1 选出突破预埋单，统计 T 日是否突破前高
// ═══════════════════════════════════════════════════════════

function bucketBySetups(
  signals: SetupBacktestSignal[],
  getter: (s: SetupBacktestSignal) => number,
  edges: number[],
): { range: string; count: number; hitCount: number; hitRate: number; avgReturn: number; avgNextOpenReturn: number; avgNextCloseReturn: number; nextOpenWinRate: number; nextCloseWinRate: number }[] {
  const result: { range: string; count: number; hitCount: number; hitRate: number; avgReturn: number; avgNextOpenReturn: number; avgNextCloseReturn: number; nextOpenWinRate: number; nextCloseWinRate: number }[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const subset = signals.filter((s) => {
      const v = getter(s);
      return v >= lo && v < hi;
    });
    const hitCount = subset.filter((s) => s.hit).length;
    const avgReturn = subset.length ? subset.reduce((sum, s) => sum + s.tReturn, 0) / subset.length : 0;
    const hitSubset = subset.filter((s) => s.hit);
    const avgNextOpenReturn = hitSubset.length ? hitSubset.reduce((sum, s) => sum + s.nextOpenReturn, 0) / hitSubset.length : 0;
    const avgNextCloseReturn = hitSubset.length ? hitSubset.reduce((sum, s) => sum + s.nextCloseReturn, 0) / hitSubset.length : 0;
    const nextOpenWinRate = hitSubset.length ? (hitSubset.filter((s) => s.nextOpenReturn > 0).length / hitSubset.length) * 100 : 0;
    const nextCloseWinRate = hitSubset.length ? (hitSubset.filter((s) => s.nextCloseReturn > 0).length / hitSubset.length) * 100 : 0;
    result.push({
      range: `[${lo},${hi})`,
      count: subset.length,
      hitCount,
      hitRate: subset.length ? (hitCount / subset.length) * 100 : 0,
      avgReturn: Number(avgReturn.toFixed(2)),
      avgNextOpenReturn: Number(avgNextOpenReturn.toFixed(2)),
      avgNextCloseReturn: Number(avgNextCloseReturn.toFixed(2)),
      nextOpenWinRate: Number(nextOpenWinRate.toFixed(1)),
      nextCloseWinRate: Number(nextCloseWinRate.toFixed(1)),
    });
  }
  return result;
}

export function runSetupBacktest(
  allBars: Map<string, MarketBar[]>,
  names: Map<string, string>,
  industries: Map<string, string>,
  cfg: ScreenerConfig,
  tradeDates: string[],
): SetupBacktestResult {
  const breadthMap = computeMarketBreadth(allBars, tradeDates);

  const dateIndexMap = new Map<string, Map<string, number>>();
  for (const [ticker, bars] of allBars) {
    const map = new Map<string, number>();
    for (let i = 0; i < bars.length; i++) {
      map.set(bars[i].date, i);
    }
    dateIndexMap.set(ticker, map);
  }

  const signals: SetupBacktestSignal[] = [];

  for (let i = 1; i < tradeDates.length - 1; i++) {
    const baseDate = tradeDates[i - 1];
    const setupDate = tradeDates[i];
    const exitDate = tradeDates[i + 1];
    cfg.tradeDate = setupDate;

    const tickerBars = new Map<string, MarketBar[]>();
    for (const [ticker, bars] of allBars) {
      const idxMap = dateIndexMap.get(ticker);
      if (!idxMap) continue;
      const idx = idxMap.get(baseDate);
      if (idx === undefined) continue;
      tickerBars.set(ticker, bars.slice(0, idx + 1));
    }

    const breadth = breadthMap.get(baseDate);
    const setups = screenTomorrowSetups(tickerBars, names, industries, cfg, breadth);

    for (const s of setups) {
      const tickerBarsAll = allBars.get(s.ticker);
      const idxMap = dateIndexMap.get(s.ticker);
      if (!tickerBarsAll || !idxMap) continue;
      const baseIdx = idxMap.get(baseDate);
      const setupIdx = idxMap.get(setupDate);
      const exitIdx = idxMap.get(exitDate);
      if (baseIdx === undefined || setupIdx === undefined || exitIdx === undefined) continue;
      const baseBar = tickerBarsAll[baseIdx];
      const tBar = tickerBarsAll[setupIdx];
      const nextBar = tickerBarsAll[exitIdx];

      const priceHit = tBar.high >= s.triggerPrice;
      const stopLossHit = cfg.stopLossLow === true && tBar.low <= baseBar.low;
      const volumeOk = cfg.breakoutVolumeRatio === undefined || cfg.breakoutVolumeRatio <= 0 || tBar.vol >= baseBar.vol * cfg.breakoutVolumeRatio;
      const hit = priceHit && !stopLossHit && volumeOk;
      const tReturn = toPctChange(tBar.close, s.baseClose);
      const hitReturn = hit ? toPctChange(tBar.close, s.triggerPrice) : 0;
      const nextOpenReturn = hit ? toPctChange(nextBar.open, s.triggerPrice) : 0;
      const nextCloseReturn = hit ? toPctChange(nextBar.close, s.triggerPrice) : 0;

      signals.push({
        baseDate,
        setupDate,
        ticker: s.ticker,
        name: s.name,
        industry: s.industry,
        baseClose: s.baseClose,
        triggerPrice: s.triggerPrice,
        triggerGapPct: s.triggerGapPct,
        openTriggerGapPct: s.openTriggerGapPct,
        totalScore: s.totalScore,
        scores: s.scores,
        tOpen: tBar.open,
        tHigh: tBar.high,
        tClose: tBar.close,
        nextOpen: nextBar.open,
        nextClose: nextBar.close,
        hit,
        tReturn,
        hitReturn,
        nextOpenReturn,
        nextCloseReturn,
      });
    }
  }

  const hitCount = signals.filter((s) => s.hit).length;
  const avgTReturn = signals.length ? signals.reduce((sum, s) => sum + s.tReturn, 0) / signals.length : 0;
  const hitSignals = signals.filter((s) => s.hit);
  const avgHitReturn = hitSignals.length ? hitSignals.reduce((sum, s) => sum + s.hitReturn, 0) / hitSignals.length : 0;
  const avgNextOpenReturn = hitSignals.length ? hitSignals.reduce((sum, s) => sum + s.nextOpenReturn, 0) / hitSignals.length : 0;
  const avgNextCloseReturn = hitSignals.length ? hitSignals.reduce((sum, s) => sum + s.nextCloseReturn, 0) / hitSignals.length : 0;
  const nextOpenWinRate = hitSignals.length ? (hitSignals.filter((s) => s.nextOpenReturn > 0).length / hitSignals.length) * 100 : 0;
  const nextCloseWinRate = hitSignals.length ? (hitSignals.filter((s) => s.nextCloseReturn > 0).length / hitSignals.length) * 100 : 0;

  return {
    params: cfg,
    totalSetups: signals.length,
    hitCount,
    hitRate: signals.length ? (hitCount / signals.length) * 100 : 0,
    avgTReturn: Number(avgTReturn.toFixed(2)),
    avgHitReturn: Number(avgHitReturn.toFixed(2)),
    avgNextOpenReturn: Number(avgNextOpenReturn.toFixed(2)),
    avgNextCloseReturn: Number(avgNextCloseReturn.toFixed(2)),
    nextOpenWinRate: Number(nextOpenWinRate.toFixed(1)),
    nextCloseWinRate: Number(nextCloseWinRate.toFixed(1)),
    byScoreRange: bucketBySetups(signals, (s) => s.totalScore, [0, 60, 70, 75, 80, 85, 90, 100]),
    byTriggerGap: bucketBySetups(signals, (s) => s.triggerGapPct, [0, 0.5, 1, 1.5, 2, 3, 5, 10, 100]),
    signals,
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

/**
 * 计算次日退出收益：
 * 1. 若次日开盘已跌破止损线，按开盘价止损（更贴合实盘隔夜风险）；
 * 2. 否则按收盘价止盈/止损。
 */
function applyStopLossTakeProfit(openReturn: number, rawCloseReturn: number, cfg: ScreenerConfig): number {
  if (openReturn <= cfg.stopLossPct) return openReturn;
  if (cfg.takeProfitPct > 0 && rawCloseReturn >= cfg.takeProfitPct) return cfg.takeProfitPct;
  return rawCloseReturn;
}

/**
 * 计算 T 日盘中退出收益：
 * 1. 若盘中低点触及止损，按止损价退出；
 * 2. 否则若盘中高点触及止盈，按止盈价退出；
 * 3. 否则按收盘价退出。
 * 当止损/止盈区间同时被触及时，保守按止损处理。
 */
function applyIntradayStopLossTakeProfit(entryPrice: number, bar: MarketBar, cfg: ScreenerConfig): number {
  const stopPrice = entryPrice * (1 + cfg.stopLossPct / 100);
  if (bar.low <= stopPrice) {
    return toPctChange(stopPrice, entryPrice);
  }
  if (cfg.takeProfitPct > 0) {
    const tpPrice = entryPrice * (1 + cfg.takeProfitPct / 100);
    if (bar.high >= tpPrice) {
      return toPctChange(tpPrice, entryPrice);
    }
  }
  return toPctChange(bar.close, entryPrice);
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
  const sameDayExit = cfg.exitMode === "sameDay";
  const dateLoopEnd = sameDayExit ? tradeDates.length : tradeDates.length - 1;
  let skippedByEntryPrice = 0;
  let datesWithSignals = 0;

  for (let di = 0; di < dateLoopEnd; di++) {
    const date = tradeDates[di];
    const exitDate = sameDayExit ? date : tradeDates[di + 1];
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
      if (entryPrice > tBar.high) {
        skippedByEntryPrice++;
        continue; // 突破价当天未触及，不买入
      }

      let openReturn: number;
      let closeReturn: number;
      let nextOpen = nextBar.open;
      let nextClose = nextBar.close;
      if (sameDayExit) {
        const ret = applyIntradayStopLossTakeProfit(entryPrice, tBar, cfg);
        openReturn = ret;
        closeReturn = ret;
        nextOpen = tBar.open;
        nextClose = tBar.close;
      } else if (cfg.exitMode === "nextOpen") {
        openReturn = toPctChange(nextBar.open, entryPrice);
        closeReturn = openReturn;
      } else {
        openReturn = toPctChange(nextBar.open, entryPrice);
        const rawCloseReturn = toPctChange(nextBar.close, entryPrice);
        closeReturn = applyStopLossTakeProfit(openReturn, rawCloseReturn, cfg);
      }

      signals.push({
        date,
        exitDate,
        ticker: c.ticker,
        name: c.name,
        industry: c.industry,
        close: c.close,
        open: tBar.open,
        high: tBar.high,
        amount: tBar.amount * 1000,
        prevClose: tickerBarsAll[idx - 1]?.close ?? tBar.open,
        nextOpen,
        nextClose,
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

  datesWithSignals = new Set(signals.map((s) => s.date)).size;
  console.log(
    `[runWalkForward] dates=${tradeDates.length} screenedDates=${dateLoopEnd} ` +
      `signals=${signals.length} datesWithSignals=${datesWithSignals} ` +
      `skippedByEntryPrice=${skippedByEntryPrice}`
  );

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
