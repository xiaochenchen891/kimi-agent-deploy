/**
 * 技术面分析器（维度化加权评分）
 *
 * 把技术面拆成 5 个独立维度，每个维度内部 0-100 分，再按权重汇总。
 * 避免同一类信号反复扣分/加分，得分结构更清晰、可解释。
 */

import { calcKeyLevels } from "@/lib/levels";
import { getSectorTechnicalThresholds } from "@/lib/config/technical-config";
import type { TechnicalThresholds } from "@/lib/config/technical-config";
import { getTechnicalScoringConfig } from "../config/technical-scoring-config";
import type { TechnicalScoringConfig } from "../config/technical-scoring-config";

export interface WarningItem {
  level: "critical" | "warning" | "caution";
  type: string;
  msg: string;
}

export interface TechnicalInput {
  prices: number[];          // 收盘价序列，按时间升序（仅用于关键价位）
  volumes: number[];         // 成交量序列（仅用于关键价位）
  close: number;             // 最新收盘价（仅用于关键价位）
  ticker?: string;           // 股票代码，用于按板块动态调整关键价位百分比
  sector?: string;           // 板块，用于识别银行等低波动板块
  rsi: number | null;
  macd: number | null;
  macdDea?: number | null;
  macdHist?: number | null;
  macdCross?: "golden" | "dead" | "none" | null;
  kdjK?: number | null;
  kdjD?: number | null;
  kdjJ?: number | null;
  kdjCross?: "golden" | "dead" | "none" | null;
  obv?: number | null;
  obvMa5?: number | null;
  pdi?: number | null;
  mdi?: number | null;
  adx?: number | null;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  volRatio: number | null;
  ret1d: number | null;
  ret5d: number | null;
  bbPos: number | null;
  bias5: number | null;
  warnings?: WarningItem[];
  /** 趋势研究技术面评分（0-100），传入后会按权重融合到技术面得分 */
  trendResearchTechScore?: number;
  /** 趋势研究评分融合权重，默认 30% */
  trendResearchWeight?: number;
  // 以下字段已被移除，不再参与技术面评分：
  // - ret20d：长期涨幅对短线操作参考性弱，且未被使用
  // - bias20：与 bias5 高度相关，容易造成重复计分
  // - consecutive：已通过 dim.up / riskScore 体现，避免在技术预警维度重复扣分
}

export interface PriceLevels {
  support: number;
  resistance: number;
  addPrice: number;
  reducePrice: number;
  exitPrice: number;
  stopLoss: number;
}

export interface TechnicalAnalysis {
  score: number;        // 0-100，越高越偏多；基于可用维度加权，dataIntegrity 标记缺失维度
  trend: "up" | "down" | "sideways";
  levels: PriceLevels;
  evidence: string[];
  breakdown: {
    total: number;
    dimensions: { name: string; weight: number; score: number | null; evidence: string }[];
  };
  dataIntegrity: {
    unavailable: string[];
    reasons: string[];
  };
}

const LEVEL_RANK = { critical: 3, warning: 2, caution: 1 };

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

interface DimensionResult {
  score: number | null;
  evidence: string;
}

function scoreTrend(
  ma5: number | null,
  ma10: number | null,
  ma20: number | null,
  adx: number | undefined | null,
  pdi: number | undefined | null,
  mdi: number | undefined | null,
  cfg: TechnicalThresholds,
  scoring: TechnicalScoringConfig,
): DimensionResult {
  if (ma5 === null || ma10 === null || ma20 === null) {
    return { score: null, evidence: "均线数据不足" };
  }
  let score = 50; // baseline-neutral: 数据可用性已在上方检查，50 为趋势维度中性基准
  const reasons: string[] = [];

  if (ma5 > ma10 && ma10 > ma20) {
    score = scoring.trend.baseScores.bull;
    reasons.push("均线多头排列");
  } else if (ma5 < ma10 && ma10 < ma20) {
    score = scoring.trend.baseScores.bear;
    reasons.push("均线空头排列");
  } else {
    score = scoring.trend.baseScores.neutral;
    reasons.push("均线缠绕");
  }

  if (adx !== undefined && adx !== null && adx > cfg.adx.trendStrong && pdi !== undefined && pdi !== null && mdi !== undefined && mdi !== null) {
    if (pdi > mdi) {
      score += scoring.trend.adxBoost;
      reasons.push(`ADX=${adx.toFixed(1)} 上升趋势强劲`);
    } else {
      score -= scoring.trend.adxBoost;
      reasons.push(`ADX=${adx.toFixed(1)} 下降趋势强劲`);
    }
  }

  score = clamp(score, 0, 100);
  return { score, evidence: reasons.join("，") };
}

