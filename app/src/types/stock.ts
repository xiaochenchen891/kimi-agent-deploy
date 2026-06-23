export interface EarlyWarning {
  level: "critical" | "warning" | "caution";
  type: string;
  msg: string;
  whyBrief: string;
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
