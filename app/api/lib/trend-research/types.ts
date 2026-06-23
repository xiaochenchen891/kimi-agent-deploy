/**
 * 趋势研究模块类型定义
 */

export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  amount: number;
}

export type PivotType = "peak" | "trough";

export interface Pivot {
  index: number;
  date: string;
  price: number;
  type: PivotType;
}

export type TrendDirection = "up" | "down";

export interface Trend {
  direction: TrendDirection;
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

export interface HHHLResult {
  /** 最近两个高点：抬高（HH）/ 降低（LH）/ 不足两个高点 */
  highStructure: "HH" | "LH" | "unknown";
  /** 最近两个低点：抬高（HL）/ 降低（LL）/ 不足两个低点 */
  lowStructure: "HL" | "LL" | "unknown";
}

export interface TechTrendScoreDetails {
  maScore: number;
  zigzagScore: number;
  cycleScore: number;
  volumeScore: number;
  currentTrend: TrendDirection;
  currentTrendDays: number;
  currentTrendReturnPct: number;
  maValues: Record<number, number>;
  hhhl: HHHLResult;
  atr14: number;
  /** 个股 N 日收益 - 板块 N 日收益，单位 % */
  relativeStrengthPct: number | null;
  dataFreshnessDays: number;
}

export interface TrendResearchResult {
  ticker: string;
  /** 技术面趋势方向值 0-100 */
  techScore: number;
  /** 情绪面评分 0-100 */
  sentimentScore: number;
  /** 基本面评分 0-100 */
  fundamentalScore: number;
  /** 均衡风格综合分 0-100 */
  compositeScore: number;
  /** up / down / sideways */
  trend: TrendDirection | "sideways";
  details: TechTrendScoreDetails;
  updatedAt: string;
}
