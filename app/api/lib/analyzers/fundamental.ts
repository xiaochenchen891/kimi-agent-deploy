/**
 * 基本面分析器
 * 基于 Tushare 财务指标计算公司基本面与行业相对评分。
 */

import { getFundamentalScoringConfig } from "../config/fundamental-scoring-config";

export interface FundamentalData {
  ticker: string;
  name?: string;
  industry?: string;
  latestIndicator?: {
    annDate: string;            // 公告日期 YYYYMMDD
    endDate: string;            // 报告期 YYYYMMDD
    qSalesYoy?: number;         // 营业总收入同比增长率
    qProfitYoy?: number;        // 净利润同比增长率
    qOpProfitYoy?: number;      // 营业利润同比增长率
    roe?: number;               // 净资产收益率
    grossprofitMargin?: number; // 毛利率
    netprofitMargin?: number;   // 净利率
    debtToAssets?: number;      // 资产负债率
    ocfps?: number;             // 每股经营现金流
    eps?: number;               // 基本每股收益
  } | null;
  forecast?: {
    annDate: string;
    type?: string;              // 预增/预减等
    pChangeMin?: number;
    pChangeMax?: number;
  } | null;
  express?: {
    annDate: string;
    endDate: string;
    revenueYoy?: number;        // 营业收入同比
    profitYoy?: number;         // 净利润同比
  } | null;
  industryAvg?: {
    roe?: number;
    qProfitYoy?: number;
    grossprofitMargin?: number;
    netprofitMargin?: number;
  } | null;
}

export interface FundamentalAnalysis {
  score: number;        // 0-100，越高基本面越好
  growthScore: number;  // 成长分 0-100
  qualityScore: number; // 盈利质量分 0-100
  valueScore: number;   // 估值/安全分 0-100
  evidence: string[];
}

function safeNum(n: number | undefined | null): number | null {
  if (n === undefined || n === null || Number.isNaN(n)) return null;
  return n;
}