function scoreMomentum(
  macd: number | null,
  macdDea: number | undefined | null,
  macdCross: "golden" | "dead" | "none" | undefined | null,
  kdjK: number | undefined | null,
  kdjD: number | undefined | null,
  kdjJ: number | undefined | null,
  kdjCross: "golden" | "dead" | "none" | undefined | null,
  cfg: TechnicalThresholds,
  scoring: TechnicalScoringConfig,
): DimensionResult {
  if (macd === null) {
    return { score: null, evidence: "MACD数据不足" };
  }
  let score = 50; // baseline-neutral: 数据可用性已在上方检查，50 为动量维度中性基准
  const reasons: string[] = [];

  // MACD 柱
  if (macd > cfg.macd.neutralThreshold) {
    score += scoring.momentum.macdBar.positive;
    reasons.push("MACD红柱");
  } else {
    score += scoring.momentum.macdBar.negative;
    reasons.push("MACD绿柱");
  }

  // MACD 金叉/死叉
  if (macdCross === "golden") {
    score += scoring.momentum.macdCross.golden;
    reasons.push("MACD金叉");
  } else if (macdCross === "dead") {
    score += scoring.momentum.macdCross.dead;
    reasons.push("MACD死叉");
  }

  // DIF-DEA 收敛：上涨动能减弱
  if (scoring.momentum.difDeaConvergence.enabled && macdDea !== undefined && macdDea !== null && macdDea !== 0) {
    const distance = ((macd - macdDea) / Math.abs(macdDea)) * 100;
    if (macd > cfg.macd.neutralThreshold && distance > 0 && distance < scoring.momentum.difDeaConvergence.maxDistancePct) {
      score += scoring.momentum.difDeaConvergence.delta;
      reasons.push("DIF-DEA收敛");
    }
  }

  // KDJ
  if (kdjCross === "golden") {
    score += scoring.momentum.kdjCross.golden;
    reasons.push(`KDJ金叉(K=${kdjK?.toFixed(1)},D=${kdjD?.toFixed(1)})`);
  } else if (kdjCross === "dead") {
    score += scoring.momentum.kdjCross.dead;
    reasons.push(`KDJ死叉(K=${kdjK?.toFixed(1)},D=${kdjD?.toFixed(1)})`);
  }

  if (kdjJ !== undefined && kdjJ !== null) {
    if (kdjJ > cfg.kdj.overbought) {
      score += scoring.momentum.kdjJ.overboughtDelta;
      reasons.push(`KDJ-J=${kdjJ.toFixed(1)}超买`);
    } else if (kdjJ < cfg.kdj.oversold) {
      score += scoring.momentum.kdjJ.oversoldDelta;
      reasons.push(`KDJ-J=${kdjJ.toFixed(1)}超卖`);
    }
  }

  score = clamp(score, 0, 100);
  return { score, evidence: reasons.join("，") };
}

function scoreOverboughtOversold(
  rsi: number | null,
  bias5: number | null,
  bbPos: number | null,
  cfg: TechnicalThresholds,
  scoring: TechnicalScoringConfig,
): DimensionResult {
  if (rsi === null || bias5 === null || bbPos === null) {
    return { score: null, evidence: "超买超卖数据不足" };
  }
  let score = 50; // baseline-neutral: 数据可用性已在上方检查，50 为超买超卖维度中性基准
  const reasons: string[] = [];

  // RSI：分段打分，避免非线性跳跃
  if (rsi >= cfg.rsi.overboughtCritical) {
    score += scoring.overboughtOversold.rsiDeltas.criticalOverbought;
    reasons.push(`RSI=${rsi.toFixed(1)}严重超买`);
  } else if (rsi >= cfg.rsi.overbought) {
    score += scoring.overboughtOversold.rsiDeltas.overbought;
    reasons.push(`RSI=${rsi.toFixed(1)}超买`);
  } else if (rsi <= cfg.rsi.oversoldCritical) {
    score += scoring.overboughtOversold.rsiDeltas.criticalOversold;
    reasons.push(`RSI=${rsi.toFixed(1)}严重超卖`);
  } else if (rsi <= cfg.rsi.oversold) {
    score += scoring.overboughtOversold.rsiDeltas.oversold;
    reasons.push(`RSI=${rsi.toFixed(1)}超卖`);
  }

  // 乖离率
  if (bias5 > cfg.bias5.overbought) {
    score += scoring.overboughtOversold.bias5Deltas.overbought;
    reasons.push(`乖离率${bias5.toFixed(1)}%偏高`);
  } else if (bias5 < cfg.bias5.oversold) {
    score += scoring.overboughtOversold.bias5Deltas.oversold;
    reasons.push(`乖离率${bias5.toFixed(1)}%偏低`);
  }

  // 布林带位置
  if (bbPos > cfg.bbPos.upperHigh) {
    score += scoring.overboughtOversold.bbPosDeltas.upper;
    reasons.push("接近布林带上轨");
  } else if (bbPos < cfg.bbPos.lowerExtreme) {
    score += scoring.overboughtOversold.bbPosDeltas.lower;
    reasons.push("接近布林带下轨");
  }

  score = clamp(score, 0, 100);
  return { score, evidence: reasons.join("，") };
}

