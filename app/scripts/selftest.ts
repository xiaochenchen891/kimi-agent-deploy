/**
 * 自测脚本：测试员 + 使用者视角
 * 运行：npx tsx scripts/selftest.ts
 */

import { makeDecision, type DecisionInput } from "../api/lib/analyzers/decision-engine";
import { analyzeTechnical, type TechnicalInput } from "../api/lib/analyzers/technical";
import { analyzeFundamental } from "../api/lib/analyzers/fundamental";

function risingPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start + i);
}
function fallingPrices(n: number, start = 100): number[] {
  return Array.from({ length: n }, (_, i) => start - i);
}
function flatVolumes(n: number, vol = 1000): number[] {
  return Array.from({ length: n }, () => vol);
}

function makeTechnical(overrides: Partial<TechnicalInput> = {}) {
  const prices = risingPrices(40);
  const input: TechnicalInput = {
    prices,
    volumes: flatVolumes(40),
    close: prices[prices.length - 1],
    rsi: 55,
    macd: 1,
    macdCross: "golden",
    kdjK: 60,
    kdjD: 50,
    kdjJ: 70,
    kdjCross: "golden",
    obv: 50000,
    obvMa5: 45000,
    pdi: 30,
    mdi: 15,
    adx: 30,
    ma5: 136,
    ma10: 131,
    ma20: 121,
    volRatio: 1.6,
    ret1d: 1.5,
    ret5d: 6,
    bbPos: 55,
    bias5: 1,
    ...overrides,
  };
  return analyzeTechnical(input);
}

function makeSentiment(score: number) {
  return { score, evidence: [`情绪分 ${score}`] };
}

function makeFundamental(score: number) {
  return {
    score,
    growthScore: score,
    qualityScore: score,
    valueScore: score,
    evidence: [`基本面分 ${score}`],
  };
}

function makeDecisionCase(name: string, input: Partial<DecisionInput>) {
  const tech = makeTechnical(input.technical as any);
  const sentiment = makeSentiment(input.sentiment?.score ?? 50);
  const fundamental = makeFundamental(input.fundamental?.score ?? 50);
  const decision = makeDecision({
    technical: tech,
    sentiment,
    fundamental,
    close: 139,
    userPositionPct: input.userPositionPct ?? 30,
    riskContext: input.riskContext,
    dataAvailability: input.dataAvailability ?? { sentiment: true, fundamental: true },
    marketStress: input.marketStress,
  } as DecisionInput);
  console.log(`\n=== ${name} ===`);
  console.log(`综合分=${decision.compositeScore}, 原始=${decision.action}/${decision.targetPositionPct}%, 最终=${decision.finalAction}/${decision.finalTargetPositionPct}%, 置信度=${decision.confidence}%, 风险=${decision.riskLevel}`);
  console.log(`触发: ${decision.trigger}`);
  if (decision.riskCheck.messages.length) {
    console.log(`风控: ${decision.riskCheck.messages.join("；")}`);
  }
  if (decision.conflictWarning) console.log(`分歧: ${decision.conflictWarning}`);
  return decision;
}

console.log("===== 技术面自测 =====");
const strongBullTech = makeTechnical();
console.log(`强多头技术面 score=${strongBullTech.score}, trend=${strongBullTech.trend}`);
if (strongBullTech.score <= 70) console.warn("⚠️ 强多头技术面得分未超过 70，可能偏保守");

const strongBearTech = makeTechnical({
  prices: fallingPrices(40, 140),
  rsi: 35,
  macd: -1,
  macdCross: "dead",
  kdjK: 40,
  kdjD: 50,
  kdjJ: 20,
  kdjCross: "dead",
  obv: 30000,
  obvMa5: 35000,
  pdi: 15,
  mdi: 30,
  ma5: 105,
  ma10: 110,
  ma20: 120,
  volRatio: 0.8,
  ret1d: -1.5,
  ret5d: -6,
  bbPos: 45,
  bias5: -1,
});
console.log(`强空头技术面 score=${strongBearTech.score}, trend=${strongBearTech.trend}`);
if (strongBearTech.score >= 40) console.warn("⚠️ 强空头技术面得分未低于 40，可能偏乐观");

