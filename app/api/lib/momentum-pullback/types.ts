/**
 * 突破新高选股类型定义
 */

export interface MarketBar {
  ticker: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  amount: number;
}

export interface ScoreWeights {
  trend: number;
  breakout: number;
  volume: number;
  sector: number;
}

export interface ScreenerConfig {
  tradeDate: string;
  universeSize: number;
  topCount: number;
  minSlopeAngle: number;
  lookbackDays: number;
  minVolumeExpansion: number;
  minBodySize: number;
  min10DayReturn: number;
  max10DayReturn: number;
  minTrendScore: number;
  stopLossPct: number;
  takeProfitPct: number;
  weights: ScoreWeights;
  backtestDays: number;
  /** 买入方式：close=T日收盘买入（默认），breakout=突破前高时买入，gapUp=仅跳空高开时开盘价买入 */
  entryMode?: "close" | "breakout" | "gapUp";
  /** 突破买入时参考前几日高点，默认同 lookbackDays */
  entryLookbackDays?: number;
  /** 突破买入触发价相对于前高的倍数，默认 1.001 */
  entryBreakoutMult?: number;
  /** 市场情绪过滤：上涨家数超过此值时跳过当日全部信号 */
  maxAdvancers?: number;
  /** 市场情绪过滤：涨停家数超过此值时跳过当日全部信号 */
  maxLimitUp?: number;
}

export interface SubScores {
  trend: number;
  breakout: number;
  volume: number;
  /** 行业分缺失时为 null，避免用 50 做静默兜底 */
  sector: number | null;
}

export interface BacktestStats {
  totalSignals: number;
  winRateOpen: number;
  winRateClose: number;
  avgReturnOpen: number;
  avgReturnClose: number;
  maxDrawdownOpen: number;
  profitLossRatio: number;
}

export interface Candidate {
  ticker: string;
  name: string;
  industry: string;
  close: number;
  ma5: number;
  ma10: number;
  ma20: number;
  return10d: number;
  distanceToHigh: number;
  bodySize: number;
  volumeExpansion: number;
  scores: SubScores;
  totalScore: number;
  /** 实际买入价（breakout 模式下可能低于收盘价） */
  entryPrice: number;
  backtest: BacktestStats;
}

export interface ScreenResult {
  tradeDate: string;
  totalScreened: number;
  avgScore: number;
  candidates: Candidate[];
}

export interface MarketBreadth {
  advancers: number;
  decliners: number;
  flat: number;
  limitUp: number;
  limitDown: number;
}

export interface WalkForwardSignal {
  date: string;
  exitDate: string;
  ticker: string;
  name: string;
  industry: string;
  close: number;
  nextOpen: number;
  nextClose: number;
  return10d: number;
  distanceToHigh: number;
  bodySize: number;
  volumeExpansion: number;
  scores: SubScores;
  totalScore: number;
  /** 实际成交价（breakout 模式下为突破价/T日开盘价） */
  entryPrice: number;
  openReturn: number;
  closeReturn: number;
  breadth: MarketBreadth;
}

export interface SegmentStats {
  count: number;
  winRateOpen: number;
  winRateClose: number;
  avgOpenReturn: number;
  avgCloseReturn: number;
  maxDrawdownOpen: number;
}

export interface WalkForwardResult {
  params: ScreenerConfig;
  totalSignals: number;
  overall: SegmentStats;
  byScoreRange: { range: string; stats: SegmentStats }[];
  byTrendScore: { range: string; stats: SegmentStats }[];
  byBreakoutScore: { range: string; stats: SegmentStats }[];
  byDistanceToHigh: { range: string; stats: SegmentStats }[];
  byReturn10d: { range: string; stats: SegmentStats }[];
  signals: WalkForwardSignal[];
}