function scoreVolumePrice(
  ret1d: number | null,
  ret5d: number | null,
  volRatio: number | null,
  obv: number | undefined | null,
  obvMa5: number | undefined | null,
  cfg: TechnicalThresholds,
  scoring: TechnicalScoringConfig,
): DimensionResult {
  if (ret1d === null || ret5d === null || volRatio === null) {
    return { score: null, evidence: "量价数据不足" };
  }
  let score = 50; // baseline-neutral: 数据可用性已在上方检查，50 为量价维度中性基准
  const reasons: string[] = [];

  // 量比配合
  if (volRatio > cfg.volRatio.high && ret1d > 0) {
    score += scoring.volumePrice.volRatioWithRet1d.highUp;
    reasons.push(`放量上涨（量比${volRatio.toFixed(2)}）`);
  } else if (volRatio < cfg.volRatio.low && ret1d > 0) {
    score += scoring.volumePrice.volRatioWithRet1d.lowUp;
    reasons.push(`缩量上涨（量比${volRatio.toFixed(2)}）`);
  } else if (volRatio > cfg.volRatio.high && ret1d < 0) {
    score += scoring.volumePrice.volRatioWithRet1d.highDown;
    reasons.push(`放量下跌（量比${volRatio.toFixed(2)}）`);
  } else if (volRatio < cfg.volRatio.low && ret1d < 0) {
    score += scoring.volumePrice.volRatioWithRet1d.lowDown;
    reasons.push(`缩量下跌（量比${volRatio.toFixed(2)}）`);
  }

  // OBV
  if (obv !== undefined && obv !== null && obvMa5 !== undefined && obvMa5 !== null) {
    if (ret1d > 0 && obv > obvMa5) {
      score += scoring.volumePrice.obv.bullish;
      reasons.push("OBV放量配合");
    } else if (ret1d > 0 && obv < obvMa5) {
      score += scoring.volumePrice.obv.bearish;
      reasons.push("价涨OBV背离");
    }
  }

  // 5日涨幅：短期过热/超卖
  if (ret5d > cfg.ret5d.largeRise) {
    score += scoring.volumePrice.ret5d.largeRise;
    reasons.push(`5日涨${ret5d.toFixed(1)}%`);
  } else if (ret5d < cfg.ret5d.largeFall) {
    score += scoring.volumePrice.ret5d.largeFall;
    reasons.push(`5日跌${ret5d.toFixed(1)}%`);
  }

  score = clamp(score, 0, 100);
  return { score, evidence: reasons.join("，") };
}

function warningDirection(w: WarningItem): "bullish" | "bearish" {
  const { type, msg } = w;
  if (type === "OBV背离") return msg.includes("跌破均线") ? "bearish" : "bullish";
  if (type === "趋势强化") return msg.includes("上升") ? "bullish" : "bearish";
  if (type === "布林带变盘") return msg.includes("上突破") ? "bullish" : "bearish";
  if (["KDJ金叉", "KDJ超卖"].includes(type)) return "bullish";
  return "bearish";
}

function scoreWarnings(warnings: WarningItem[], scoring: TechnicalScoringConfig): DimensionResult {
  if (warnings.length === 0) {
    return { score: 50, evidence: "暂无预警" };
  }

  // 同类型取最高级别；连涨天数已在风险分(dim.up/riskScore)中惩罚，避免技术面再扣一次
  const skipTypes = new Set(scoring.warnings.skipTypes);
  const byType = new Map<string, WarningItem>();
  for (const w of warnings) {
    if (skipTypes.has(w.type)) continue;
    const cur = byType.get(w.type);
    if (!cur || LEVEL_RANK[w.level] > LEVEL_RANK[cur.level]) {
      byType.set(w.type, w);
    }
  }

  if (byType.size === 0) {
    return { score: 50, evidence: "暂无非连涨类预警" };
  }

  let score = 50; // baseline-neutral: 无预警时中性基准，预警按方向加减分
  const reasons: string[] = [];
  for (const w of byType.values()) {
    const dir = warningDirection(w);
    const delta = scoring.warnings.levelDeltas[w.level];
    score += dir === "bullish" ? delta : -delta;
    reasons.push(`${w.level}:${w.type}`);
  }

  score = clamp(score, 0, 100);
  return { score, evidence: reasons.join("，") };
}

