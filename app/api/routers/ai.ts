import { z } from "zod";
import { createRouter, publicQuery } from "../middleware";
import { generateAdvice, fallbackAdvice } from "../lib/advisor";
import { analyzeTechnical } from "../lib/analyzers/technical";
import { analyzeSentiment } from "../lib/analyzers/sentiment";
import { type FundamentalAnalysis } from "../lib/analyzers/fundamental";
import { makeDecision, type DecisionOutput } from "../lib/analyzers/decision-engine";
import { runBacktest } from "../lib/analyzers/backtest";
import { getHistoricalSentimentScores } from "../lib/analyzers/market-sentiment-history";
import { getDb } from "../queries/connection";
import { signalPredictions } from "@db/schema";
import { eq, and, sql } from "drizzle-orm";

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function actionToPrediction(action: DecisionOutput["action"], compositeScore: number): "看涨" | "看跌" {
  if (["strong_buy", "buy"].includes(action)) return "看涨";
  if (["reduce", "sell"].includes(action)) return "看跌";
  return compositeScore >= 50 ? "看涨" : "看跌";
}

function predictionDirectionFromRet5d(ret5d: number): "涨" | "跌" | "平" {
  if (ret5d > 1) return "涨";
  if (ret5d < -1) return "跌";
  return "平";
}

function isPredictionCorrect(prediction: "看涨" | "看跌", actual: "涨" | "跌" | "平"): boolean {
  if (actual === "平") return false;
  return (prediction === "看涨" && actual === "涨") || (prediction === "看跌" && actual === "跌");
}

/** Approximate trading days between predictDate and today. */
function tradingDayOffset(predictDate: Date, today: Date): number {
  const diff = Math.max(0, Math.round((today.getTime() - predictDate.getTime()) / 86400000));
  const weekends = Math.floor(diff / 7) * 2;
  return Math.max(0, diff - weekends);
}

async function persistDecision(
  input: {
    ticker: string;
    name?: string;
    close: number;
    rsi: number;
    macd: number;
    ma5: number;
    ma20: number;
    volRatio: number;
    bbPos: number;
    ret5d: number;
    bias5: number;
  },
  decision: DecisionOutput
) {
  const db = getDb();
  const today = new Date();
  const predictDate = toDateStr(today);
  const prediction = actionToPrediction(decision.action, decision.compositeScore);
  const signals = JSON.stringify({
    action: decision.action,
    actionLabel: decision.actionLabel,
    targetPositionPct: decision.targetPositionPct,
    evidence: decision.evidence,
    factors: decision.factors,
    riskCheck: decision.riskCheck,
  });

  const existing = await db
    .select({ id: signalPredictions.id })
    .from(signalPredictions)
    .where(and(eq(signalPredictions.ticker, input.ticker), sql`DATE(${signalPredictions.predictDate}) = ${predictDate}`))
    .limit(1);

  const values = {
    ticker: input.ticker,
    name: input.name ?? input.ticker,
    predictDate: new Date(predictDate),
    closePrice: String(input.close),
    score: String(decision.compositeScore),
    prediction,
    confidence: String(decision.confidence),
    bias5: String(input.bias5),
    rsi: String(input.rsi),
    macdHist: String(input.macd),
    volRatio: String(input.volRatio),
    bbPos: String(input.bbPos),
    ret5dMean: String(input.ret5d),
    signals,
    actualDirection: "待验证" as const,
  };

  if (existing.length > 0) {
    await db.update(signalPredictions).set(values).where(eq(signalPredictions.id, existing[0].id));
  } else {
    await db.insert(signalPredictions).values(values);
  }
}

async function verifyPendingPredictions(ticker: string, prices: number[]) {
  if (prices.length < 6) return;
  const db = getDb();
  const pending = await db
    .select()
    .from(signalPredictions)
    .where(and(eq(signalPredictions.ticker, ticker), eq(signalPredictions.actualDirection, "待验证")));

  if (pending.length === 0) return;
  const today = new Date();

  for (const pred of pending) {
    const predictDate = new Date(pred.predictDate);
    const offset = tradingDayOffset(predictDate, today);
    const idx = prices.length - 1 - offset;
    if (idx < 0 || idx + 5 >= prices.length) continue;
    const entry = prices[idx];
    const exit = prices[idx + 5];
    if (!entry || !exit || entry <= 0) continue;
    const ret5d = ((exit - entry) / entry) * 100;
    const actual = predictionDirectionFromRet5d(ret5d);
    const isCorrect = isPredictionCorrect(pred.prediction as "看涨" | "看跌", actual);

    await db
      .update(signalPredictions)
      .set({
        actualDirection: actual,
        actualRet5d: String(ret5d.toFixed(2)),
        isCorrect,
        verifiedAt: new Date(),
      })
      .where(eq(signalPredictions.id, pred.id));
  }
}

