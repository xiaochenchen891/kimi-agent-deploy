import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  calcRSI,
  calcMACDFull,
  calcKDJ,
  calcOBV,
  calcDMI,
  calcBBPos,
  calcVolRatio,
  calcMA,
} from "@/lib/indicators";
import { checkDataQuality } from "@/lib/data-quality";

const TOKEN = fs.readFileSync(path.resolve("scripts/test-user-token.txt"), "utf8").trim();
const BASE = "http://localhost:3000/api/trpc";

async function trpcQuery<T = unknown>(procedure: string, input?: unknown): Promise<T> {
  const url = new URL(`${BASE}/${procedure}`);
  if (input !== undefined) {
    url.searchParams.set("input", JSON.stringify({ json: input }));
  }
  const res = await fetch(url.toString(), {
    headers: { Cookie: `kimi_sid=${TOKEN}` },
  });
  const data = await res.json();
  if (data.error) throw new Error(JSON.stringify(data.error));
  return data.result.data.json as T;
}

async function trpcPost<T = unknown>(procedure: string, input: unknown): Promise<T> {
  const res = await fetch(`${BASE}/${procedure}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `kimi_sid=${TOKEN}`,
    },
    body: JSON.stringify({ json: input }),
  });
  const data = await res.json();
  if (data.error) throw new Error(JSON.stringify(data.error));
  return data.result.data.json as T;
}

function inferStyle(sector?: string) {
  const s = (sector || "").toLowerCase();
  if (s.includes("银行") || s.includes("保险") || s.includes("证券") || s.includes("电力")) return "value";
  if (s.includes("半导体") || s.includes("新能源") || s.includes("医药") || s.includes("ai") || s.includes("通信")) return "growth";
  return "balanced";
}

function formatDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface StockItem {
  ticker: string;
  name: string;
}

interface DailyHistory {
  closes: number[];
  volumes: number[];
  highs: number[];
  lows: number[];
}

interface RealtimeQuote {
  price: number;
}

interface MarketSentimentData {
  limitUpCount: number;
  limitDownCount: number;
  topGainers: unknown[];
  topLosers: unknown[];
  focusSectors: unknown[];
  stockIndustry?: string;
  stockSectorContext?: unknown;
  sectorDistribution?: unknown;
  limitUpStats?: unknown;
  ultraLimitUpList?: unknown;
  usStockConcepts?: unknown[];
  marketStress?: unknown;
}

interface FundamentalData {
  analysis: { score: number; evidence: string[] } | null;
}

interface TrendResearchScore {
  techScore?: number;
}

interface DecisionResponse {
  action: string;
  finalAction: string;
  finalActionLabel: string;
  compositeScore: number;
  confidence: number;
  dimension: unknown;
  evidence: string[];
  trigger: string;
}

describe("端到端自测：000001.SZ 平安银行", async () => {
  it("已登录且测试股票存在", async () => {
    const stocks = await trpcQuery<StockItem[]>("userStocks.list", {});
    expect(stocks.length).toBeGreaterThan(0);
    console.log("[e2e] 持仓:", stocks.map((s) => `${s.ticker} ${s.name}`));
  });

  it("日线行情、实时行情、市场情绪、基本面、趋势研究 都返回真实数据", async () => {
    const history = await trpcQuery<Record<string, DailyHistory>>("stock.getDailyHistory", {
      tickers: ["000001.SZ"],
      days: 90,
    });
    console.log("[e2e] dailyHistory keys:", Object.keys(history));
    expect(history["000001.SZ"]).toBeDefined();
    expect(history["000001.SZ"].closes.length).toBeGreaterThanOrEqual(30);

    const quotes = await trpcQuery<Record<string, RealtimeQuote>>("stock.getRealtimeQuotes", {
      tickers: ["000001.SZ"],
    });
    console.log("[e2e] realtime quote:", quotes["000001.SZ"]);
    expect(quotes["000001.SZ"].price).toBeGreaterThan(0);

    const sentiment = await trpcQuery<MarketSentimentData>("stock.getMarketSentiment", {});
    console.log("[e2e] market sentiment limitUpCount:", sentiment.limitUpCount, "limitDownCount:", sentiment.limitDownCount);
    expect(typeof sentiment.limitUpCount).toBe("number");

    const fundamental = await trpcQuery<FundamentalData>("fundamental.getFundamental", { ticker: "000001.SZ" });
    console.log("[e2e] fundamental score:", fundamental.analysis?.score, "evidence:", fundamental.analysis?.evidence);
    expect(fundamental.analysis).toBeDefined();

    const trend = await trpcQuery<Record<string, TrendResearchScore>>("stock.getTrendResearchScores", {
      tickers: ["000001.SZ"],
    });
    console.log("[e2e] trend research:", trend["000001.SZ"]);
    expect(trend["000001.SZ"]).toBeDefined();
  });

  it("AI 批量决策返回结果且无错误", async () => {
    const history = await trpcQuery<Record<string, DailyHistory>>("stock.getDailyHistory", {
      tickers: ["000001.SZ"],
      days: 90,
    });
    const quotes = await trpcQuery<Record<string, RealtimeQuote>>("stock.getRealtimeQuotes", {
      tickers: ["000001.SZ"],
    });
    const sentiment = await trpcQuery<MarketSentimentData>("stock.getMarketSentiment", {});
    const fundamental = await trpcQuery<FundamentalData>("fundamental.getFundamental", { ticker: "000001.SZ" });
    const trend = await trpcQuery<Record<string, TrendResearchScore>>("stock.getTrendResearchScores", {
      tickers: ["000001.SZ"],
    });

    const h = history["000001.SZ"];
    const prices = h.closes;
    const volumes = h.volumes;
    const close = quotes["000001.SZ"].price;

    const macd = calcMACDFull(prices)!;
    const kdj = calcKDJ(prices, h.highs, h.lows)!;
    const obv = calcOBV(prices, volumes)!;
    const dmi = calcDMI(h.highs, h.lows, prices)!;

    const marketContext = {
      topGainers: sentiment.topGainers,
      topLosers: sentiment.topLosers,
      focusSectors: sentiment.focusSectors,
      stockIndustry: sentiment.stockIndustry,
      stockSectorContext: sentiment.stockSectorContext,
      sectorDistribution: sentiment.sectorDistribution,
      limitUpStats: sentiment.limitUpStats,
      ultraLimitUpList: sentiment.ultraLimitUpList,
      usStockConcepts: sentiment.usStockConcepts,
    };

    const dataQuality = checkDataQuality({
      ticker: "000001.SZ",
      prices,
      volumes,
      close,
      ret1d: (close - prices[prices.length - 2]) / prices[prices.length - 2] * 100,
      sourceCount: 1,
      todayStr: formatDate(new Date()),
    });

    const input = {
      ticker: "000001.SZ",
      name: "平安银行",
      sector: "银行",
      prices: prices.slice(-30),
      volumes: volumes.slice(-30),
      close,
      rsi: calcRSI(prices)!,
      macd: macd.dif,
      macdDea: macd.dea,
      macdHist: macd.hist,
      kdjK: kdj.k,
      kdjD: kdj.d,
      kdjJ: kdj.j,
      obv: obv.obv,
      obvMa5: obv.obvMa5,
      pdi: dmi.pdi,
      mdi: dmi.mdi,
      adx: dmi.adx,
      ma5: calcMA(prices, 5),
      ma10: calcMA(prices, 10),
      ma20: calcMA(prices, 20),
      volRatio: calcVolRatio(volumes)!,
      ret1d: (close - prices[prices.length - 2]) / prices[prices.length - 2] * 100,
      ret5d: (close - prices[prices.length - 6]) / prices[prices.length - 6] * 100,
      bbPos: calcBBPos(prices)!,
      bias5: (close - calcMA(prices, 5)) / calcMA(prices, 5) * 100,
      userPositionPct: 10,
      style: inferStyle("银行"),
      trendResearchTechScore: trend["000001.SZ"]?.techScore,
      marketContext,
      fundamentalAnalysis: fundamental.analysis,
      dataAvailability: { sentiment: true, fundamental: true },
      dataQuality,
      marketStress: sentiment.marketStress,
    };

    const decision = await trpcPost<DecisionResponse>("ai.analyzeStockDecision", input);
    console.log("[e2e] decision:", {
      action: decision.action,
      finalAction: decision.finalAction,
      finalActionLabel: decision.finalActionLabel,
      compositeScore: decision.compositeScore,
      confidence: decision.confidence,
      dimension: decision.dimension,
      evidence: decision.evidence,
      trigger: decision.trigger,
    });
    expect(["strong_buy", "buy", "hold", "reduce", "sell"]).toContain(decision.finalAction);
  });
});
