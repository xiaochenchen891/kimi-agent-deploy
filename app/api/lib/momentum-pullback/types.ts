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
  /** 买入方式：close=T日收盘买入（默认），breakout=突破前高时买入，gapUp=仅跳空高开时开盘价买入，breakoutSetup=用T-1数据预判T日突破预埋单 */
  entryMode?: "close" | "breakout" | "gapUp" | "breakoutSetup";
  /** 突破买入时参考前几日高点，默认同 lookbackDays */
  entryLookbackDays?: number;
  /** 突破买入触发价相对于前高的倍数，默认 1.001 */
  entryBreakoutMult?: number;
  /** 市场情绪过滤：上涨家数超过此值时跳过当日全部信号 */
  maxAdvancers?: number;
  /** 市场情绪过滤：涨停家数超过此值时跳过当日全部信号 */
  maxLimitUp?: number;
  /** 排除 ST/*ST/退市股票 */
  excludeSt?: boolean;
  /** 最小股价，低于此价格的标的剔除 */
  minPrice?: number;
  /** 排除涨停/买不到的股票（收盘价接近最高价且涨幅 ≥9.8%） */
  excludeLimitUp?: boolean;
  /** 退出方式：nextClose=T+1 收盘退出，nextOpen=T+1 开盘即卖出，sameDay=T 日盘中止盈止损后收盘退出 */
  exitMode?: "nextClose" | "nextOpen" | "sameDay";
  /** 收盘价需达到前高（含当天）的最小比例，默认 0.999 */
  minCloseToHighRatio?: number;
  /** 入选最低总分，低于此值不进入候选 */
  minTotalScore?: number;
  /** 行业分最低百分位（0-100），低于此百分位的行业剔除；null 时认为未命中 */
  minIndustryRankPct?: number;
  /** 市场情绪过滤：上涨家数占比低于此值时跳过当日全部信号 */
  minMarketAdvancerRatio?: number;
  /** 最小成交额（元），低于此值的标的剔除 */
  minAmount?: number;
  /** 最大买入参考价跳空百分比（相对于开盘价），超过则剔除 */
  maxEntryGapPct?: number;
  /** 近 5 日涨停惩罚分数，默认 30 */
  limitUpPenalty?: number;
  /** 突破预埋模式下，T-1 收盘价距离前高的最小触发距离（%），默认 0.5 */
  minSetupGapPct?: number;
  /** 突破预埋模式下，T-1 收盘价距离前高的最大触发距离（%），默认 5 */
  maxSetupGapPct?: number;
  /** 突破预埋模式下，T 日跌破 T-1 低点是否放弃买入，默认 false */
  stopLossLow?: boolean;
  /** 突破预埋模式下，T 日成交量相对 T-1 的最小倍数，默认 0 表示不限制 */
  breakoutVolumeRatio?: number;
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
  /** 是否出现在昨日预埋单列表中 */
  fromYesterdaySetup?: boolean;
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
  open: number;
  high: number;
  amount: number;
  prevClose: number;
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

export interface TomorrowSetup {
  setupDate: string;
  baseDate: string;
  ticker: string;
  name: string;
  industry: string;
  baseClose: number;
  baseOpen: number;
  triggerPrice: number;
  triggerGapPct: number;
  openTriggerGapPct: number;
  return10d: number;
  volumeExpansion: number;
  scores: SubScores;
  totalScore: number;
  operability: "条件单可买" | "高开慎追" | "已涨停/放弃";
}

export interface SetupBacktestSignal {
  baseDate: string;
  setupDate: string;
  ticker: string;
  name: string;
  industry: string;
  baseClose: number;
  triggerPrice: number;
  triggerGapPct: number;
  openTriggerGapPct: number;
  totalScore: number;
  scores: SubScores;
  tOpen: number;
  tHigh: number;
  tClose: number;
  nextOpen: number;
  nextClose: number;
  hit: boolean;
  tReturn: number; // (T日收盘价 - T-1收盘价) / T-1收盘价
  hitReturn: number; // 若触发，按触发价买入后T日收盘收益
  nextOpenReturn: number; // 若触发，按触发价买入后T+1开盘卖出收益
  nextCloseReturn: number; // 若触发，按触发价买入后T+1收盘卖出收益
}

export interface SetupBacktestResult {
  params: ScreenerConfig;
  totalSetups: number;
  hitCount: number;
  hitRate: number;
  avgTReturn: number;
  avgHitReturn: number;
  avgNextOpenReturn: number;
  avgNextCloseReturn: number;
  nextOpenWinRate: number;
  nextCloseWinRate: number;
  byScoreRange: { range: string; count: number; hitCount: number; hitRate: number; avgReturn: number; avgNextOpenReturn: number; avgNextCloseReturn: number; nextOpenWinRate: number; nextCloseWinRate: number }[];
  byTriggerGap: { range: string; count: number; hitCount: number; hitRate: number; avgReturn: number; avgNextOpenReturn: number; avgNextCloseReturn: number; nextOpenWinRate: number; nextCloseWinRate: number }[];
  signals: SetupBacktestSignal[];
}