const marketContextSchema = z.object({
  topGainers: z.array(z.object({ code: z.string(), name: z.string(), pctChg: z.number(), upNums: z.number() })),
  topLosers: z.array(z.object({ code: z.string(), name: z.string(), pctChg: z.number(), upNums: z.number() })),
  focusSectors: z.array(z.object({ code: z.string(), name: z.string(), pctChg: z.number(), rank: z.number(), upNums: z.number() })).optional(),
  stockIndustry: z.string().nullish(),
  stockSectorContext: z.object({ name: z.string(), pctChg: z.number(), rankByPct: z.number(), position: z.string() }).nullish(),
  sectorDistribution: z.array(z.object({ name: z.string(), upNums: z.number() })),
  limitUpStats: z.object({ total: z.number(), first: z.number(), second: z.number(), third: z.number(), fourth: z.number(), fifth: z.number(), ultra: z.number() }),
  ultraLimitUpList: z.array(z.object({ code: z.string(), name: z.string(), boards: z.number(), concepts: z.array(z.string()) })).optional(),
  usStockConcepts: z.array(z.object({ symbol: z.string(), label: z.string(), name: z.string(), price: z.number(), change: z.number(), changePct: z.number(), time: z.string() })).optional(),
});

const newsContextSchema = z.object({
  announcements: z.array(z.object({ date: z.string(), title: z.string(), url: z.string() })),
  majorNews: z.array(z.object({ time: z.string(), title: z.string(), src: z.string(), content: z.string().optional() })),
  hotNews: z.array(z.object({ time: z.string(), title: z.string(), channels: z.string() })),
  topicNews: z.array(z.object({ rank: z.number(), title: z.string(), hot: z.string(), url: z.string() })).optional(),
  forumPosts: z.array(z.object({
    source: z.string(),
    title: z.string(),
    hot: z.string().optional(),
    url: z.string().optional(),
    time: z.string().optional(),
    sentiment: z.enum(["bullish", "bearish", "neutral"]),
    bull: z.number(),
    bear: z.number(),
  })).optional(),
  forumSourceStatus: z.record(z.string(), z.enum(["ok", "error"])).optional(),
});

const fundamentalAnalysisSchema = z.object({
  score: z.number(),
  growthScore: z.number(),
  qualityScore: z.number(),
  valueScore: z.number(),
  evidence: z.array(z.string()),
});

const earlyWarningSchema = z.object({
  level: z.enum(["critical", "warning", "caution"]),
  type: z.string(),
  msg: z.string(),
});

const stockDimensionSchema = z.object({
  bias: z.number(),
  rsi: z.number(),
  up: z.number(),
  vol: z.number(),
  bb: z.number(),
  macd: z.number(),
  macdHist: z.number(),
  kdj: z.number(),
  obv: z.number(),
  adx: z.number(),
});

const riskContextSchema = z.object({
  riskScore: z.number(),
  warnings: z.array(earlyWarningSchema),
  totalPositionPct: z.number(),
  maxTotalPositionPct: z.number().optional(),
  stopLossPrice: z.number().optional(),
  dim: stockDimensionSchema.optional(),
  signals: z.array(z.string()).optional(),
  riskFactors: z.array(z.string()).optional(),
  predScore: z.number().optional(),
  entryZone: z.string().optional(),
});

const dataQualityReportSchema = z.object({
  healthy: z.boolean(),
  issues: z.array(z.string()),
  lastTradeDate: z.string(),
  daysSinceLastTrade: z.number(),
  sourceCount: z.number(),
  priceDiscrepancy: z.boolean().optional(),
});

const marketStressSchema = z.object({
  level: z.enum(["normal", "elevated", "extreme"]),
  reasons: z.array(z.string()),
  individualLimitMove: z.boolean(),
});

