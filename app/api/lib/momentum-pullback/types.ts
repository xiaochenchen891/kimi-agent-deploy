/**
 * 动量回踩选股（45°均线强势股低吸）类型定义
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
  pullback: number;
  volume: number;
  sector: number;
}

export interface ScreenerConfig {
  tradeDate: string;
  universeSize: number;
  topCount: number;
  minSlopeAngle: number;
  maxDistanceToMa10: number;
  idealBodySize: number;
  maxUpperShadow: number;
  min10DayReturn: number;
  max10DayReturn: number;
  weights: ScoreWeights;
  backtestDays: number;
  /** 仅返回回踩分不低于此值的信号 */
  minPullbackScore?: number;
  /** 仅返回指定形态的信号 */
  allowedPatterns?: PatternInfo["type"][];
}

export interface PatternInfo {
  type: "small_bull" | "fake_bear" | "doji" | "strong_trend" | "none";
  label: string;
}

export interface SubScores {
  trend: number;
  pullback: number;
  volume: number;
  sector: number;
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
  distanceToMa10: number;
  bodySize: number;
  upperShadow: number;
  pattern: PatternInfo;
  scores: SubScores;
  totalScore: number;
  backtest: BacktestStats;
}

export interface ScreenResult {
  tradeDate: string;
  totalScreened: number;
  avgScore: number;
  candidates: Candidate[];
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
  distanceToMa10: number;
  bodySize: number;
  upperShadow: number;
  pattern: PatternInfo;
  scores: SubScores;
  totalScore: number;
  openReturn: number;
  closeReturn: number;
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
  byPattern: Record<string, SegmentStats>;
  byScoreRange: { range: string; stats: SegmentStats }[];
  byTrendScore: { range: string; stats: SegmentStats }[];
  byPullbackScore: { range: string; stats: SegmentStats }[];
  byDistanceToMa10: { range: string; stats: SegmentStats }[];
  byReturn10d: { range: string; stats: SegmentStats }[];
  signals: WalkForwardSignal[];
}
