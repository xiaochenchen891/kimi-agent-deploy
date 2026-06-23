export type CompositeDimensionName =
  | "citicFutures"
  | "northbound"
  | "margin"
  | "futuresBasis"
  | "marketBreadth";

export type SourceStatus = "ok" | "error";

export interface CompositeDimension {
  name: CompositeDimensionName;
  label: string;
  value: number;
  unit: string;
  score: number; // -100 ~ +100
  weight: number;
  status: SourceStatus;
  evidence: string;
}

export type MarketSignal = "strong_bull" | "bull" | "neutral" | "bear" | "strong_bear";
export type MainForceDirection = "inflow" | "outflow" | "neutral";

export interface MarketCompositeResult {
  date: string;
  compositeScore: number;
  signal: MarketSignal;
  signalLabel: string;
  mainForce: MainForceDirection;
  mainForceLabel: string;
  changeFromPrev: number | null;
  dimensions: CompositeDimension[];
  sourceStatus: Record<string, SourceStatus>;
}

export interface RawDimension {
  value: number;
  unit: string;
  status: SourceStatus;
  evidence: string;
}