const actionEnum = z.enum(["strong_buy", "buy", "hold", "reduce", "sell"]);

const analyzeStockDecisionInputSchema = z.object({
  ticker: z.string(),
  name: z.string().optional(),
  sector: z.string().optional(),
  prices: z.array(z.number()).min(30),
  volumes: z.array(z.number()).min(30),
  close: z.number(),
  rsi: z.number(),
  macd: z.number(),
  macdDea: z.number().optional(),
  macdHist: z.number().optional(),
  macdCross: z.enum(["golden", "dead", "none"]).optional(),
  kdjK: z.number().optional(),
  kdjD: z.number().optional(),
  kdjJ: z.number().optional(),
  kdjCross: z.enum(["golden", "dead", "none"]).optional(),
  obv: z.number().optional(),
  obvMa5: z.number().optional(),
  pdi: z.number().optional(),
  mdi: z.number().optional(),
  adx: z.number().optional(),
  ma5: z.number(),
  ma10: z.number(),
  ma20: z.number(),
  volRatio: z.number(),
  ret1d: z.number(),
  ret5d: z.number(),
  bbPos: z.number(),
  bias5: z.number(),
  trendResearchTechScore: z.number().min(0).max(100).optional(),
  trendResearchWeight: z.number().min(0).max(1).optional(),
  marketContext: marketContextSchema.optional(),
  newsContext: newsContextSchema.optional(),
  fundamentalAnalysis: fundamentalAnalysisSchema.optional(),
  userPositionPct: z.number().min(0).max(100).default(0),
  riskTolerance: z.enum(["low", "medium", "high"]).default("medium"),
  style: z.enum(["balanced", "value", "growth", "technical"]).optional(),
  riskContext: riskContextSchema.optional(),
  dataAvailability: z.object({ sentiment: z.boolean(), fundamental: z.boolean() }).optional(),
  dataQuality: dataQualityReportSchema.optional(),
  marketStress: marketStressSchema.optional(),
});

type AnalyzeStockDecisionInput = z.infer<typeof analyzeStockDecisionInputSchema>;

async function analyzeSingleStockDecision(input: AnalyzeStockDecisionInput): Promise<DecisionOutput> {
  const start = Date.now();
  console.log(
    `[ai.analyzeSingleStockDecision] start ticker=${input.ticker} name=${input.name ?? ""} sector=${input.sector ?? ""} prices=${input.prices.length} volumes=${input.volumes.length} close=${input.close} userPct=${input.userPositionPct} style=${input.style ?? ""} hasMarketContext=${!!input.marketContext} hasNewsContext=${!!input.newsContext}`
  );

  const technical = analyzeTechnical({
    prices: input.prices,
    volumes: input.volumes,
    close: input.close,
    ticker: input.ticker,
    sector: input.sector,
    rsi: input.rsi,
    macd: input.macd,
    macdDea: input.macdDea,
    macdHist: input.macdHist,
    macdCross: input.macdCross,
    kdjK: input.kdjK,
    kdjD: input.kdjD,
    kdjJ: input.kdjJ,
    kdjCross: input.kdjCross,
    trendResearchTechScore: input.trendResearchTechScore,
    trendResearchWeight: input.trendResearchWeight,
    obv: input.obv,
    obvMa5: input.obvMa5,
    pdi: input.pdi,
    mdi: input.mdi,
    adx: input.adx,
    ma5: input.ma5,
    ma10: input.ma10,
    ma20: input.ma20,
    volRatio: input.volRatio,
    ret1d: input.ret1d,
    ret5d: input.ret5d,
    bbPos: input.bbPos,
    bias5: input.bias5,
    warnings: input.riskContext?.warnings,
  });

  const sentiment = input.marketContext
    ? analyzeSentiment({
        ticker: input.ticker,
        name: input.name,
        marketContext: {
          topGainers: input.marketContext.topGainers,
          topLosers: input.marketContext.topLosers,
          focusSectors: input.marketContext.focusSectors,
          stockSectorContext: input.marketContext.stockSectorContext,
          limitUpStats: input.marketContext.limitUpStats,
          ultraLimitUpList: input.marketContext.ultraLimitUpList,
          usStockConcepts: input.marketContext.usStockConcepts,
        },
        announcements: input.newsContext?.announcements.map((a) => ({ title: a.title })),
        majorNews: input.newsContext?.majorNews.map((n) => ({ title: n.title, content: n.content })),
        hotNews: input.newsContext?.hotNews.map((n) => ({ title: n.title })),
        topicNews: input.newsContext?.topicNews?.map((n) => ({ title: n.title })),
        forumPosts: input.newsContext?.forumPosts?.map((p) => ({ title: p.title })),
      })
    : undefined;

  const fundamental: FundamentalAnalysis | undefined = input.fundamentalAnalysis;

  const decision = makeDecision({
    technical,
    sentiment,
    fundamental,
    close: input.close,
    userPositionPct: input.userPositionPct,
    riskTolerance: input.riskTolerance,
    style: input.style,
    riskContext: input.riskContext,
    dataAvailability: input.dataAvailability ?? {
      sentiment: !!input.marketContext,
      fundamental: !!input.fundamentalAnalysis,
    },
    dataQuality: input.dataQuality,
    marketStress: input.marketStress,
  });

  // 闭环反馈：验证历史建议并记录本次决策
  await verifyPendingPredictions(input.ticker, input.prices);
  await persistDecision(
    {
      ticker: input.ticker,
      name: input.name,
      close: input.close,
      rsi: input.rsi,
      macd: input.macd,
      ma5: input.ma5,
      ma20: input.ma20,
      volRatio: input.volRatio,
      bbPos: input.bbPos,
      ret5d: input.ret5d,
      bias5: input.bias5,
    },
    decision
  );

  console.log(
    `[ai.analyzeSingleStockDecision] success ticker=${input.ticker} action=${decision.action} finalAction=${decision.finalAction} score=${decision.compositeScore} confidence=${decision.confidence} duration=${Date.now() - start}ms`
  );
  return decision;
}

