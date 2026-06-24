export type SignalDimension = "price" | "momentum" | "divergence" | "volume" | "position" | "neutral";

export interface EarlyWarning {
  level: "critical" | "warning" | "caution";
  type: string;
  msg: string;
  whyBrief: string;
  /** 信号方向：top=见顶/下跌预警，bottom=企稳/反弹预警，neutral=中性趋势提示 */
  category?: "top" | "bottom" | "neutral";
  /** 信号维度：price=价格结构/K线形态，momentum=动量指标，divergence=背离，volume=量能，position=位置/乖离/布林带，neutral=中性提示 */
  dimension?: SignalDimension;
}

export interface StockDimension {
  bias: number;
  rsi: number;
  up: number;
  vol: number;
  bb: number;
  macd: number;
  macdHist: number;
  kdj: number;
  obv: number;
  adx: number;
}

export interface Stock {
  name: string;
  ticker: string;
  sector: string;
  close: number;
  prevClose: number;
  ret1d: number;
  ret5d: number;
  ret20d: number;
  ma5: number;
  ma10: number;
  ma20: number;
  bias5: number;
  bias20: number;
  rsi: number;
  macd: number;
  macdDea: number;
  macdHist: number;
  macdCross?: "golden" | "dead";
  kdjK: number | null;
  kdjD: number | null;
  kdjJ: number | null;
  kdjCross?: "golden" | "dead";
  obv: number;
  obvMa5: number;
  obvMa10: number;
  pdi: number | null;
  mdi: number | null;
  adx: number | null;
  adxr: number | null;
  volRatio: number;
  bbPos: number;
  consecutive: number;
  predScore: number;
  riskScore: number;
  signals: string[];
  riskFactors: string[];
  entryZone: string;
  dim: StockDimension;
  warnings?: EarlyWarning[];
  /** 见顶/下跌风险信号（已分类，便于卡片直接展示） */
  topSignals?: EarlyWarning[];
  /** 企稳/反弹信号（已分类，便于卡片直接展示） */
  bottomSignals?: EarlyWarning[];
  isPlaceholder?: boolean;
  // 统一的关键价位（由 recalcFromHistory / decision-engine 统一计算）
  support?: number;
  resistance?: number;
  addPrice?: number;
  reducePrice?: number;
  exitPrice?: number;
  stopLoss?: number;
  addZoneLow?: number;
  addZoneHigh?: number;
}

export type StockInput = Pick<Stock, "name" | "ticker" | "sector">;
