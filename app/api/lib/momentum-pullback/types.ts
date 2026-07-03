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
  /** 仅返回量能分在此区间内的信号 */
  minVolumeScore?: number;
  maxVolumeScore?: number;
  /** 仅返回收盘价距 MA10 不低于此值的信号 */
  minDistanceToMa10?: number;
  /** 仅返回趋势分不低于此值的信号 */
  minTrendScore?: number;
  /** 仅返回 K 线实体在此区间内的信号 */
  minBodySize?: number;
  maxBodySize?: number;
  /** 市场情绪过滤：上涨家数超过此值时跳过当日全部信号 */
  maxAdvancers?: number;
  /** 市场情绪过滤：涨停家数超过此值时跳过当日全部信号 */
  maxLimitUp?: number;
  /** T+1 开盘跌幅超过此百分比时放弃买入（执行时过滤） */
  maxT1OpenDropPct?: number;
  /** T+1 收盘涨幅超过此百分比时放弃买入（执行时过滤） */
  maxT1CloseReturnPct?: number;
  /** T+1 收盘跌幅超过此百分比时放弃买入（执行时过滤） */
  minT1CloseReturnPct?: number;
}

export interface PatternInfo {
  type: "small_bull" | "fake_bear" | "doji" | "strong_trend" | "none";
  label: string;
}

export interface SubScores {
  trend: number;
  pullback: number;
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
  exitDate2: string;
  ticker: string;
  name: string;
  industry: string;
  close: number;
  nextOpen: number;
  nextClose: number;
  nextNextOpen: number;
  nextNextClose: number;
  return10d: number;
  distanceToMa10: number;
  bodySize: number;
  upperShadow: number;
  pattern: PatternInfo;
  scores: SubScores;
  totalScore: number;
  openReturn: number;
  closeReturn: number;
  delayedOpenReturn: number;
  delayedCloseReturn: number;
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
  /** T+1尾盘买入，T+2卖出 */
  delayedOverall: SegmentStats;
  byPattern: Record<string, SegmentStats>;
  byScoreRange: { range: string; stats: SegmentStats }[];
  byTrendScore: { range: string; stats: SegmentStats }[];
  byPullbackScore: { range: string; stats: SegmentStats }[];
  byDistanceToMa10: { range: string; stats: SegmentStats }[];
  byReturn10d: { range: string; stats: SegmentStats }[];
  signals: WalkForwardSignal[];
}