const decisionOutputSchema: z.ZodType<DecisionOutput> = z.object({
  action: actionEnum,
  actionLabel: z.string(),
  targetPositionPct: z.number(),
  finalAction: actionEnum,
  finalActionLabel: z.string(),
  finalTargetPositionPct: z.number(),
  confidence: z.number(),
  riskLevel: z.enum(["low", "medium", "high"]),
  compositeScore: z.number(),
  dimension: z.object({ technical: z.number(), sentiment: z.number().optional(), fundamental: z.number().optional() }),
  dim: stockDimensionSchema.optional(),
  signals: z.array(z.string()).optional(),
  riskFactors: z.array(z.string()).optional(),
  predScore: z.number().optional(),
  entryZone: z.string().optional(),
  technicalBreakdown: z.object({
    total: z.number(),
    dimensions: z.array(
      z.object({
        name: z.string(),
        weight: z.number(),
        score: z.number(),
        evidence: z.string(),
      })
    ),
  }),
  levels: z.object({
    addPrice: z.number(),
    reducePrice: z.number(),
    exitPrice: z.number(),
    support: z.number(),
    resistance: z.number(),
    stopLoss: z.number(),
  }),
  evidence: z.array(z.string()),
  trigger: z.string(),
  dataAt: z.string(),
  factors: z.array(
    z.object({
      dimension: z.enum(["technical", "sentiment", "fundamental", "risk"]),
      direction: z.enum(["bullish", "bearish", "neutral"]),
      score: z.number(),
      contribution: z.number(),
      text: z.string(),
    })
  ),
  conflictWarning: z.string().optional(),
  riskCheck: z.object({
    riskScore: z.number(),
    warningLabels: z.array(z.string()),
    messages: z.array(z.string()),
    suggestedAction: actionEnum,
    suggestedTargetPct: z.number(),
  }),
  dataQuality: dataQualityReportSchema,
  marketStress: marketStressSchema,
  arbitration: z.object({
    consistencyScore: z.number(),
    reliabilityWeights: z.object({
      technical: z.number(),
      sentiment: z.number(),
      fundamental: z.number(),
      risk: z.number(),
    }),
    conservativeAction: actionEnum,
    reasons: z.array(z.string()),
  }),
  weights: z.object({ technical: z.number(), sentiment: z.number(), fundamental: z.number() }),
});