export function analyzeTechnical(input: TechnicalInput): TechnicalAnalysis {
  const {
    prices,
    volumes,
    close,
    ticker,
    sector,
    rsi,
    macd,
    macdDea,
    macdCross,
    kdjK,
    kdjD,
    kdjJ,
    kdjCross,
    obv,
    obvMa5,
    pdi,
    mdi,
    adx,
    ma5,
    ma10,
    ma20,
    volRatio,
    ret1d,
    ret5d,
    bbPos,
    bias5,
    warnings = [],
  } = input;

  const cfg = getSectorTechnicalThresholds(sector);
  const scoring = getTechnicalScoringConfig();
  const trendResult = scoreTrend(ma5, ma10, ma20, adx, pdi, mdi, cfg, scoring);
  const momentumResult = scoreMomentum(macd, macdDea, macdCross, kdjK, kdjD, kdjJ, kdjCross, cfg, scoring);
  const ooResult = scoreOverboughtOversold(rsi, bias5, bbPos, cfg, scoring);
  const vpResult = scoreVolumePrice(ret1d, ret5d, volRatio, obv, obvMa5, cfg, scoring);
  const warningResult = scoreWarnings(warnings, scoring);

  const weights = scoring.dimensionWeights;
  const trScore = input.trendResearchTechScore;
  const trWeight = Math.max(0, Math.min(1, input.trendResearchWeight ?? 0.30));
  const hasTrendResearch = trScore !== undefined && trWeight > 0;

  const baseDimensions = [
    { key: "trend", name: "趋势", weight: weights.trend, result: trendResult },
    { key: "momentum", name: "动量", weight: weights.momentum, result: momentumResult },
    { key: "overboughtOversold", name: "超买超卖", weight: weights.overboughtOversold, result: ooResult },
    { key: "volumePrice", name: "量价", weight: weights.volumePrice, result: vpResult },
    { key: "warnings", name: "技术预警", weight: weights.warnings, result: warningResult },
  ];

  const availableBaseDimensions = baseDimensions.filter((d) => d.result.score !== null);
  const unavailableBaseDimensions = baseDimensions.filter((d) => d.result.score === null);
  const unavailableReasons = unavailableBaseDimensions.map((d) => `${d.name}：${d.result.evidence}`);

  const totalBaseWeight = availableBaseDimensions.reduce((sum, d) => sum + d.weight, 0);
  const effectiveBaseWeight = hasTrendResearch ? Math.max(0, 1 - trWeight) : 1;
  const scale = totalBaseWeight > 0 ? effectiveBaseWeight / totalBaseWeight : 0;

  let score = 0;
  if (availableBaseDimensions.length > 0) {
    let weightedSum = 0;
    for (const d of availableBaseDimensions) {
      weightedSum += (d.result.score as number) * d.weight * scale;
    }
    if (hasTrendResearch) {
      weightedSum += trScore * trWeight;
    }
    score = Math.round(weightedSum);
  }

  // 趋势判断独立输出，用于展示和下游决策
  let trend: "up" | "down" | "sideways" = "sideways";
  if (ma5 !== null && ma10 !== null && ma20 !== null) {
    if (ma5 > ma10 && ma10 > ma20) trend = "up";
    else if (ma5 < ma10 && ma10 < ma20) trend = "down";
  }

  const dimensions = baseDimensions.map((d) => ({
    name: d.name,
    weight: d.weight * scale,
    score: d.result.score,
    evidence: d.result.evidence,
  }));
  if (hasTrendResearch) {
    dimensions.push({
      name: "趋势研究",
      weight: trWeight,
      score: trScore,
      evidence: `趋势模型技术面评分 ${trScore} 分`,
    });
  }

  const evidence = dimensions.map((d) => {
    const scoreText = d.score === null ? "数据未获取" : `${d.score}分`;
    return `${d.name}（${Math.round(d.weight * 100)}%）${scoreText}：${d.evidence}`;
  });
  evidence.push(`技术面综合得分：${score}分`);

  const levels = calcKeyLevels(prices, volumes, close, ticker, sector);

  return {
    score,
    trend,
    levels,
    evidence,
    breakdown: {
      total: score,
      dimensions,
    },
    dataIntegrity: {
      unavailable: unavailableBaseDimensions.map((d) => d.name),
      reasons: unavailableReasons,
    },
  };
}