console.log("\n===== 基本面自测 =====");
const goodFund = analyzeFundamental({
  ticker: "000001.SZ",
  latestIndicator: {
    annDate: "20240425",
    endDate: "20240331",
    qSalesYoy: 35,
    qProfitYoy: 42,
    qOpProfitYoy: 38,
    roe: 18,
    grossprofitMargin: 38,
    netprofitMargin: 22,
    debtToAssets: 35,
    ocfps: 2.5,
    eps: 2.8,
  },
});
console.log(`优质基本面 score=${goodFund.score}`);
if (goodFund.score < 75) console.warn("⚠️ 优质基本面得分偏低");

console.log("\n===== 投资决策自测 =====");
// 1. 强烈多头，空仓
makeDecisionCase("强烈多头 + 空仓", {
  technical: {},
  sentiment: { score: 80 } as any,
  fundamental: { score: 75 } as any,
  userPositionPct: 0,
});

// 2. 强烈多头，已重仓 -> 应 hold
makeDecisionCase("强烈多头 + 已重仓 90%", {
  sentiment: { score: 80 } as any,
  fundamental: { score: 75 } as any,
  userPositionPct: 90,
});

// 3. 强烈空头，重仓 -> 应 sell
makeDecisionCase("强烈空头 + 重仓 80%", {
  technical: {
    prices: fallingPrices(40, 140),
    rsi: 35,
    macd: -1,
    macdCross: "dead",
    kdjK: 40,
    kdjD: 50,
    kdjJ: 20,
    kdjCross: "dead",
    obv: 30000,
    obvMa5: 35000,
    pdi: 15,
    mdi: 30,
    ma5: 105,
    ma10: 110,
    ma20: 120,
    volRatio: 0.8,
    ret1d: -1.5,
    ret5d: -6,
    bbPos: 45,
    bias5: -1,
  } as any,
  sentiment: { score: 30 } as any,
  fundamental: { score: 40 } as any,
  userPositionPct: 80,
});

// 4. 中性但仓位极高 -> 应减仓做T
makeDecisionCase("中性 + 仓位极高 95%", {
  technical: { rsi: 50, macd: 0, macdCross: "none", kdjCross: "none", bbPos: 50, bias5: 0 } as any,
  sentiment: { score: 55 } as any,
  fundamental: { score: 55 } as any,
  userPositionPct: 95,
});

// 5. 多头但关键风险 -> 应被风控压为 reduce
makeDecisionCase("多头 + 关键风险警告", {
  sentiment: { score: 80 } as any,
  fundamental: { score: 75 } as any,
  userPositionPct: 50,
  riskContext: {
    riskScore: 75,
    warnings: [{ level: "critical", type: "顶背离", msg: "价格新高但 RSI 走弱" }],
    totalPositionPct: 50,
  } as any,
});

// 6. 多头但个股风险分极高 -> 应清仓
makeDecisionCase("多头 + 风险分 90", {
  sentiment: { score: 80 } as any,
  fundamental: { score: 75 } as any,
  userPositionPct: 60,
  riskContext: {
    riskScore: 90,
    warnings: [],
    totalPositionPct: 60,
  } as any,
});

// 7. 多头但市场极端压力 -> 应减仓
makeDecisionCase("多头 + 市场极端压力", {
  sentiment: { score: 80 } as any,
  fundamental: { score: 75 } as any,
  userPositionPct: 70,
  marketStress: { level: "extreme", reasons: ["跌停家数 120 家"], individualLimitMove: false } as any,
});

// 8. 信号严重分歧
makeDecisionCase("信号严重分歧", {
  technical: { rsi: 20, macd: -1, macdCross: "dead", kdjCross: "dead" } as any,
  sentiment: { score: 85 } as any,
  fundamental: { score: 80 } as any,
  userPositionPct: 50,
});

// 9. 缺失基本面数据
makeDecisionCase("缺失基本面数据", {
  sentiment: { score: 70 } as any,
  fundamental: { score: 50 } as any,
  userPositionPct: 30,
  dataAvailability: { sentiment: true, fundamental: false },
});

console.log("\n===== 自测完成 =====");
