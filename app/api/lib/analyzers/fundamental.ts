/**
 * 基本面分析器
 * 基于 Tushare 财务指标计算公司基本面与行业相对评分。
 */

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
  if (!data || !data.latestIndicator) {
    return {
      score: 50,
      growthScore: 50,
      qualityScore: 50,
      valueScore: 50,
      evidence: ["暂无最新财务指标，基本面按中性处理"],
    };
  }

  const ind = data.latestIndicator;
  const evidence: string[] = [];
  let growthScore = 50;
  let qualityScore = 50;
  let valueScore = 50;

  // 成长性
  const salesYoy = safeNum(ind.qSalesYoy);
  const profitYoy = safeNum(ind.qProfitYoy);
  const opProfitYoy = safeNum(ind.qOpProfitYoy);

  if (salesYoy !== null && profitYoy !== null) {
    if (profitYoy > 30 && salesYoy > 20) {
      growthScore += 20;
      evidence.push(`高成长：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else if (profitYoy > 10 && salesYoy > 0) {
      growthScore += 10;
      evidence.push(`稳健增长：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else if (profitYoy < -10 || salesYoy < -10) {
      growthScore -= 15;
      evidence.push(`增长承压：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    } else {
      evidence.push(`增长平稳：营收同比 ${salesYoy.toFixed(1)}%，净利润同比 ${profitYoy.toFixed(1)}%`);
    }
  }

  if (opProfitYoy !== null) {
    if (opProfitYoy > 20) {
      growthScore += 5;
      evidence.push(`营业利润同比 ${opProfitYoy.toFixed(1)}%，经营质量较好`);
    } else if (opProfitYoy < -15) {
      growthScore -= 5;
      evidence.push(`营业利润同比 ${opProfitYoy.toFixed(1)}%，主营承压`);
    }
  }

  // 业绩预告
  const fc = data.forecast;
  if (fc && fc.pChangeMax !== undefined) {
    const mid = ((fc.pChangeMin ?? fc.pChangeMax) + fc.pChangeMax) / 2;
    if (mid > 50) {
      growthScore += 10;
      evidence.push(`业绩预告：净利润预增中值 ${mid.toFixed(1)}%，利好`);
    } else if (mid > 20) {
      growthScore += 5;
      evidence.push(`业绩预告：净利润预增中值 ${mid.toFixed(1)}%`);
    } else if (mid < -20) {
      growthScore -= 10;
      evidence.push(`业绩预告：净利润预减中值 ${Math.abs(mid).toFixed(1)}%，利空`);
    }
  }

  // 业绩快报
  const ex = data.express;
  if (ex && ex.profitYoy !== undefined) {
    if (ex.profitYoy > 20) {
      growthScore += 5;
      evidence.push(`业绩快报：净利润同比 ${ex.profitYoy.toFixed(1)}%`);
    } else if (ex.profitYoy < -10) {
      growthScore -= 5;
      evidence.push(`业绩快报：净利润同比 ${ex.profitYoy.toFixed(1)}%，承压`);
    }
  }

  // 盈利能力
  const roe = safeNum(ind.roe);
  const gross = safeNum(ind.grossprofitMargin);
  const net = safeNum(ind.netprofitMargin);

  if (roe !== null) {
    if (roe > 15) {
      qualityScore += 15;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力优秀`);
    } else if (roe > 8) {
      qualityScore += 7;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力良好`);
    } else if (roe < 3) {
      qualityScore -= 10;
      evidence.push(`ROE ${roe.toFixed(1)}%，盈利能力偏弱`);
    } else {
      evidence.push(`ROE ${roe.toFixed(1)}%`);
    }
  }

  if (gross !== null && net !== null) {
    if (gross > 30 && net > 10) {
      qualityScore += 8;
      evidence.push(`毛利率 ${gross.toFixed(1)}%、净利率 ${net.toFixed(1)}%，盈利空间充足`);
    } else if (net < 3) {
      qualityScore -= 5;
      evidence.push(`净利率 ${net.toFixed(1)}%，利润空间较薄`);
    }
  }

  // 行业对比
  const avg = data.industryAvg;
  if (avg && roe !== null && avg.roe !== undefined) {
    if (roe > avg.roe * 1.2) {
      qualityScore += 5;
      evidence.push(`ROE 高于行业平均 ${avg.roe.toFixed(1)}%`);
    } else if (roe < avg.roe * 0.8) {
      qualityScore -= 5;
      evidence.push(`ROE 低于行业平均 ${avg.roe.toFixed(1)}%`);
    }
  }
  if (avg && profitYoy !== null && avg.qProfitYoy !== undefined) {
    if (profitYoy > avg.qProfitYoy * 1.3) {
      growthScore += 5;
      evidence.push(`净利润增速显著高于行业平均 ${avg.qProfitYoy.toFixed(1)}%`);
    }
  }

  // 财务安全/现金流
  const debt = safeNum(ind.debtToAssets);
  const ocfps = safeNum(ind.ocfps);
  const eps = safeNum(ind.eps);

  if (debt !== null) {
    if (debt < 50) {
      valueScore += 10;
      evidence.push(`资产负债率 ${debt.toFixed(1)}%，财务结构稳健`);
    } else if (debt > 70) {
      valueScore -= 10;
      evidence.push(`资产负债率 ${debt.toFixed(1)}%，杠杆偏高`);
    } else {
      evidence.push(`资产负债率 ${debt.toFixed(1)}%`);
    }
  }

  if (ocfps !== null && eps !== null && eps > 0) {
    if (ocfps > eps * 0.8) {
      valueScore += 10;
      evidence.push(`每股经营现金流 ${ocfps.toFixed(2)} 元，盈利含金量高`);
    } else if (ocfps < 0) {
      valueScore -= 10;
      evidence.push(`每股经营现金流为负，盈利质量存疑`);
    }
  }

  growthScore = Math.max(5, Math.min(95, growthScore));
  qualityScore = Math.max(5, Math.min(95, qualityScore));
  valueScore = Math.max(5, Math.min(95, valueScore));

  // 综合分：成长 40% + 盈利质量 35% + 财务安全 25%
  const score = Math.round(growthScore * 0.4 + qualityScore * 0.35 + valueScore * 0.25);

  return {
    score,
    growthScore,
    qualityScore,
    valueScore,
    evidence,
  };
}
