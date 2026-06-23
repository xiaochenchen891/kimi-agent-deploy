export type ActionType = "strong_buy" | "buy" | "hold" | "reduce" | "sell";

export type DecisionDimension = "technical" | "sentiment" | "fundamental" | "risk";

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

export interface DecisionFactor {
  dimension: DecisionDimension;
  direction: "bullish" | "bearish" | "neutral";
  score: number;
  contribution: number;
  text: string;
}

export interface EarlyWarningInput {
  level: "critical" | "warning" | "caution";
  type: string;
  msg: string;
}

export interface RiskContext {
  riskScore: number;
  warnings: EarlyWarningInput[];
  totalPositionPct: number;
  maxTotalPositionPct?: number;
  stopLossPrice?: number;
  /** 前端计算的 6/9 维风险评分，供 AI 解读时参考 */
  dim?: StockDimension;
  /** 前端识别出的技术信号（如 RSI 超买、MACD 红柱放大等） */
  signals?: string[];
  /** 前端识别出的风险因子描述 */
  riskFactors?: string[];
  /** 前端预测评分（15-95） */
  predScore?: number;
  /** 前导入场区域/关键价位建议文本 */
  entryZone?: string;
}

export interface RiskCheckResult {
  riskScore: number;
  warningLabels: string[];
  messages: string[];
  suggestedAction: ActionType;
  suggestedTargetPct: number;
}

export interface DataQualityReport {
  healthy: boolean;
  issues: string[];
  lastTradeDate: string;
  daysSinceLastTrade: number;
  sourceCount: number;
  priceDiscrepancy?: boolean;
}

export type MarketStressLevel = "normal" | "elevated" | "extreme";

export interface DecisionWeights {
  technical: number;
  sentiment: number;
  fundamental: number;
}

export interface MarketStress {
  level: MarketStressLevel;
  reasons: string[];
  individualLimitMove: boolean;
}

export interface SignalArbitration {
  consistencyScore: number;
  reliabilityWeights: {
    technical: number;
    sentiment: number;
    fundamental: number;
    risk: number;
  };
  conservativeAction: ActionType;
  reasons: string[];
}

export interface TechnicalDimensionScore {
  name: string;
  weight: number;
  score: number | null;
  evidence: string;
}

export interface TechnicalBreakdown {
  total: number;
  dimensions: TechnicalDimensionScore[];
}

export interface DecisionOutput {
  action: ActionType;
  actionLabel: string;
  targetPositionPct: number;
  /** 融合风控/市场压力后的最终可执行建议（界面主建议） */
  finalAction: ActionType;
  /** 融合风控/市场压力后的最终建议标签 */
  finalActionLabel: string;
  /** 融合风控/市场压力后的最终目标仓位 */
  finalTargetPositionPct: number;
  confidence: number;
  riskLevel: "low" | "medium" | "high";
  compositeScore: number;
  dimension: {
    technical: number;
    sentiment?: number;
    fundamental?: number;
  };
  /** 前端计算的 6/9 维风险评分，AI 解读的重要输入 */
  dim?: StockDimension;
  /** 前端识别出的技术信号 */
  signals?: string[];
  /** 前端识别出的风险因子描述 */
  riskFactors?: string[];
  /** 前端预测评分（15-95） */
  predScore?: number;
  /** 前导入场区域/关键价位建议文本 */
  entryZone?: string;
  /** 技术面得分拆解：展示每个维度的真实得分与权重 */
  technicalBreakdown: TechnicalBreakdown;
  /** 技术面数据可用性说明：哪些维度因数据不足未参与计算 */
  dataIntegrity?: {
    unavailable: string[];
    reasons: string[];
  };
  levels: {
    addPrice: number;
    reducePrice: number;
    exitPrice: number;
    support: number;
    resistance: number;
    stopLoss: number;
  };
  evidence: string[];
  trigger: string;
  /** 决策生成时间（ISO 8601） */
  dataAt: string;
  /** 各维度对最终动作的拆解 */
  factors: DecisionFactor[];
  /** 当技术/情绪/基本面信号分歧较大时的提示 */
  conflictWarning?: string;
  /** 风控检查与保守建议（软提示方案：原始建议不变，但提示风险） */
  riskCheck: RiskCheckResult;
  /** 数据质量报告 */
  dataQuality: DataQualityReport;
  /** 市场压力状态 */
  marketStress: MarketStress;
  /** 信号一致性仲裁结果 */
  arbitration: SignalArbitration;
  /** 本次决策实际使用的动态权重 */
  weights: DecisionWeights;
}

export interface BacktestResult {
  ticker: string;
  days: number;
  totalReturnPct: number;
  annualizedReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  tradeCount: number;
  equityCurve: { day: number; equity: number }[];
  // 做T回测对比指标
  corePositionPct: number;
  buyAndHoldReturnPct: number;
  coreReturnPct: number;
  excessReturnPct: number;
  txCostPct: number;
  trades: {
    day: number;
    action: ActionType;
    actionLabel: string;
    price: number;
    next1dReturnPct: number;
    signalReturnPct: number;
    positionPctBefore: number;
    positionPctAfter: number;
    txCostPct: number;
  }[];
}

export interface AccuracySummary {
  overall: { total: number; correct: number; accuracy: number; pending: number };
  byTicker: { ticker: string; total: number; correct: number; pending: number; accuracy: number }[];
}