export const aiRouter = createRouter({
  // ─────────────────────────────────────────────────────────────
  //  规则化决策引擎（新增）
  // ─────────────────────────────────────────────────────────────
  analyzeStockDecision: publicQuery
    .input(analyzeStockDecisionInputSchema)
    .mutation(async ({ input }) => {
      return analyzeSingleStockDecision(input);
    }),

  analyzeStockDecisions: publicQuery
    .input(z.array(analyzeStockDecisionInputSchema))
    .output(
      z.object({
        results: z.record(z.string(), z.any()),
        errors: z.record(z.string(), z.string()),
      })
    )
    .query(async ({ input }) => {
      const start = Date.now();
      console.log(`[ai.analyzeStockDecisions] start items=${input.length}`);
      const results: Record<string, DecisionOutput> = {};
      const errors: Record<string, string> = {};

      await Promise.all(
        input.map(async (item) => {
          try {
            const decision = await analyzeSingleStockDecision(item);
            results[item.ticker] = decision;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[ai.analyzeStockDecisions] error ticker=${item.ticker}`, err);
            errors[item.ticker] = msg;
          }
        })
      );

      console.log(
        `[ai.analyzeStockDecisions] done success=${Object.keys(results).length} errors=${Object.keys(errors).length} duration=${Date.now() - start}ms`
      );
      return { results, errors };
    }),

  backtestStrategy: publicQuery
    .input(
      z.object({
        ticker: z.string(),
        prices: z.array(z.number()).min(60),
        volumes: z.array(z.number()).min(60),
        days: z.number().min(10).max(120).default(60),
        corePositionPct: z.number().min(0).max(100).default(50),
        maxPositionPct: z.number().min(0).max(100).default(90),
        minPositionPct: z.number().min(0).max(100).default(20),
        txCostPct: z.number().min(0).max(5).default(0.15),
        stopLossPct: z.number().min(0).max(20).default(2),
        takeProfitPct: z.number().min(0).max(50).default(3),
        maxTacticalPct: z.number().min(0).max(100).default(30),
        tacticalStepPct: z.number().min(0).max(100).default(10),
        dates: z.array(z.string()).optional(),
        focusKeywords: z.array(z.string()).optional(),
      })
    )
    .query(async ({ input }) => {
      let sentimentScores: (number | null)[] | undefined;
      if (input.dates && input.dates.length > 0) {
        try {
          sentimentScores = await getHistoricalSentimentScores(input.dates, input.ticker, input.focusKeywords);
        } catch (e: any) {
          console.warn("[backtest] 历史情绪分获取失败， fallback 到技术面:", e.message);
        }
      }
      return runBacktest({
        ticker: input.ticker,
        prices: input.prices,
        volumes: input.volumes,
        days: input.days,
        corePositionPct: input.corePositionPct,
        maxPositionPct: input.maxPositionPct,
        minPositionPct: input.minPositionPct,
        txCostPct: input.txCostPct,
        stopLossPct: input.stopLossPct,
        takeProfitPct: input.takeProfitPct,
        maxTacticalPct: input.maxTacticalPct,
        tacticalStepPct: input.tacticalStepPct,
        sentimentScores,
      });
    }),

  backtestPortfolio: publicQuery
    .input(
      z.object({
        items: z.array(
          z.object({
            ticker: z.string(),
            prices: z.array(z.number()).min(60),
            volumes: z.array(z.number()).min(60),
            days: z.number().min(10).max(120).default(60),
            corePositionPct: z.number().min(0).max(100).default(50),
            maxPositionPct: z.number().min(0).max(100).default(90),
            minPositionPct: z.number().min(0).max(100).default(20),
            txCostPct: z.number().min(0).max(5).default(0.15),
            stopLossPct: z.number().min(0).max(20).default(2),
            takeProfitPct: z.number().min(0).max(50).default(3),
            maxTacticalPct: z.number().min(0).max(100).default(30),
            tacticalStepPct: z.number().min(0).max(100).default(10),
            dates: z.array(z.string()).optional(),
          })
        ),
        focusKeywords: z.array(z.string()).optional(),
      })
    )
    .query(async ({ input }) => {
      return Promise.all(
        input.items.map(async (item) => {
          let sentimentScores: (number | null)[] | undefined;
          if (item.dates && item.dates.length > 0) {
            try {
              sentimentScores = await getHistoricalSentimentScores(item.dates, item.ticker, input.focusKeywords);
            } catch (e: any) {
              console.warn(`[backtestPortfolio] ${item.ticker} 历史情绪分获取失败:`, e.message);
            }
          }
          return runBacktest({ ...item, sentimentScores });
        })
      );
    }),

  generateStockInterpretation: publicQuery
    .input(decisionOutputSchema)
    .mutation(async ({ input }) => {
      const start = Date.now();
      console.log(`[ai.generateStockInterpretation] start action=${input.action} ticker=${input.dataAt}`);
      try {
        const data = {
          decision: input,
          instruction: "请基于以下规则化投资决策结果，生成一段自然、专业、可执行的投资建议解读。必须包含：综合判断、三维度分析摘要、具体操作建议（加仓点/减仓点/清仓点/目标仓位）、风险提示。",
        };
        const advice = await generateAdvice(`${input.actionLabel} 投资解读`, data, "interpretation");
        console.log(`[ai.generateStockInterpretation] success duration=${Date.now() - start}ms hasAdvice=${!!advice}`);
        return advice ?? fallbackAdvice("AI 解读服务暂时不可用，已显示规则化决策结果");
      } catch (err) {
        console.error(`[ai.generateStockInterpretation] error duration=${Date.now() - start}ms`, err);
        throw err;
      }
    }),

  // ─────────────────────────────────────────────────────────────
  //  原有 LLM 直接建议（保留兼容）
  // ─────────────────────────────────────────────────────────────
  generateStockAdvice: publicQuery
    .input(
      z.object({
        ticker: z.string(),
        name: z.string().optional(),
        price: z.number().optional(),
        change: z.number().optional(),
        rsi: z.number().nullable().optional(),
        macd: z.number().nullable().optional(),
        ma5: z.number().nullable().optional(),
        ma10: z.number().nullable().optional(),
        ma20: z.number().nullable().optional(),
        volRatio: z.number().nullable().optional(),
        ret1d: z.number().nullable().optional(),
        ret5d: z.number().nullable().optional(),
        ret20d: z.number().nullable().optional(),
        support: z.number().nullable().optional(),
        pressure: z.number().nullable().optional(),
        retailScore: z.number().nullable().optional(),
        marketScore: z.number().nullable().optional(),
        events: z.array(z.object({ type: z.string(), impact: z.string(), description: z.string() })).optional(),
        marketContext: marketContextSchema.optional(),
        newsContext: newsContextSchema.optional(),
      })
    )
    .query(async ({ input }) => {
      const advice = await generateAdvice(`${input.ticker} ${input.name ?? ""} 个股分析`, input);
      return advice ?? fallbackAdvice("AI 建议服务暂时不可用，请稍后重试");
    }),

  generatePortfolioAdvice: publicQuery
    .input(
      z.object({
        holdings: z.array(
          z.object({
            ticker: z.string(),
            name: z.string(),
            userPct: z.number(),
            aiPct: z.number(),
            close: z.number(),
            ret1d: z.number().nullable(),
            ret5d: z.number().nullable(),
            rsi: z.number().nullable(),
            macd: z.number().nullable(),
            riskScore: z.number(),
            signals: z.array(z.string()),
            warnings: z.array(z.string()),
          })
        ),
        marketSentiment: z.object({
          limitUpCount: z.number(),
          limitDownCount: z.number(),
          strongSectors: z.array(z.string()),
          weakSectors: z.array(z.string()),
        }).optional(),
        marketContext: marketContextSchema.optional(),
      })
    )
    .query(async ({ input }) => {
      const advice = await generateAdvice("持仓组合分析", input);
      return advice ?? fallbackAdvice("AI 建议服务暂时不可用，请稍后重试");
    }),

  generateFuturesAdvice: publicQuery
    .input(
      z.object({
        latest: z.object({
          totalNet: z.number(),
          totalLong: z.number(),
          totalShort: z.number(),
          ifNet: z.number(),
          icNet: z.number(),
          imNet: z.number(),
          ihNet: z.number(),
        }),
        prev: z.object({ totalNet: z.number() }).nullable().optional(),
        history: z.array(
          z.object({
            date: z.string(),
            totalNet: z.number(),
          })
        ).optional(),
      })
    )
    .query(async ({ input }) => {
      const advice = await generateAdvice("中信期货股指期货多空分析", input, "futures");
      return advice ?? fallbackAdvice("AI 建议服务暂时不可用，请稍后重试");
    }),
});