export function analyzeFundamental(data: FundamentalData | null): FundamentalAnalysis {
  const cfg = getFundamentalScoringConfig();

  if (!data || !data.latestIndicator) {
    return {
      score: cfg.neutralScore,
      growthScore: cfg.neutralScore,
      qualityScore: cfg.neutralScore,
      valueScore: cfg.neutralScore,
      evidence: ["暂无最新财务指标，基本面按中性处理"],
    };
  }

  const ind = data.latestIndicator;
  const evidence: string[] = [];
  let growthScore = cfg.neutralScore;
  let qualityScore = cfg.neutralScore;
  let valueScore = cfg.neutralScore;

  // 成长性
  const salesYoy = safeNum(ind.qSalesYoy);
  const profitYoy = safeNum(ind.qProfitYoy);
  const opProfitYoy = safeNum(ind.qOpProfitYoy);

  const g = cfg.growth;
  if (salesYoy !== null && profitYoy !== null) {
    if (profitYoy > g.salesProfit.high.profitYoyMin && salesYoy > g.salesProfit.high.salesYoyMin) {
      growthScore += g.salesProfit.high.delta;
      evidence.push(`高成长：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else if (profitYoy > g.salesProfit.medium.profitYoyMin && salesYoy > g.salesProfit.medium.salesYoyMin) {
      growthScore += g.salesProfit.medium.delta;
      evidence.push(`稳健增长：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else if (profitYoy < g.salesProfit.low.profitYoyMax || salesYoy < g.salesProfit.low.salesYoyMax) {
      growthScore += g.salesProfit.low.delta;
      evidence.push(`增长承压：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else {
      evidence.push(`增长平稳：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    }
  }

  if (opProfitYoy !== null) {
    if (opProfitYoy > g.opProfitYoy.good.min) {
      growthScore += g.opProfitYoy.good.delta;
      evidence.push(`营业利润同比 ${opProfitYoy.toFixed(1)}%，经营质量较好`);
    } else if (opProfitYoy < g.opProfitYoy.bad.max) {
      growthScore += g.opProfitYoy.bad.delta;
      evidence.push(`营业利润同比 ${opProfitYoy.toFixed(1)}%，主营承压`);
    }
  }

  // 业绩预告
  const fc = data.forecast;
  if (fc && fc.pChangeMax !== undefined) {
    const mid = ((fc.pChangeMin ?? fc.pChangeMax) + fc.pChangeMax) / 2;
    if (mid > g.forecast.high.min) {
      growthScore += g.forecast.high.delta;
      evidence.push(`业绩预告：净利润预增中值 ${mid.toFixed(1)}%，利好`);
    } else if (mid > g.forecast.medium.min) {
      growthScore += g.forecast.medium.delta;
      evidence.push(`业绩预告：净利润预增中值 ${mid.toFixed(1)}%`);
    } else if (mid < g.forecast.bad.max) {
      growthScore += g.forecast.bad.delta;
      evidence.push(`业绩预告：净利润预减中值 ${Math.abs(mid).toFixed(1)}%，利空`);
    }
  }

  // 业绩快报
  const ex = data.express;
  if (ex && ex.profitYoy !== undefined) {
    if (ex.profitYoy > g.express.good.min) {
      growthScore += g.express.good.delta;
      evidence.push(`业绩快报：净利润同比 ${ex.profitYoy.toFixed(1)}%`);
    } else if (ex.profitYoy < g.express.bad.max) {
      growthScore += g.express.bad.delta;
      evidence.push(`业绩快报：净利润同比 ${ex.profitYoy.toFixed(1)}%，承压`);
    }
  }

  // 盈利能力
  const q = cfg.quality;
  const roe = safeNum(ind.roe);
  const gross = safeNum(ind.grossprofitMargin);
  const net = safeNum(ind.netprofitMargin);

  if (roe !== null) {
    if (roe > q.roe.excellent.min) {
      qualityScore += q.roe.excellent.delta;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力优秀`);
    } else if (roe > q.roe.good.min) {
      qualityScore += q.roe.good.delta;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力良好`);
    } else if (roe < q.roe.weak.max) {
      qualityScore += q.roe.weak.delta;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力偏弱`);
    } else {
      evidence.push(`ROE ${roe.toFixed(1)}%`);
    }
  }

  if (gross !== null && net !== null) {
    if (gross > q.margins.excellent.grossMin && net > q.margins.excellent.netMin) {
      qualityScore += q.margins.excellent.delta;
      evidence.push(`毛利率 ${gross.toFixed(1)}%、净利率 ${net.toFixed(1)}%，盈利空间充足`);
    } else if (net < q.margins.weakNet.max) {
      qualityScore += q.margins.weakNet.delta;
      evidence.push(`净利率 ${net.toFixed(1)}%，利润空间较薄`);
    }
  }

  // 行业对比
  const avg = data.industryAvg;
  if (avg && roe !== null && avg.roe !== undefined) {
    if (roe > avg.roe * q.industryRoe.outperformRatio) {
      qualityScore += q.industryRoe.delta;
      evidence.push(`ROE 高于行业平均 ${avg.roe.toFixed(1)}%`);
    } else if (roe < avg.roe * q.industryRoe.underperformRatio) {
      qualityScore -= q.industryRoe.delta;
      evidence.push(`ROE 低于行业平均 ${avg.roe.toFixed(1)}%`);
    }
  }
  if (avg && profitYoy !== null && avg.qProfitYoy !== undefined) {
    if (profitYoy > avg.qProfitYoy * g.industryProfitYoy.outperformRatio) {
      growthScore += g.industryProfitYoy.delta;
      evidence.push(`净利润增速显著高于行业平均 ${avg.qProfitYoy.toFixed(1)}%`);
    }
  }

  // 财务安全/现金流
  const v = cfg.value;
  const debt = safeNum(ind.debtToAssets);
  const ocfps = safeNum(ind.ocfps);
  const eps = safeNum(ind.eps);

  if (debt !== null) {
    if (debt < v.debtToAssets.low.max) {
      valueScore += v.debtToAssets.low.delta;
      evidence.push(`资产负债率 ${debt.toFixed(1)}%，财务结构稳健`);
    } else if (debt > v.debtToAssets.high.min) {
      valueScore += v.debtToAssets.high.delta;
      evidence.push(`资产负债率 ${debt.toFixed(1)}%，杠杆偏高`);
    } else {
      evidence.push(`资产负债率 ${debt.toFixed(1)}%`);
    }
  }

  if (ocfps !== null && eps !== null && eps > 0) {
    if (ocfps > eps * v.ocfps.strongRatio) {
      valueScore += v.ocfps.positiveDelta;
      evidence.push(`每股经营现金流 ${ocfps.toFixed(2)} 元，盈利含金量高`);
    } else if (ocfps < 0) {
      valueScore += v.ocfps.negativeDelta;
      evidence.push(`每股经营现金流为负，盈利质量存疑`);
    }
  }

  growthScore = Math.max(cfg.scoreClamp.min, Math.min(cfg.scoreClamp.max, growthScore));
  qualityScore = Math.max(cfg.scoreClamp.min, Math.min(cfg.scoreClamp.max, qualityScore));
  valueScore = Math.max(cfg.scoreClamp.min, Math.min(cfg.scoreClamp.max, valueScore));

  const w = cfg.dimensionWeights;
  const score = Math.round(growthScore * w.growth + qualityScore * w.quality + valueScore * w.value);

  return {
    score,
    growthScore,
    qualityScore,
    valueScore,
    evidence,
  };
}
