import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Slider } from "@/components/ui/slider";
import { Link } from "react-router-dom";
import { TrendingUp, ArrowUp, ArrowDown, AlertTriangle, BarChart3, LayoutGrid, Wallet, Save, CalendarDays, Activity, Zap, Share2, Radio, LogOut, User, Trash2, Info, ChevronDown, MessageCircle, Star, LineChart } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/hooks/useAuth";
import { useDebounce } from "@/hooks/useDebounce";
import { StopLossAlertWatcher } from "@/components/StopLossAlertWatcher";
import PriceChart from "@/components/PriceChart";
import {
  clampUserPct,
  formatDate,
  getRealToday,
  isStaleDate,
  encodeShareData,
  buildSharePayload,
  decodeShareData,
  parseSharePayload,
} from "@/lib/share-state";
import { MarketSentimentPanel } from "@/components/MarketSentimentPanel";
import { TrendResearchPanel } from "@/components/TrendResearchPanel";
import { PreMarketBrief } from "@/components/PreMarketBrief";
import { getEmergencyAdvice } from "@/components/decision-engine/DecisionPanel";
import { buildConditionalAdvice } from "@/lib/advice";
import { normalizeTicker, getLevelMultipliers } from "@/lib/ticker";
import type { Stock, StockInput, EarlyWarning } from "@/types/stock";
import type { ActionType, DecisionOutput } from "@/types/decision";
import { countTrendDays } from "@/lib/indicators";
import { createPlaceholderStock, recalcFromHistory } from "@/lib/risk";
import { calcAlloc, calcAllocMax, normalizeAllocs, calcRiskAppetite } from "@/lib/allocation";
import { getTechnicalThresholds, getSectorTechnicalThresholds } from "@/lib/config/technical-config";
import type { InvestmentStyle } from "@/lib/config/decision-config";
import { checkDataQuality } from "@/lib/data-quality";
import { DEFAULT_UI_RISK_CONFIG } from "@/lib/config/ui-risk-config";
import { getUserItem, setUserItem, removeUserItem, clearLegacyStorage } from "@/lib/user-storage";

// ═══════════════════════════════════════════════════════════
//  Types & Data
// ═══════════════════════════════════════════════════════════

// 默认关注列表已移除，不再为任何用户预设股票。股票完全来自用户自己添加或登录后同步的 userStocks。
const DEFAULT_WATCHLIST: StockInput[] = [];

// 默认焦点概念关键词从环境变量读取，与后端 DEFAULT_FOCUS_SECTOR_KEYWORDS 保持一致
const DEFAULT_FOCUS_KEYWORDS = (import.meta.env.VITE_FOCUS_SECTOR_KEYWORDS || "AI,CPO,光模块,算力,光通信,光刻,液冷,铜缆,芯片,半导体,存储,封测,PCB,服务器,通信")
  .split(",")
  .map((s: string) => s.trim())
  .filter(Boolean);

const STOCKS: Stock[] = DEFAULT_WATCHLIST.map(createPlaceholderStock);

// ═══ Helper Components ═══
function DimBar({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.min(100, (Math.abs(value) / max) * 100);
  const color = pct > 60 ? "bg-red-500" : pct > 30 ? "bg-orange-400" : "bg-emerald-400";
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs"><span className="text-muted-foreground">{label}</span><span className="font-medium">{value}/{max}</span></div>
      <div className="h-2 rounded-full bg-muted overflow-hidden"><div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }}/></div>
    </div>
  );
}

function RetBadge({ v }: { v: number }) {
  const c = v > 0 ? "text-red-500" : v < 0 ? "text-emerald-500" : "text-gray-500";
  return <span className={`font-bold ${c}`}>{v > 0 ? "+" : ""}{v.toFixed(1)}%</span>;
}

function WatchlistNewsPanel({ data }: { data?: { posts: Array<{ source: string; title: string; url?: string; time?: string; sentiment?: string; ticker?: string; name?: string }>; total: number } }) {
  if (!data || data.posts.length === 0) return null;
  const sentimentBadge = (sentiment?: string) => {
    const color = sentiment === "bullish" ? "bg-red-50 text-red-600 border-red-200" : sentiment === "bearish" ? "bg-emerald-50 text-emerald-600 border-emerald-200" : "bg-slate-50 text-slate-600 border-slate-200";
    const label = sentiment === "bullish" ? "利好" : sentiment === "bearish" ? "利空" : "中性";
    return <Badge className={`text-[10px] shrink-0 font-normal ${color}`}>{label}</Badge>;
  };
  return (
    <Card className="rounded-2xl border-amber-100 shadow-sm bg-gradient-to-br from-amber-50/50 to-white">
      <CardHeader className="pb-2 pt-4 px-5">
        <CardTitle className="text-sm flex items-center gap-2">
          <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
          <span className="text-amber-800 font-semibold">自选股消息聚合</span>
          <Badge variant="outline" className="text-xs text-amber-700 border-amber-200 bg-white">近 7 天 · 共 {data.total} 条</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-5 pt-0">
        <div className="max-h-64 overflow-y-auto pr-1 space-y-2">
          {data.posts.slice(0, 10).map((p, i) => {
            const borderColor = p.sentiment === "bullish" ? "border-l-red-400" : p.sentiment === "bearish" ? "border-l-emerald-400" : "border-l-slate-300";
            return (
              <div key={i} className={`flex items-start gap-2 text-xs p-2.5 bg-white rounded-lg border border-slate-100 border-l-4 ${borderColor} shadow-sm`}>
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noreferrer" className="flex-1 hover:text-blue-600 hover:underline line-clamp-2 text-slate-700">
                    <span className="font-medium text-amber-700">[{p.source}]</span> {p.title}
                    {p.name && <span className="ml-1 text-slate-400">({p.name})</span>}
                  </a>
                ) : (
                  <span className="flex-1 line-clamp-2 text-slate-700">
                    <span className="font-medium text-amber-700">[{p.source}]</span> {p.title}
                    {p.name && <span className="ml-1 text-slate-400">({p.name})</span>}
                  </span>
                )}
                {p.time && <span className="text-[10px] text-slate-400 shrink-0 hidden sm:inline">{p.time.slice(0, 10)}</span>}
                {sentimentBadge(p.sentiment)}
              </div>
            );
          })}
          {data.posts.length > 10 && (
            <div className="text-[10px] text-slate-400 pl-1">还有 {data.posts.length - 10} 条自选股消息...</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function inferInvestmentStyle(sector?: string): InvestmentStyle {
  const s = (sector || "").toLowerCase();
  if (/银行|保险|证券|地产|建筑|钢铁|煤炭|电力|公用|交通|公路|港口|航空/.test(s)) return "value";
  if (/半导体|芯片|AI|人工智能|算力|通信|计算机|电子|新能源|光伏|锂电|医药|生物|创新药|汽车|机器人|军工/.test(s)) return "growth";
  if (/互联网|软件|传媒|游戏|电商|云计算|大数据|区块链|金融科技/.test(s)) return "technical";
  return "balanced";
}

const LEVEL_ORDER: Record<EarlyWarning["level"], number> = { critical: 0, warning: 1, caution: 2 };

function pickTopSignals(signals?: EarlyWarning[], limit = 2): EarlyWarning[] {
  if (!signals || signals.length === 0) return [];
  return [...signals].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]).slice(0, limit);
}

function SignalBadge({ w, category }: { w: EarlyWarning; category: "top" | "bottom" }) {
  const isCritical = w.level === "critical";
  const cls =
    category === "top"
      ? isCritical
        ? "bg-red-100 text-red-700 border-red-300"
        : "bg-orange-100 text-orange-700 border-orange-300"
      : isCritical
        ? "bg-emerald-100 text-emerald-700 border-emerald-300"
        : "bg-blue-100 text-blue-700 border-blue-300";
  return (
    <span title={w.whyBrief} className={`text-[10px] px-1.5 py-0.5 rounded border ${cls}`}>
      {w.type}
    </span>
  );
}

interface ActionHint {
  icon: string;
  text: string;
  colorClass: string;
  bgClass: string;
}

function getStockActionHint(decision?: DecisionOutput | null): ActionHint {
  // 所有卡片统一读取 AI 投资决策引擎结果，与趋势研究、仓位建议同源
  if (!decision) {
    return { icon: "⏳", text: "分析中...", colorClass: "text-gray-500", bgClass: "bg-gray-50" };
  }
  const map: Record<ActionType, ActionHint> = {
    strong_buy: { icon: "✅", text: decision.finalActionLabel || "信号强烈，积极加仓", colorClass: "text-red-600", bgClass: "bg-red-50" },
    buy: { icon: "✅", text: decision.finalActionLabel || "建议加仓", colorClass: "text-red-600", bgClass: "bg-red-50" },
    hold: { icon: "📊", text: decision.finalActionLabel || "持有观望", colorClass: "text-blue-600", bgClass: "bg-blue-50" },
    reduce: { icon: "❗", text: decision.finalActionLabel || "考虑减仓", colorClass: "text-orange-600", bgClass: "bg-orange-50" },
    sell: { icon: "❗", text: decision.finalActionLabel || "建议清仓", colorClass: "text-emerald-600", bgClass: "bg-emerald-50" },
  };
  return map[decision.finalAction];
}

interface MarketSentimentContext {
  topGainers: unknown[];
  topLosers: unknown[];
  focusSectors: unknown[];
  stockIndustry?: string;
  stockSectorContext?: unknown;
  sectorDistribution?: unknown;
  limitUpStats?: unknown;
  ultraLimitUpList?: unknown;
  usStockConcepts?: unknown[];
  compositeScore?: number;
  compositeSignal?: string;
  marketStress?: unknown;
}

interface NewsSentimentContext {
  announcements: unknown[];
  majorNews: unknown[];
  hotNews: unknown[];
  topicNews?: unknown[];
  forumPosts?: unknown[];
}

interface DecisionInputContext {
  selectedTicker: string;
  priceHistory: Record<string, number[]>;
  volumeHistory: Record<string, number[]>;
  marketSentiment?: MarketSentimentContext;
  newsSentiment?: NewsSentimentContext;
  fundamentalData?: { analysis?: { score: number; growthScore: number; qualityScore: number; valueScore: number; evidence: string[] } };
  trendResearchScores?: Record<string, { techScore: number; trend: "up" | "down" | "sideways" }>;
  userPcts: number[];
  totalUser: number;
  currentDate: Date;
}

interface DecisionInput {
  ticker: string;
  name: string;
  sector?: string;
  prices: number[];
  volumes: number[];
  close: number;
  rsi: number;
  macd: number;
  macdDea?: number;
  macdHist?: number;
  macdCross?: "golden" | "dead" | "none";
  kdjK?: number;
  kdjD?: number;
  kdjJ?: number;
  kdjCross?: "golden" | "dead" | "none";
  obv?: number;
  obvMa5?: number;
  obvMa10?: number;
  pdi?: number;
  mdi?: number;
  adx?: number;
  ma5: number;
  ma10: number;
  ma20: number;
  volRatio: number;
  ret1d: number;
  ret5d: number;
  bbPos: number;
  bias5: number;
  userPositionPct: number;
  style: InvestmentStyle;
  trendResearchTechScore?: number;
  marketContext?: MarketSentimentContext & { compositeScore?: number; compositeSignal?: string };
  newsContext?: NewsSentimentContext;
  fundamentalAnalysis?: { score: number; growthScore: number; qualityScore: number; valueScore: number; evidence: string[] };
  riskContext?: Record<string, unknown>;
  dataAvailability: { sentiment: boolean; fundamental: boolean };
  dataQuality: ReturnType<typeof checkDataQuality>;
  marketStress?: unknown;
}

function buildSingleDecisionInput(
  stock: Stock,
  idx: number,
  ctx: DecisionInputContext
): DecisionInput | null {
  const rawPrices = ctx.priceHistory[stock.ticker] || [];
  const rawVols = ctx.volumeHistory[stock.ticker] || [];
  if (rawPrices.length < 30 || rawVols.length < 30) return null;

  // 投资决策统一使用历史日线收盘价（来自 stableDisplayStocks），避免实时行情轮询导致决策依据不稳定
  const currentClose = stock.close;

  const marketContext = ctx.marketSentiment
    ? {
        topGainers: ctx.marketSentiment.topGainers,
        topLosers: ctx.marketSentiment.topLosers,
        focusSectors: ctx.marketSentiment.focusSectors,
        stockIndustry: ctx.marketSentiment.stockIndustry,
        stockSectorContext: ctx.marketSentiment.stockSectorContext,
        sectorDistribution: ctx.marketSentiment.sectorDistribution,
        limitUpStats: ctx.marketSentiment.limitUpStats,
        ultraLimitUpList: ctx.marketSentiment.ultraLimitUpList,
        usStockConcepts: ctx.marketSentiment.usStockConcepts,
        compositeScore: ctx.marketSentiment.compositeScore,
        compositeSignal: ctx.marketSentiment.compositeSignal,
      }
    : undefined;

  const isSelected = stock.ticker === ctx.selectedTicker;
  const newsContext = isSelected && ctx.newsSentiment
    ? {
        announcements: ctx.newsSentiment.announcements,
        majorNews: ctx.newsSentiment.majorNews,
        hotNews: ctx.newsSentiment.hotNews,
        topicNews: ctx.newsSentiment.topicNews,
        forumPosts: ctx.newsSentiment.forumPosts,
      }
    : undefined;

  const riskContext = {
    riskScore: stock.riskScore,
    warnings: stock.warnings ?? [],
    totalPositionPct: ctx.totalUser,
    maxTotalPositionPct: DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct,
    stopLossPrice: stock.stopLoss,
    dim: stock.dim,
    signals: stock.signals,
    riskFactors: stock.riskFactors,
    predScore: stock.predScore,
    entryZone: stock.entryZone,
  };

  const sourceCount = 1 + (ctx.marketSentiment ? 1 : 0) + (ctx.fundamentalData?.analysis ? 1 : 0);
  const dataQuality = checkDataQuality({
    ticker: stock.ticker,
    prices: rawPrices,
    volumes: rawVols,
    close: currentClose,
    ret1d: stock.ret1d,
    sourceCount,
    todayStr: formatDate(ctx.currentDate),
  });

  return {
    ticker: stock.ticker,
    name: stock.name,
    sector: stock.sector,
    prices: rawPrices.slice(-30),
    volumes: rawVols.slice(-30),
    close: currentClose,
    rsi: stock.rsi,
    macd: stock.macd,
    macdDea: stock.macdDea,
    macdHist: stock.macdHist,
    macdCross: stock.macdCross,
    kdjK: stock.kdjK ?? undefined,
    kdjD: stock.kdjD ?? undefined,
    kdjJ: stock.kdjJ ?? undefined,
    kdjCross: stock.kdjCross,
    obv: stock.obv,
    obvMa5: stock.obvMa5,
    obvMa10: stock.obvMa10,
    pdi: stock.pdi ?? undefined,
    mdi: stock.mdi ?? undefined,
    adx: stock.adx ?? undefined,
    ma5: stock.ma5,
    ma10: stock.ma10,
    ma20: stock.ma20,
    volRatio: stock.volRatio,
    ret1d: stock.ret1d,
    ret5d: stock.ret5d,
    bbPos: stock.bbPos,
    bias5: stock.bias5,
    userPositionPct: clampUserPct(ctx.userPcts[idx] ?? 0),
    style: inferInvestmentStyle(stock.sector),
    trendResearchTechScore: ctx.trendResearchScores?.[stock.ticker]?.techScore,
    marketContext,
    newsContext,
    fundamentalAnalysis: isSelected ? ctx.fundamentalData?.analysis : undefined,
    riskContext,
    dataAvailability: {
      sentiment: !!ctx.marketSentiment,
      fundamental: !!ctx.fundamentalData?.analysis,
    },
    dataQuality,
    marketStress: ctx.marketSentiment?.marketStress,
  };
}

// ═══════════════════════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════
//  Date & Trading Day Helpers
// ═══════════════════════════════════════════════════════════
function formatShort(d: Date): string { return `${d.getMonth()+1}/${d.getDate()}`; }
function getDayOfWeek(d: Date): string { const days=["周日","周一","周二","周三","周四","周五","周六"]; return days[d.getDay()]; }
export default function Home() {
  const [activeTab, setActiveTab] = useState("detail");

  // === Auth ===
  const { user, logout, isAuthenticated } = useAuth();
  const userId = user?.id?.toString();
  const utils = trpc.useUtils();

  // === tRPC: User's stocks from DB ===
  const { data: dbStocks } = trpc.userStocks.list.useQuery(
    undefined,
    { enabled: isAuthenticated }
  );
  const addStockMutation = trpc.userStocks.add.useMutation({
    onSuccess: () => utils.userStocks.list.invalidate(),
  });
  const removeStockMutation = trpc.userStocks.remove.useMutation({
    onSuccess: () => utils.userStocks.list.invalidate(),
  });
  const updateStockDataMutation = trpc.userStocks.updateData.useMutation({
    onSuccess: () => utils.userStocks.list.invalidate(),
  });

  // Save stocks to DB when they change (debounced)
  // Save stocks to DB (used after adding/removing stocks)
  const syncStockToDb = useCallback((ticker: string, name: string, sector: string) => {
    if (!isAuthenticated) return;
    addStockMutation.mutate({ ticker, name, sector });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // 批量把仓位百分比持久化到 DB
  const savePositionPctsToDb = useCallback((pcts: number[], stocks: Stock[]) => {
    if (!isAuthenticated) return;
    stocks.forEach((s, i) => {
      const pct = clampUserPct(pcts[i] ?? 0);
      updateStockDataMutation.mutate({
        ticker: s.ticker,
        stockData: JSON.stringify(s),
        positionPct: pct,
      });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const removeStockFromDb = useCallback((ticker: string) => {
    if (!isAuthenticated) return;
    removeStockMutation.mutate({ ticker });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // === Date Management: use REAL today, fallback to stored/URL ===

  // Helper: validate date is not stale (>7 days old)
  // Hard clear any stale date from localStorage on first load
  // This fixes cached old dates from previous versions
  (() => {
    try {
      const cached = getUserItem(userId, "current_date");
      if (cached) {
        const cachedDate = new Date(cached);
        const today = getRealToday();
        const diffDays = (today.getTime() - cachedDate.getTime()) / 86400000;
        if (diffDays > 2) {
          // Date is more than 2 days old — force clear
          removeUserItem(userId, "current_date");
          removeUserItem(userId, "price_history");
          removeUserItem(userId, "volume_history");
          removeUserItem(userId, "stock_data");
        }
      }
    } catch { /* */ }
  })();

  const [currentDate, setCurrentDate] = useState(() => {
    if (!userId) return getRealToday();
    try {
      const url = new URL(window.location.href);
      const urlData = url.searchParams.get("data");
      if (urlData) {
        const bin = atob(urlData);
        const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
        const json = new TextDecoder().decode(bytes);
        const data = JSON.parse(json);
        if (data.v === 2 && data.d) {
          const urlDate = new Date(data.d);
          const today = getRealToday();
          const diffDays = (today.getTime() - urlDate.getTime()) / 86400000;
          // Only accept URL date if it's within 2 days of today
          if (Math.abs(diffDays) <= 2) return urlDate;
          // Stale URL data — clean URL bar
          try {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete("data");
            window.history.replaceState({}, "", cleanUrl.toString());
          } catch { /* */ }
        }
      }
      // Fallback to localStorage (already validated above)
      const d = getUserItem(userId, "current_date");
      if (d) {
        const lsDate = new Date(d);
        const today = getRealToday();
        const diffDays = (today.getTime() - lsDate.getTime()) / 86400000;
        if (Math.abs(diffDays) <= 2) return lsDate;
      }
    } catch { /* ignore */ }
    // Default to REAL today
    return getRealToday();
  });

  // 焦点概念关键词（用户可编辑）
  const [focusKeywords, setFocusKeywords] = useState<string[]>(() => {
    if (!userId) return DEFAULT_FOCUS_KEYWORDS;
    try {
      const s = getUserItem(userId, "focus_keywords");
      if (s) {
        const parsed = JSON.parse(s) as string[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* */ }
    return DEFAULT_FOCUS_KEYWORDS;
  });
  const [kwInput, setKwInput] = useState(focusKeywords.join(","));
  useEffect(() => {
    setUserItem(userId, "focus_keywords", JSON.stringify(focusKeywords));
    setKwInput(focusKeywords.join(","));
  }, [focusKeywords, userId]);
  const commitKeywords = useCallback(() => {
    const parsed = kwInput.split(",").map((s) => s.trim()).filter(Boolean);
    setFocusKeywords(parsed);
  }, [kwInput]);

  // === Price history: 不再使用硬编码假数据，首次用空对象，由后端真实日线填充 ===
  const [priceHistory, setPriceHistory] = useState<Record<string, number[]>>(() => {
    if (!userId) return {};
    try {
      const s = getUserItem(userId, "price_history");
      if (s) {
        const parsed = JSON.parse(s) as Record<string, number[]>;
        const normalized: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[normalizeTicker(k)] = v;
        }
        return normalized;
      }
    } catch { /* */ }
    return {};
  });
  const [volumeHistory, setVolumeHistory] = useState<Record<string, number[]>>(() => {
    if (!userId) return {};
    try {
      const s = getUserItem(userId, "volume_history");
      if (s) {
        const parsed = JSON.parse(s) as Record<string, number[]>;
        const normalized: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[normalizeTicker(k)] = v;
        }
        return normalized;
      }
    } catch { /* */ }
    return {};
  });
  const [highHistory, setHighHistory] = useState<Record<string, number[]>>(() => {
    if (!userId) return {};
    try {
      const s = getUserItem(userId, "high_history");
      if (s) {
        const parsed = JSON.parse(s) as Record<string, number[]>;
        const normalized: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[normalizeTicker(k)] = v;
        }
        return normalized;
      }
    } catch { /* */ }
    return {};
  });
  const [lowHistory, setLowHistory] = useState<Record<string, number[]>>(() => {
    if (!userId) return {};
    try {
      const s = getUserItem(userId, "low_history");
      if (s) {
        const parsed = JSON.parse(s) as Record<string, number[]>;
        const normalized: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[normalizeTicker(k)] = v;
        }
        return normalized;
      }
    } catch { /* */ }
    return {};
  });
  const [dateHistory, setDateHistory] = useState<Record<string, string[]>>(() => {
    if (!userId) return {};
    try {
      const s = getUserItem(userId, "date_history");
      if (s) {
        const parsed = JSON.parse(s) as Record<string, string[]>;
        const normalized: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[normalizeTicker(k)] = v;
        }
        return normalized;
      }
    } catch { /* */ }
    return {};
  });
  // Merge saved stockData with defaults (ensure all 4 stocks exist)
  const [stockData, setStockData] = useState<Stock[]>(() => {
    if (!userId) return STOCKS.map(s => createPlaceholderStock(s));
    try {
      const s = getUserItem(userId, "stock_data");
      if (s) {
        const saved = JSON.parse(s) as Stock[];
        // Normalize tickers to handle legacy entries without .SZ/.SH/.BJ
        const normalizedSaved = saved.map((sv: Stock) => ({ ...sv, ticker: normalizeTicker(sv.ticker) }));
        // Merge with defaults: keep saved, add any missing defaults
        const merged = [...STOCKS];
        normalizedSaved.forEach((sv: Stock) => {
          const idx = merged.findIndex(d => d.ticker === sv.ticker);
          if (idx >= 0) merged[idx] = sv;
          // else: skip deleted stocks (e.g. 562500.SH robot ETF)
        });
        return merged;
      }
    } catch { /* */ }
    return STOCKS.map(s => recalcFromHistory(s, priceHistory[s.ticker] || [s.close], volumeHistory[s.ticker] || [], {
      highs: highHistory[s.ticker],
      lows: lowHistory[s.ticker],
    }));
  });

  const { data: dailyHistory, refetch: refetchDailyHistory } = trpc.stock.getDailyHistory.useQuery(
    { tickers: stockData.map((s) => s.ticker), days: 90 }, // 约 2 个月交易日
    { enabled: stockData.length > 0, refetchInterval: 60 * 1000 }
  );

  const { data: marketSentiment, refetch: refetchMarketSentiment } = trpc.stock.getMarketSentiment.useQuery(
    { focusKeywords, holdings: stockData.map((s) => s.ticker) },
    { enabled: stockData.length > 0, staleTime: 5 * 60 * 1000, refetchInterval: 60 * 1000 }
  );

  const { data: trendResearchScores } = trpc.stock.getTrendResearchScores.useQuery(
    { tickers: stockData.map((s) => s.ticker) },
    { enabled: stockData.length > 0, staleTime: 5 * 60 * 1000, refetchInterval: 60 * 1000 }
  );

  const {
    isFetching: rtLoading,
    refetch: refetchRealtimeQuotes,
  } = trpc.stock.getRealtimeQuotes.useQuery(
    { tickers: stockData.map(s => s.ticker) },
    { enabled: stockData.length > 0, refetchInterval: 30 * 1000 }
  );

  // Sync DB stocks: use DB as the source of truth for logged-in users.
  // This prevents user A's local-only stocks from leaking to user B on the same device.
  const dbStocksLoadedRef = useRef(false);
  const stockDataForPctSyncRef = useRef(stockData);
  useEffect(() => {
    stockDataForPctSyncRef.current = stockData;
  });
  useEffect(() => {
    if (!dbStocks || dbStocks.length === 0) return;
    dbStocksLoadedRef.current = true;
    const normalizedDbStocks = dbStocks.map(s => ({ ...s, ticker: normalizeTicker(s.ticker) }));
    const prevStockData = stockDataForPctSyncRef.current;

    setStockData(prev => {
      const existingByTicker = new Map(prev.map(s => [s.ticker, s]));
      return normalizedDbStocks.map(dbStock =>
        existingByTicker.get(dbStock.ticker) ?? createPlaceholderStock({
          name: dbStock.name,
          ticker: dbStock.ticker,
          sector: dbStock.sector || "自定义",
        })
      );
    });

    setUserPcts(current => {
      if (!Array.isArray(current)) return Array(normalizedDbStocks.length).fill(0);
      const prevByTicker = new Map(prevStockData.map((s, i) => [s.ticker, current[i]]));
      return normalizedDbStocks.map(dbStock => {
        // 优先使用数据库里保存的仓位；若没有则回退到当前 state / localStorage
        if (typeof dbStock.positionPct === "number") {
          return clampUserPct(dbStock.positionPct);
        }
        const pct = prevByTicker.get(dbStock.ticker);
        return pct !== undefined ? clampUserPct(pct) : 0;
      });
    });
  }, [dbStocks]);

  // 自动补全股票行业/板块信息，避免 sector 硬编码为“自定义”
  const { data: stockBasics } = trpc.stock.getStockBasics.useQuery(
    { tickers: stockData.map((s) => s.ticker) },
    { enabled: stockData.length > 0 && stockData.some((s) => !s.sector || s.sector === "自定义"), staleTime: 60 * 60 * 1000 }
  );

  useEffect(() => {
    if (!stockBasics || stockBasics.length === 0) return;
    const basicMap = new Map(stockBasics.map((b) => [b.ticker, b]));
    let hasChange = false;
    const next = stockData.map((s) => {
      const basic = basicMap.get(s.ticker);
      if (basic && (!s.sector || s.sector === "自定义") && basic.sector && basic.sector !== "自定义") {
        hasChange = true;
        return { ...s, sector: basic.sector, name: basic.name || s.name };
      }
      return s;
    });
    if (hasChange) {
      setStockData(next);
      // 同步到数据库（仅更新 sector 变化的股票）
      next.forEach((s, i) => {
        if (s.sector !== stockData[i].sector) {
          syncStockToDb(s.ticker, s.name, s.sector);
        }
      });
    }
  }, [stockBasics, stockData, syncStockToDb]);

  // 用真实日线历史数据覆盖 priceHistory / volumeHistory，保证指标基于真实行情
  useEffect(() => {
    if (!dailyHistory || Object.keys(dailyHistory).length === 0) return;

    setPriceHistory((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const [ticker, h] of Object.entries(dailyHistory)) {
        if (h.closes && h.closes.length > 0) next[ticker] = h.closes;
      }
      return next;
    });
    setVolumeHistory((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const [ticker, h] of Object.entries(dailyHistory)) {
        if (h.volumes && h.volumes.length > 0) next[ticker] = h.volumes;
      }
      return next;
    });
    setHighHistory((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const [ticker, h] of Object.entries(dailyHistory)) {
        if (h.highs && h.highs.length > 0) next[ticker] = h.highs;
      }
      return next;
    });
    setLowHistory((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const [ticker, h] of Object.entries(dailyHistory)) {
        if (h.lows && h.lows.length > 0) next[ticker] = h.lows;
      }
      return next;
    });
    setDateHistory((prev) => {
      const next: Record<string, string[]> = { ...prev };
      for (const [ticker, h] of Object.entries(dailyHistory)) {
        if (h.dates && h.dates.length > 0) next[ticker] = h.dates;
      }
      return next;
    });
  }, [dailyHistory]);

  // Add new stock
  const [showAddStock, setShowAddStock] = useState(false);
  const [newTicker, setNewTicker] = useState("");
  const [newName, setNewName] = useState("");

  // Selected stock for detail panel
  const [selectedTicker, setSelectedTicker] = useState<string | null>(() => {
    if (!userId) return null;
    try {
      return getUserItem(userId, "selected_ticker");
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (selectedTicker) {
        setUserItem(userId, "selected_ticker", selectedTicker);
      } else {
        removeUserItem(userId, "selected_ticker");
      }
    } catch {
      /* ignore */
    }
  }, [selectedTicker, userId]);


  const addStock = () => {
    if (!newTicker || !newName) return;
    const normalizedTicker = normalizeTicker(newTicker);
    const exists = stockData.find(s => s.ticker === normalizedTicker);
    if (exists) return;
    const newStock = createPlaceholderStock({
      name: newName, ticker: normalizedTicker, sector: "自定义",
    });
    const newPcts = [...userPcts, 0];
    setStockData([...stockData, newStock]);
    setUserPcts(newPcts);
    // 立即持久化，避免刷新后 localStorage 用默认平均分配覆盖新股的 0%
    try { setUserItem(userId, "position_pcts", JSON.stringify(newPcts)); } catch { /* ignore */ }
    // 新添加的股票不生成模拟价格，等待 getDailyHistory 用真实日线填充后 recalcFromHistory 会自动计算
    setNewTicker(""); setNewName(""); setShowAddStock(false);
    // Sync to DB
    syncStockToDb(normalizedTicker, newName, "自定义");
  };

  // Persist price history
  useEffect(() => { try { setUserItem(userId, "price_history", JSON.stringify(priceHistory)); } catch { /* */ } }, [priceHistory, userId]);
  useEffect(() => { try { setUserItem(userId, "volume_history", JSON.stringify(volumeHistory)); } catch { /* */ } }, [volumeHistory, userId]);
  useEffect(() => { try { setUserItem(userId, "high_history", JSON.stringify(highHistory)); } catch { /* */ } }, [highHistory, userId]);
  useEffect(() => { try { setUserItem(userId, "low_history", JSON.stringify(lowHistory)); } catch { /* */ } }, [lowHistory, userId]);
  useEffect(() => { try { setUserItem(userId, "date_history", JSON.stringify(dateHistory)); } catch { /* */ } }, [dateHistory, userId]);
  useEffect(() => { try { setUserItem(userId, "stock_data", JSON.stringify(stockData)); } catch { /* */ } }, [stockData, userId]);

  // Update document title with current date for sharing
  useEffect(() => {
    const d = currentDate;
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
    const dateStr = `${d.getMonth() + 1}/${d.getDate()} 周${weekdays[d.getDay()]}`;
    document.title = `仓位管理系统 ${dateStr}`;
  }, [currentDate]);

  // 请求浏览器桌面通知权限，用于止损线提醒
  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => { /* ignore */ });
    }
  }, [userId]);

  // === Position storage ===
  const [userPcts, setUserPcts] = useState<number[]>(() => {
    if (!userId) return stockData.map(() => Math.floor(100 / stockData.length));
    const n = stockData.length;
    const defaultPcts = stockData.map(() => Math.floor(100 / n));
    try {
      const s = getUserItem(userId, "position_pcts");
      if (s) {
        const parsed = JSON.parse(s);
        // If saved length doesn't match current stock count, pad with defaults
        if (Array.isArray(parsed)) {
          const clamped = parsed.map(clampUserPct);
          if (clamped.length === n) return clamped;
          if (clamped.length < n) {
            // Add zeros for new stocks
            return [...clamped, ...Array(n - clamped.length).fill(0)];
          }
          // Truncate if fewer stocks now
          return clamped.slice(0, n);
        }
      }
    } catch { /* */ }
    return defaultPcts;
  });

  // 用户身份确定后，从用户专属命名空间加载本地数据，覆盖首次渲染时可能使用的匿名默认值。
  const lastLoadedUserId = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!userId || lastLoadedUserId.current === userId) return;
    lastLoadedUserId.current = userId;
    clearLegacyStorage();
    try {
      const sd = getUserItem(userId, "stock_data");
      if (sd) {
        const saved = JSON.parse(sd) as Stock[];
        if (Array.isArray(saved)) {
          const normalizedSaved = saved.map((sv: Stock) => ({ ...sv, ticker: normalizeTicker(sv.ticker) }));
          const merged = [...STOCKS];
          normalizedSaved.forEach((sv: Stock) => {
            const idx = merged.findIndex(d => d.ticker === sv.ticker);
            if (idx >= 0) merged[idx] = sv;
          });
          setStockData(merged);
        }
      }
      const ph = getUserItem(userId, "price_history");
      if (ph) setPriceHistory(JSON.parse(ph));
      const vh = getUserItem(userId, "volume_history");
      if (vh) setVolumeHistory(JSON.parse(vh));
      const hh = getUserItem(userId, "high_history");
      if (hh) setHighHistory(JSON.parse(hh));
      const lh = getUserItem(userId, "low_history");
      if (lh) setLowHistory(JSON.parse(lh));
      const dh = getUserItem(userId, "date_history");
      if (dh) setDateHistory(JSON.parse(dh));
      const sp = getUserItem(userId, "position_pcts");
      if (sp) {
        const parsed = JSON.parse(sp);
        if (Array.isArray(parsed)) setUserPcts(parsed.map(clampUserPct));
      }
      const kw = getUserItem(userId, "focus_keywords");
      if (kw) {
        const parsed = JSON.parse(kw);
        if (Array.isArray(parsed) && parsed.length > 0) setFocusKeywords(parsed);
      }
      const st = getUserItem(userId, "selected_ticker");
      if (st) setSelectedTicker(st);
      const cd = getUserItem(userId, "current_date");
      if (cd) {
        const d = new Date(cd);
        if (!isStaleDate(d)) setCurrentDate(d);
      }
    } catch { /* ignore */ }
  }, [userId]);

  // 任何来源（localStorage / URL / DB）的仓位都可能包含越界/NaN/长度不匹配，统一兜底
  const safeUserPcts = useMemo(() => {
    const clamped = (userPcts || []).map(clampUserPct);
    if (clamped.length === stockData.length) return clamped;
    if (clamped.length < stockData.length) {
      // 长度不足时，新增股票默认 0%，避免被错误地平均分配后触发减仓建议
      return [...clamped, ...Array(stockData.length - clamped.length).fill(0)];
    }
    return clamped.slice(0, stockData.length);
  }, [userPcts, stockData]);

  const [saved, setSaved] = useState(false);
  const [shareUrl, setShareUrl] = useState("");

  const createShareLink = trpc.share.createShareLink.useMutation();

  // === Share / Sync: encode all state into URL ===
  // Always use REAL today for date, not potentially stale state
  function exportAllData(): string {
    return encodeShareData(
      buildSharePayload({
        date: getRealToday(),
        stockData,
        priceHistory,
        volumeHistory,
        userPcts,
      })
    );
  }

  function importAllData(raw: string): boolean {
    const json = decodeShareData(raw);
    if (!json) return false;
    const data = parseSharePayload(json);
    if (!data) return false;
    if (data.d) {
      const urlDate = new Date(data.d);
      // Reject stale dates, use real today instead + clean URL
      if (!isStaleDate(urlDate)) {
        setCurrentDate(urlDate);
      } else {
        setCurrentDate(getRealToday());
        // Clean stale data from URL bar
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("data");
          window.history.replaceState({}, "", cleanUrl.toString());
        } catch { /* */ }
      }
    }
    if (data.sd) setStockData(data.sd);
    if (data.ph) setPriceHistory(data.ph);
    if (data.vh) setVolumeHistory(data.vh);
    if (data.up && Array.isArray(data.up) && data.up.length > 0) {
      setUserPcts(data.up.map(clampUserPct));
      setSaved(true);
    }
    // 分享数据加载成功后清理 URL，避免同设备切换用户时残留他人数据
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("data");
      cleanUrl.searchParams.delete("pcts");
      window.history.replaceState({}, "", cleanUrl.toString());
    } catch { /* */ }
    return true;
  }

  async function generateShareUrl(): Promise<string> {
    if (typeof window === "undefined") return "";
    const data = exportAllData();
    try {
      const { token } = await createShareLink.mutateAsync({ data });
      const url = new URL(window.location.origin);
      url.hash = `#/s/${token}`;
      return url.toString();
    } catch (e) {
      console.error("[share] create short link failed, fallback to long URL", e);
      // Fallback to long URL if backend is unavailable
      const url = new URL(window.location.href);
      url.searchParams.set("data", data);
      url.searchParams.delete("pcts");
      return url.toString();
    }
  }

  // === Load data on mount: URL.data > URL.pcts > localStorage ===
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      // 1. Try full data share first (highest priority)
      const urlData = url.searchParams.get("data");
      if (urlData && importAllData(urlData)) {
        setSaved(true);
        return; // URL data loaded, skip localStorage
      }
      // 2. Fallback to localStorage
      const stored = getUserItem(userId, "position_pcts");
      if (stored) {
        const arr = JSON.parse(stored);
        if (Array.isArray(arr) && arr.every((n: unknown) => typeof n === "number" && !Number.isNaN(n))) {
          setUserPcts(arr.map(clampUserPct)); setSaved(true);
        }
      }
    } catch { /* ignore */ }
  }, [userId]);

  const handleSlider = useCallback((i: number, v: number[]) => {
    setUserPcts((prev: number[]) => { const n = [...prev]; n[i] = clampUserPct(v[0]); return n; });
  }, []);

  // Keep userPcts aligned with stockData order/keyed by ticker. Prevents DB sync or
  // localStorage restores from putting the wrong pct on the wrong stock. Also ensures
  // a sensible default allocation when the array is empty after stocks load.
  const stockDataRef = useRef(stockData);
  useEffect(() => {
    const prev = stockDataRef.current;
    stockDataRef.current = stockData;
    if (stockData.length === 0) return;
    setUserPcts(current => {
      if (!Array.isArray(current) || current.length === 0) {
        const def = Math.floor(100 / stockData.length);
        return Array(stockData.length).fill(def);
      }
      if (prev.length === 0) {
        // current 可能长度不足（例如从空列表恢复到有股票），补 0 而不是截断
        if (current.length < stockData.length) {
          return [...current, ...Array(stockData.length - current.length).fill(0)];
        }
        return current.slice(0, stockData.length);
      }
      const orderChanged =
        prev.length !== stockData.length ||
        prev.some((s, i) => s.ticker !== stockData[i]?.ticker);
      if (!orderChanged) return current.slice(0, stockData.length);
      const map = new Map(prev.map((s, i) => [s.ticker, current[i] ?? 0]));
      return stockData.map((s, i) => map.get(s.ticker) ?? current[i] ?? 0);
    });
  }, [stockData]);

  // 拖动仓位后 1 秒自动持久化到 DB（用户也可点“保存仓位”立即保存）
  const debouncedUserPcts = useDebounce(userPcts, 1000);
  const prevSavedPctsRef = useRef<number[]>([]);
  useEffect(() => {
    if (!isAuthenticated || stockData.length === 0) return;
    // 等自选股从 DB 同步完成后再自动保存，避免用 localStorage 的默认值覆盖 DB
    if (!dbStocksLoadedRef.current) return;
    const normalized = debouncedUserPcts.map(clampUserPct);
    if (JSON.stringify(normalized) === JSON.stringify(prevSavedPctsRef.current)) return;
    prevSavedPctsRef.current = normalized;
    savePositionPctsToDb(normalized, stockData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUserPcts, stockData, isAuthenticated]);

  // === AI 决策结果状态（需要在仓位分配前声明）===
  const [stockDecisions, setStockDecisions] = useState<Record<string, DecisionOutput>>({});

  const rawAllocs = stockData.map((s, i) => calcAlloc(s, safeUserPcts[i]));

  // 根据 AI 决策引擎的综合评分动态调整目标总仓位和个股权重：
  // - 平均分 ≥ 60 时逐步加仓到 200%+；≥ 70 时允许到 300%
  // - 平均分 < 50 时保守，目标总仓位回到 100%
  // - 个股权重按综合评分倾斜，评分高的股票目标仓位更高
  const decisionScores = stockData.map((s) => stockDecisions[s.ticker]?.compositeScore);
  const validScores = decisionScores.filter((s): s is number => typeof s === "number");
  const avgScore = validScores.length > 0 ? validScores.reduce((a, b) => a + b, 0) / validScores.length : 50;
  const targetTotalPct = Math.min(
    DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct,
    Math.max(100, Math.round((avgScore - 40) * 10)),
  );
  const scoreFactors = decisionScores.map((score) => {
    if (typeof score !== "number") return 1;
    return Math.max(0.4, Math.min(1.8, score / 60));
  });
  const scoreWeightedAllocs = rawAllocs.map((alloc, i) => alloc * scoreFactors[i]);

  const aiPcts = normalizeAllocs(scoreWeightedAllocs, { maxPcts: stockData.map((s) => calcAllocMax(s)) })
    .map((pct) => Math.min(100, Math.round(pct * (targetTotalPct / 100))));
  const diffs = safeUserPcts.map((u: number, i: number) => aiPcts[i] - u);
  // 正确的仓位计算：所有个股仓位百分比之和；是否超限以配置的最大总仓位为准
  const totalUser = safeUserPcts.reduce((a: number, b: number) => a + b, 0);
  const isOverMaxTotal = totalUser > DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct;

  // ═══ Risk Appetite: higher AI alloc = higher risk tolerance ═══
  const riskAppetites = useMemo(() => {
    return aiPcts.map((ai, i) => calcRiskAppetite(ai, safeUserPcts[i]));
  }, [aiPcts, safeUserPcts]);

  // === Real-time Intraday Data ===
  const [realtimeData, setRealtimeData] = useState<Record<string, { price: number; change: number; changePct: number; open: number; high: number; low: number; prevClose: number; volume: number; time: string }>>({});
  const [expandedSignals, setExpandedSignals] = useState<Set<string>>(new Set());
  const [expandedTechnicalPanel, setExpandedTechnicalPanel] = useState(true);

  const [rtLastUpdate, setRtLastUpdate] = useState<string>("");
  // Display stocks with risk appetite applied (more aggressive when AI says buy more)
  const displayStocks = useMemo(() => {
    return stockData.map((s, i) => {
      const appetite = riskAppetites[i];
      // 总是基于真实历史价格重新计算指标，避免使用 STOCKS 中的硬编码默认值
      const prices = priceHistory[s.ticker] || [s.close];
      const vols = volumeHistory[s.ticker] || [];
      const highs = highHistory[s.ticker];
      const lows = lowHistory[s.ticker];
      // 如有实时行情，把实时价作为当前价参与关键价位计算，避免压力位/支撑位滞后
      const rt = realtimeData[s.ticker];
      const currentPrice = rt && rt.price > 0 ? rt.price : undefined;
      let result = recalcFromHistory(s, prices, vols, {
        riskAppetite: appetite,
        currentPrice,
        highs,
        lows,
      });
      // 用实时价格覆盖收盘价和当日涨跌幅，保证卡片与指标一致
      if (currentPrice) {
        result = { ...result, close: rt.price, prevClose: rt.prevClose, ret1d: rt.changePct };
      }
      return result;
    });
  }, [stockData, riskAppetites, priceHistory, volumeHistory, highHistory, lowHistory, realtimeData]);

  // Keep a valid stock selected after refresh; auto-select the first real stock
  // if nothing is selected or the saved one no longer exists.
  useEffect(() => {
    if (displayStocks.length === 0) return;
    const exists = displayStocks.some((s) => s.ticker === selectedTicker);
    if (!exists) {
      const first = displayStocks.find((s) => !s.isPlaceholder);
      setSelectedTicker(first?.ticker ?? null);
    }
  }, [displayStocks, selectedTicker]);

  // 用纯历史日线重新计算选中股票的指标，不跟随实时行情变化，避免投资决策查询 key 每次实时轮询都变导致永远 loading
  const stableSelectedStock = useMemo(() => {
    const base = stockData.find(s => s.ticker === selectedTicker);
    if (!base) return null;
    const prices = priceHistory[base.ticker] || [base.close];
    const vols = volumeHistory[base.ticker] || [];
    const highs = highHistory[base.ticker];
    const lows = lowHistory[base.ticker];
    return recalcFromHistory(base, prices, vols, { highs, lows });
  }, [stockData, selectedTicker, priceHistory, volumeHistory, highHistory, lowHistory]);

  // 用纯历史日线重新计算所有可见股票的指标，用于批量 AI 决策输入，避免实时行情每次轮询都触发重新决策
  const stableDisplayStocks = useMemo(() => {
    return stockData.map((s) => {
      const prices = priceHistory[s.ticker] || [s.close];
      const vols = volumeHistory[s.ticker] || [];
      const highs = highHistory[s.ticker];
      const lows = lowHistory[s.ticker];
      return recalcFromHistory(s, prices, vols, { highs, lows });
    });
  }, [stockData, priceHistory, volumeHistory, highHistory, lowHistory]);

  useEffect(() => {
    console.log("[Home] stableSelectedStock", {
      selectedTicker,
      ticker: stableSelectedStock?.ticker,
      isPlaceholder: stableSelectedStock?.isPlaceholder,
      historyPrices: stableSelectedStock ? (priceHistory[stableSelectedStock.ticker] || []).length : 0,
    });
  }, [stableSelectedStock, selectedTicker, priceHistory]);

  const watchlistTickers = useMemo(() => dbStocks?.map((s) => s.ticker) || [], [dbStocks]);

  const { data: newsSentiment, refetch: refetchNewsSentiment } = trpc.stock.getNewsSentiment.useQuery(
    { ticker: selectedTicker ?? "", name: stableSelectedStock?.name, watchlist: watchlistTickers },
    { enabled: !!selectedTicker, staleTime: 5 * 60 * 1000, refetchInterval: 60 * 1000 }
  );

  const { data: watchlistNews } = trpc.stock.getWatchlistNewsSentiment.useQuery(
    { tickers: watchlistTickers },
    { enabled: isAuthenticated && watchlistTickers.length > 0, staleTime: 5 * 60 * 1000, refetchInterval: 60 * 1000 }
  );

  const { data: fundamentalData, refetch: refetchFundamental } = trpc.fundamental.getFundamental.useQuery(
    { ticker: selectedTicker ?? "" },
    { enabled: !!selectedTicker, staleTime: 5 * 60 * 1000, refetchInterval: 5 * 60 * 1000 }
  );

  const decisionsInput = useMemo(() => {
    const ctx: DecisionInputContext = {
      selectedTicker: selectedTicker ?? "",
      priceHistory,
      volumeHistory,
      marketSentiment,
      newsSentiment,
      fundamentalData,
      trendResearchScores,
      userPcts,
      totalUser,
      currentDate,
    };
    const inputs: DecisionInput[] = [];
    stableDisplayStocks.forEach((s, i) => {
      if (s.isPlaceholder) return;
      const input = buildSingleDecisionInput(s, i, ctx);
      if (input) inputs.push(input);
    });
    return inputs.length > 0 ? inputs : null;
  }, [
    stableDisplayStocks,
    priceHistory,
    volumeHistory,
    marketSentiment,
    newsSentiment,
    fundamentalData,
    trendResearchScores,
    userPcts,
    totalUser,
    currentDate,
    selectedTicker,
  ]);

  const debouncedDecisionsInput = useDebounce(decisionsInput, 300);

  const {
    data: batchDecisionData,
    isFetching: stockDecisionsLoading,
    error: stockDecisionsError,
  } = trpc.ai.analyzeStockDecisions.useQuery(
    (debouncedDecisionsInput ?? []) as unknown as Parameters<typeof trpc.ai.analyzeStockDecisions.useQuery>[0],
    {
      enabled: !!debouncedDecisionsInput && debouncedDecisionsInput.length > 0,
      retry: 2,
      staleTime: 5 * 60 * 1000,
    }
  );

  useEffect(() => {
    if (!batchDecisionData) return;
    console.log("[Home] analyzeStockDecisions success", {
      successCount: Object.keys(batchDecisionData.results).length,
      errorCount: Object.keys(batchDecisionData.errors).length,
    });
    setStockDecisions(prev => ({ ...prev, ...batchDecisionData.results }));
  }, [batchDecisionData]);

  const [interpretationRequested, setInterpretationRequested] = useState(false);
  const {
    data: stockInterpretation,
    isPending: stockInterpretationLoading,
    mutate: generateInterpretation,
  } = trpc.ai.generateStockInterpretation.useMutation();

  const selectedStockDecision = selectedTicker ? stockDecisions[selectedTicker] : null;

  useEffect(() => {
    if (interpretationRequested && selectedStockDecision) {
      generateInterpretation(selectedStockDecision);
    }
  }, [interpretationRequested, selectedStockDecision, generateInterpretation]);

  const fetchRealtime = useCallback(async () => {
    // Sync date to today before fetching
    const today = getRealToday();
    const todayStr = formatDate(today);
    setCurrentDate(today);
    setUserItem(userId, "current_date", todayStr);

    // 同步刷新技术面/消息面/基本面数据，保证投资决策基于最新信息
    await Promise.allSettled([
      refetchDailyHistory(),
      refetchMarketSentiment(),
      ...(selectedTicker ? [refetchNewsSentiment(), refetchFundamental()] : []),
    ]);

    const result = await refetchRealtimeQuotes();
    const newData = result.data;
    if (!newData) {
      console.log("实时数据失败或暂无数据");
      return;
    }

    const now = new Date();
    const timeStr = `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;

    const rtData: Record<string, { price: number; change: number; changePct: number; open: number; high: number; low: number; prevClose: number; volume: number; time: string }> = {};
    for (const [ticker, item] of Object.entries(newData)) {
      rtData[ticker] = { ...item, time: timeStr };
    }
    if (Object.keys(rtData).length > 0) {
      setRealtimeData(prev => ({ ...prev, ...rtData }));
      setRtLastUpdate(timeStr);
      console.log("实时数据成功:", Object.keys(rtData));

      // 注意：priceHistory / volumeHistory 已由 getDailyHistory 用真实日线初始化，
      // 实时行情仅用于展示盘中快照，不再覆盖历史序列，避免破坏指标一致性。
    } else {
      console.log("API无数据");
    }
  }, [userId, selectedTicker, refetchDailyHistory, refetchMarketSentiment, refetchNewsSentiment, refetchFundamental, refetchRealtimeQuotes]);

  // Auto-fetch realtime when switching to detail tab
  useEffect(() => {
    if (activeTab === "detail" && Object.keys(realtimeData).length === 0) {
      fetchRealtime();
    }
  }, [activeTab, fetchRealtime, realtimeData]);

  // Persist all state changes
  useEffect(() => { try { setUserItem(userId, "current_date", formatDate(currentDate)); } catch { /* */ } }, [currentDate, userId]);





  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3 mb-1">
              <Wallet className="w-7 h-7 text-blue-500" />
              <h1 className="text-xl font-bold">仓位管理系统</h1>
              <Link to="/citic-futures" className="ml-2 px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded text-xs font-bold flex items-center gap-1 transition">
                <BarChart3 className="w-3 h-3" /> 大盘研判
              </Link>
              <Link to="/backtest" className="ml-2 px-3 py-1 bg-indigo-500 hover:bg-indigo-600 text-white rounded text-xs font-bold flex items-center gap-1 transition">
                <LineChart className="w-3 h-3" /> 回测系统
              </Link>
            </div>
            <div className="flex items-center gap-3">
              {user && (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-muted rounded-lg">
                    <User className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{user.name || "用户"}</span>
                  </div>
                  <button
                    onClick={logout}
                    className="px-3 py-1.5 bg-muted hover:bg-destructive/10 text-destructive rounded-lg text-sm font-medium transition flex items-center gap-1.5"
                    title="退出登录"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>退出</span>
                  </button>
                </div>
              )}
              <button
                disabled={createShareLink.isPending}
                onClick={async () => {
                  try {
                    const url = await generateShareUrl();
                    if (url) {
                      navigator.clipboard?.writeText(url);
                      setShareUrl(url);
                      // Also update browser URL bar
                      window.history.replaceState({}, "", url);
                      // Share link copied
                    }
                  } catch { /* ignore */ }
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-lg text-sm font-bold transition flex items-center gap-2"
              >
                <Share2 className="w-4 h-4"/> {createShareLink.isPending ? "生成中..." : "生成分享链接"}
              </button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            <CalendarDays className="w-3 h-3 inline mr-1"/>
            今日: {formatDate(currentDate)}（{getDayOfWeek(currentDate)}）| 实时行情 → 支撑位/压力位 → 仓位建议
          </p>
          <p className="text-[11px] text-slate-400 mt-1.5">
            <Info className="w-3 h-3 inline mr-1" />
            分析结果由 AI 生成，仅供参考，请结合自身情况决策。
          </p>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">

        {/* ═══════ EXTERNAL EVENT ALERTS ═══════ */}
        <PreMarketBrief holdings={displayStocks} positions={safeUserPcts} />
        <StopLossAlertWatcher stocks={displayStocks} />

        {/* ═══════ EMPTY STATE ═══════ */}
        {stockData.length === 0 && (
          <div className="rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 p-8 text-center">
            <Wallet className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <div className="text-lg font-bold text-gray-700 mb-1">暂无持仓股票</div>
            <div className="text-sm text-muted-foreground mb-4">请添加真实股票，所有操作建议将基于真实行情数据由 AI 生成</div>
            <button
              onClick={() => setShowAddStock(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-bold"
            >
              + 添加第一只股票
            </button>
          </div>
        )}

        {/* ═══════ STATUS CARDS ═══════ */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="bg-blue-50 border-blue-300">
            <CardContent className="p-3">
              <div className="text-xs text-blue-600 font-bold">当前日期</div>
              <div className="text-xl font-black text-blue-700">{formatShort(currentDate)}</div>
              <div className="text-xs text-muted-foreground">{getDayOfWeek(currentDate)}</div>
            </CardContent>
          </Card>
          <Card className="bg-amber-50 border-amber-300">
            <CardContent className="p-3">
              <div className="text-xs text-amber-600 font-bold">持仓数量</div>
              <div className="text-xl font-black text-amber-700">{stockData.length}只</div>
              <div className="text-xs text-muted-foreground">{stockData.length > 0 ? "实时跟踪中" : "请添加股票"}</div>
            </CardContent>
          </Card>
          {!isOverMaxTotal && (
            <Card className="bg-emerald-50 border-emerald-300">
              <CardContent className="p-3">
                <div className="text-xs text-emerald-600 font-bold">你的仓位</div>
                <div className="text-2xl font-black text-emerald-700">{totalUser}%</div>
                <div className="text-xs text-muted-foreground">{
                  totalUser >= DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct
                    ? (totalUser > DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct ? "超仓！" : "达到上限")
                    : `余${DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct - totalUser}%`
                }</div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Focus keywords editor */}
        <Card className="border-dashed">
          <CardContent className="p-3 flex flex-wrap items-center gap-3">
            <span className="text-xs font-bold text-muted-foreground whitespace-nowrap">监控关键词</span>
            <input
              type="text"
              value={kwInput}
              onChange={(e) => setKwInput(e.target.value)}
              onBlur={commitKeywords}
              onKeyDown={(e) => { if (e.key === "Enter") commitKeywords(); }}
              className="flex-1 min-w-[200px] text-sm border border-input rounded px-2 py-1 bg-background"
              placeholder="AI,CPO,光模块,算力,...（逗号分隔）"
            />
            <button
              type="button"
              onClick={commitKeywords}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-bold transition"
            >
              保存
            </button>
          </CardContent>
        </Card>


        {/* Real-time Refresh Bar */}
        <Card className="border-2 border-emerald-300">
          <CardContent className="p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <Radio className={`w-5 h-5 ${rtLoading ? "text-emerald-400 animate-pulse" : "text-emerald-600"}`} />
                <span className="font-bold text-sm">盘中实时行情</span>
                {rtLastUpdate && <Badge variant="outline" className="text-xs">最后更新 {rtLastUpdate}</Badge>}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowAddStock(!showAddStock)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-bold transition flex items-center gap-2"
                >
                  + 新增股票
                </button>
                <button
                  onClick={fetchRealtime}
                  disabled={rtLoading}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 text-white rounded-lg text-sm font-bold transition flex items-center gap-2"
                >
                  <Activity className="w-4 h-4" /> {rtLoading ? "刷新中..." : "刷新实时行情"}
                </button>

              </div>
            </div>
            {showAddStock && (
              <div className="mt-3 p-3 bg-blue-50 border-2 border-blue-300 rounded-lg flex gap-2 flex-wrap items-end">
                <div className="flex-1 min-w-[120px]">
                  <label className="text-xs font-bold text-blue-700 block mb-1">股票代码</label>
                  <input type="text" value={newTicker} onChange={e => setNewTicker(e.target.value.toUpperCase())} placeholder="如: 600519.SH" className="w-full px-2 py-1 border rounded text-sm" />
                </div>
                <div className="flex-1 min-w-[100px]">
                  <label className="text-xs font-bold text-blue-700 block mb-1">股票名称</label>
                  <input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="如: 贵州茅台" className="w-full px-2 py-1 border rounded text-sm" />
                </div>
                <button onClick={addStock} className="px-4 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-bold">确认添加</button>
                <button onClick={() => setShowAddStock(false)} className="px-3 py-1 bg-gray-400 hover:bg-gray-500 text-white rounded text-sm">取消</button>
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2">
              {displayStocks.map((s) => {
                const rt = realtimeData[s.ticker];
                const hasRt = !!rt;
                const isUp = hasRt && rt.changePct > 0;
                const isDown = hasRt && rt.changePct < 0;
                const support = s.support ?? s.ma10 * 0.98;
                const resistance = s.resistance ?? s.ma5 * 1.02;
                const isSelected = selectedTicker === s.ticker;
                // 以统一的 AI 仓位评分 diff 作为主要提示依据，与仓位调整 tab 同源
                const hint = getStockActionHint(stockDecisions[s.ticker]);
                const cardIdx = displayStocks.findIndex(x => x.ticker === s.ticker);
                const cardUserPct = safeUserPcts[cardIdx] ?? 0;
                const dailyChange = rt?.changePct ?? s.ret1d;
                const emergency = getEmergencyAdvice(dailyChange, support);
                return (
                  <div
                    key={s.ticker}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedTicker(s.ticker)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSelectedTicker(s.ticker); }}
                    className={`relative p-3 rounded-lg border-2 cursor-pointer transition hover:shadow-md ${
                      isSelected
                        ? "ring-2 ring-blue-500 border-blue-400 bg-blue-50/60"
                        : isUp
                        ? "border-red-200 bg-red-50 hover:border-red-300"
                        : isDown
                        ? "border-emerald-200 bg-emerald-50 hover:border-emerald-300"
                        : "border-gray-200 bg-gray-50 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="font-bold text-sm truncate">{s.name}</div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm(`确定删除 ${s.name}(${s.ticker}) 吗？`)) {
                            setStockData(prev => prev.filter(x => x.ticker !== s.ticker));
                            removeStockFromDb(s.ticker);
                            if (selectedTicker === s.ticker) setSelectedTicker(null);
                          }
                        }}
                        className="text-gray-400 hover:text-red-600 hover:bg-red-50 p-1 rounded transition"
                        title="删除该股票"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className={`font-black ${hasRt ? "text-lg" : "text-base text-muted-foreground"}`}>
                      {hasRt ? rt.price.toFixed(2) : s.close.toFixed(2)}
                      {!hasRt && <span className="text-xs font-normal text-muted-foreground ml-1">(昨收)</span>}
                    </div>
                    {hasRt ? (
                      <div className={`text-xs font-bold ${isUp ? "text-red-600" : isDown ? "text-emerald-600" : "text-gray-500"}`}>
                        {rt.changePct > 0 ? "+" : ""}{rt.changePct.toFixed(2)}%
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground">等待刷新...</div>
                    )}
                    <div className="text-xs text-muted-foreground mt-1">
                      {hasRt ? `高${rt.high.toFixed(2)} 低${rt.low.toFixed(2)}` : `昨收 ${s.close.toFixed(2)}`}
                    </div>
                    <div className="text-xs mt-1">
                      <span className="text-emerald-600">支撑{support.toFixed(1)}</span> | <span className="text-red-600">压力{resistance.toFixed(1)}</span>
                    </div>
                    {(() => {
                      const change = rt?.changePct ?? s.ret1d;
                      if (change <= -7) {
                        return (
                          <div className="text-[10px] mt-1.5 px-2 py-0.5 rounded-full border inline-block font-bold bg-rose-100 text-rose-700 border-rose-300">
                            趋势急转 · 单日暴跌{change.toFixed(1)}%
                          </div>
                        );
                      }
                      if (change <= -5) {
                        return (
                          <div className="text-[10px] mt-1.5 px-2 py-0.5 rounded-full border inline-block font-bold bg-orange-100 text-orange-700 border-orange-300">
                            转弱观察 · 单日大跌{change.toFixed(1)}%
                          </div>
                        );
                      }
                      const isBull = s.ma5 > s.ma10 && s.ma10 > s.ma20;
                      const isBear = s.ma5 < s.ma10 && s.ma10 < s.ma20;
                      const trendLabel = isBull ? "上升趋势" : isBear ? "下降趋势" : "震荡趋势";
                      const trendClass = isBull ? "bg-red-50 text-red-600 border-red-200" : isBear ? "bg-emerald-50 text-emerald-600 border-emerald-200" : "bg-amber-50 text-amber-600 border-amber-200";
                      return (
                        <div className={`text-[10px] mt-1.5 px-2 py-0.5 rounded-full border inline-block font-medium ${trendClass}`}>
                          {trendLabel} · MA5/10/20
                        </div>
                      );
                    })()}
                    {emergency ? (
                      <div className="text-xs mt-1.5 px-2 py-1 rounded font-bold bg-rose-50 border-2 border-rose-500 text-rose-700 animate-emergency-pulse">
                        {emergency.label}
                      </div>
                    ) : (
                      <div className={`text-xs mt-1.5 px-2 py-1 rounded font-medium ${hint.bgClass} ${hint.colorClass}`}>
                        <span className="mr-1">{hint.icon}</span>{hint.text}
                      </div>
                    )}
                    {(() => {
                      const decision = stockDecisions[s.ticker];
                      if (!decision || emergency) return null;
                      const tops = pickTopSignals(s.topSignals, 2);
                      const bots = pickTopSignals(s.bottomSignals, 2);
                      const hasStrongTop = tops.some((w) => w.level !== "caution");
                      const hasStrongBot = bots.some((w) => w.level !== "caution");
                      const conflict = hasStrongTop && hasStrongBot;
                      const isHighPosition = typeof decision.finalTargetPositionPct === "number" && cardUserPct >= decision.finalTargetPositionPct;
                      const shouldShow = conflict || isHighPosition;
                      if (!shouldShow || !decision.levels) return null;
                      return (
                        <div className="text-[10px] mt-1 px-2 py-1 rounded bg-slate-50 text-slate-600 border border-slate-200">
                          💡 {buildConditionalAdvice(decision.finalAction, decision.levels, cardUserPct, conflict)}
                        </div>
                      );
                    })()}

                    {emergency && (
                      <div className="mt-2 p-2 bg-orange-50 rounded-md border border-orange-200">
                        <div className="text-[10px] text-orange-600 font-bold mb-0.5">建议操作</div>
                        {(() => {
                          const recommended = emergency.schemes.find((s) => s.name.includes("推荐")) ?? emergency.schemes[1] ?? emergency.schemes[0];
                          return recommended ? (
                            <div className="text-[10px] text-slate-700">
                              <strong>{recommended.name.replace("（推荐）", "")}</strong>：{recommended.desc}
                            </div>
                          ) : null;
                        })()}
                      </div>
                    )}
                    {/* 见顶/企稳信号（经共振/量价过滤后展示） */}
                    <div className="mt-1.5 space-y-1">
                      {(() => {
                        const tops = pickTopSignals(s.topSignals, 2);
                        const bots = pickTopSignals(s.bottomSignals, 2);
                        const hasStrongTop = tops.some((w) => w.level !== "caution");
                        const hasStrongBot = bots.some((w) => w.level !== "caution");
                        const conflict = hasStrongTop && hasStrongBot;

                        if (conflict) {
                          return (
                            <div className="text-[10px] text-orange-600 font-bold">⚠️ 信号矛盾，观望</div>
                          );
                        }

                        return (
                          <>
                            {tops.length > 0 ? (
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className={`text-[10px] font-bold ${hasStrongTop ? "text-red-600" : "text-orange-500"}`}>
                                  {hasStrongTop ? "🔴见顶" : "🔶见顶观察"}
                                </span>
                                {tops.map((w, i) => <SignalBadge key={`top-${i}`} w={w} category="top" />)}
                              </div>
                            ) : (
                              <div className="text-[10px] text-gray-400">🔴见顶：暂无</div>
                            )}
                            {bots.length > 0 ? (
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className={`text-[10px] font-bold ${hasStrongBot ? "text-emerald-600" : "text-blue-500"}`}>
                                  {hasStrongBot ? "🟢企稳" : "🔷企稳观察"}
                                </span>
                                {bots.map((w, i) => <SignalBadge key={`bot-${i}`} w={w} category="bottom" />)}
                              </div>
                            ) : (
                              <div className="text-[10px] text-gray-400">🟢企稳：暂无</div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>


        {/* Tabs */}
        <Tabs defaultValue="detail" value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="inline-flex bg-slate-100/80 rounded-full p-1 h-auto gap-1 mx-auto w-full md:w-auto md:mx-0 border border-slate-200/60">
            <TabsTrigger value="position" className="rounded-full px-4 py-2 text-sm data-[state=active]:bg-slate-900 data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:text-slate-500 data-[state=inactive]:hover:text-slate-700 data-[state=inactive]:hover:bg-slate-200/50 transition-all"><Wallet className="w-4 h-4 mr-1.5"/> 仓位调整</TabsTrigger>
            <TabsTrigger value="detail" className="rounded-full px-4 py-2 text-sm data-[state=active]:bg-slate-900 data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:text-slate-500 data-[state=inactive]:hover:text-slate-700 data-[state=inactive]:hover:bg-slate-200/50 transition-all"><Activity className="w-4 h-4 mr-1.5"/> 详细分析</TabsTrigger>
            <TabsTrigger value="trend" className="rounded-full px-4 py-2 text-sm data-[state=active]:bg-slate-900 data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:text-slate-500 data-[state=inactive]:hover:text-slate-700 data-[state=inactive]:hover:bg-slate-200/50 transition-all"><TrendingUp className="w-4 h-4 mr-1.5"/> 趋势研究</TabsTrigger>
            <TabsTrigger value="charts" className="rounded-full px-4 py-2 text-sm data-[state=active]:bg-slate-900 data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:text-slate-500 data-[state=inactive]:hover:text-slate-700 data-[state=inactive]:hover:bg-slate-200/50 transition-all"><BarChart3 className="w-4 h-4 mr-1.5"/> 走势图表</TabsTrigger>
          </TabsList>

          

          {/* Tab: Position */}
          <TabsContent value="position" className="space-y-6 mt-6">
            <div className="flex gap-3 justify-center flex-wrap">
              <button 
                onClick={async () => {
                  // Save to localStorage + DB + sync full data to URL for sharing
                  setUserItem(userId, "position_pcts", JSON.stringify(userPcts));
                  savePositionPctsToDb(userPcts, stockData);
                  const shareUrl = await generateShareUrl();
                  if (shareUrl) {
                    window.history.replaceState({}, "", shareUrl);
                    setShareUrl(shareUrl);
                  }
                  setSaved(true);
                }}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-full text-sm font-semibold transition-all flex items-center gap-2 shadow-sm hover:shadow-md active:scale-95"
              >
                <Save className="w-4 h-4"/> 保存仓位
              </button>
              <button 
                onClick={() => { 
                  const defaults = stockData.map(() => Math.floor(100 / stockData.length));
                  setUserPcts(defaults); 
                  setUserItem(userId, "position_pcts", JSON.stringify(defaults));
                  savePositionPctsToDb(defaults, stockData);
                  setTimeout(async () => {
                    const url = await generateShareUrl();
                    if (url) window.history.replaceState({}, "", url);
                  }, 0);
                  setSaved(true);
                }}
                className="px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-full text-sm font-semibold transition-all active:scale-95"
              >
                恢复默认
              </button>
            </div>
            
            {/* Saved confirmation + share URL */}
            {saved && shareUrl && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-center">
                <div className="text-sm text-emerald-700 font-bold mb-1">保存成功！</div>
                <div className="text-xs text-muted-foreground mb-2">复制下方链接，换手机/电脑打开就是同样的仓位：</div>
                <div className="flex gap-2">
                  <input type="text" value={shareUrl} readOnly className="flex-1 text-xs p-2 bg-white border rounded" onClick={(e) => (e.target as HTMLInputElement).select()} />
                  <button 
                    onClick={() => navigator.clipboard?.writeText(shareUrl).then(() => alert("链接已复制！发给任何人打开都能看到你的仓位"))}
                    className="px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-xs font-bold"
                  >
                    复制
                  </button>
                </div>
              </div>
            )}

            <Card className="border-2 border-blue-200">
              <CardHeader className="bg-blue-50 pb-2">
                <CardTitle className="text-sm">拖动滑块设置你的仓位（0-100%）</CardTitle>
                <p className="text-[10px] text-slate-500 mt-1">
                  下方“AI 组合权重”指该股票在整体投资组合中的建议占比，所有股票之和为 100%；个股层面的买卖目标请查看该股票的决策面板。
                </p>
              </CardHeader>
              <CardContent className="p-4 space-y-6">
                {stockData.map((s, i) => {
                  const d = diffs[i];
                  const dir = d > 0 ? "up" : d < 0 ? "down" : "same";
                  return (
                    <div key={s.ticker} className={`p-4 rounded-lg border-2 ${dir === "up" ? "border-red-200" : dir === "down" ? "border-emerald-200" : "border-gray-100"}`}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{s.name}</span>
                          <Badge variant="outline" className="text-xs">{s.close.toFixed(2)}</Badge>
                          <Badge variant="outline" className="text-xs">预测{s.predScore}分</Badge>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground">
                            你的 <span className="font-bold text-lg">{userPcts[i]}%</span>
                            <span className="mx-1">|</span>
                            <span className="inline-flex items-center gap-0.5" title="该股票在整体投资组合中的建议占比，所有股票之和为 100%">
                              AI 组合权重
                              <Info className="w-3 h-3 text-slate-400" />
                              <span className="font-bold text-lg text-red-600">{aiPcts[i]}%</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="relative pt-2 pb-1">
                        <Slider value={[userPcts[i]]} onValueChange={(v) => handleSlider(i, v)} min={0} max={100} step={1} className="[&_[role=slider]]:border-blue-500 [&_[role=slider]]:bg-white [&_[role=slider]]:shadow-md [&_.bg-primary]:bg-gradient-to-r [&_.bg-primary]:from-blue-400 [&_.bg-primary]:to-blue-600" />
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-3"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2"><span className="text-xs w-10 text-slate-500 font-medium">你的</span><div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-slate-500 rounded-full" style={{ width: `${userPcts[i]}%` }} /></div></div>
                        <div className="flex items-center gap-2"><span className="text-xs w-10 text-blue-600 font-bold">AI</span><div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className={`h-full rounded-full ${dir === "up" ? "bg-gradient-to-r from-red-400 to-red-500" : dir === "down" ? "bg-gradient-to-r from-emerald-400 to-emerald-500" : "bg-gradient-to-r from-blue-400 to-blue-500"}`} style={{ width: `${aiPcts[i]}%` }} /></div></div>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">{d > 0 ? `建议加${d}%，${s.signals.join("、")}` : d < 0 ? `建议减${Math.abs(d)}%，${s.signals.join("、")}` : "建议维持"}</div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {diffs.filter((d: number) => d > 0).length > 0 && (
                <Card className="rounded-2xl border-red-200 shadow-sm"><CardHeader className="bg-red-50/60 pb-2 pt-3 rounded-t-2xl"><CardTitle className="text-sm flex items-center gap-1.5 text-red-700"><ArrowUp className="w-4 h-4"/> 加重</CardTitle></CardHeader><CardContent className="p-3">{stockData.map((s, idx) => diffs[idx] > 0 ? <div key={s.ticker} className="flex justify-between py-1.5 text-sm border-b border-slate-50 last:border-0"><span className="font-medium text-slate-700">{s.name}</span><span className="text-red-500 font-semibold">+{diffs[idx]}%</span></div> : null)}</CardContent></Card>
              )}
              {diffs.filter((d: number) => d < 0).length > 0 && (
                <Card className="rounded-2xl border-orange-200 shadow-sm"><CardHeader className="bg-orange-50/60 pb-2 pt-3 rounded-t-2xl"><CardTitle className="text-sm flex items-center gap-1.5 text-orange-700"><ArrowDown className="w-4 h-4"/> 降低</CardTitle></CardHeader><CardContent className="p-3">{stockData.map((s, idx) => diffs[idx] < 0 ? <div key={s.ticker} className="flex justify-between py-1.5 text-sm border-b border-slate-50 last:border-0"><span className="font-medium text-slate-700">{s.name}</span><span className="text-orange-500 font-semibold">{diffs[idx]}%</span></div> : null)}</CardContent></Card>
              )}
              <Card className="rounded-2xl border-amber-200 shadow-sm"><CardContent className="p-4"><div className="font-bold text-amber-700 text-sm mb-2 flex items-center gap-1.5"><Info className="w-4 h-4"/> 纪律</div><ul className="text-xs text-amber-700/80 space-y-1.5"><li>• 加重分 2-3 次</li><li>• 降低先减 1/3</li><li>• {isOverMaxTotal ? `总仓位 ${totalUser}% 超过上限 ${DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct}%，请优先降仓` : `总仓位 ${totalUser}% / ${DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct}% ${totalUser < DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct ? `余 ${DEFAULT_UI_RISK_CONFIG.maxTotalPositionPct - totalUser}%` : "满仓"}`}</li></ul></CardContent></Card>
            </div>
          </TabsContent>

          {/* Tab: Detail Analysis */}
          <TabsContent value="detail" className="space-y-4 mt-6">
            {/* Market Sentiment Metrics */}
            <MarketSentimentPanel marketSentiment={marketSentiment} realtimeQuotes={realtimeData} />

            {/* 自选股消息聚合 */}
            <WatchlistNewsPanel data={watchlistNews || undefined} />

            {selectedTicker ? (() => {
              const s = displayStocks.find(x => x.ticker === selectedTicker);
              if (!s) return null;
              if (s.isPlaceholder) {
                return (
                  <Card className="border overflow-hidden">
                    <CardContent className="p-8 text-center text-muted-foreground">
                      <Activity className="w-8 h-8 mx-auto mb-2 animate-pulse text-muted-foreground/60" />
                      <p className="text-sm font-medium">正在加载 {s.name} 的真实行情数据...</p>
                      <p className="text-xs mt-1">首次加载需要 1-3 秒，请稍候</p>
                    </CardContent>
                  </Card>
                );
              }
              const idx = displayStocks.findIndex(x => x.ticker === selectedTicker);
              const rt = realtimeData[s.ticker];
              const hasRt = !!rt;
              const isUp = hasRt && rt.changePct > 0;
              const isDown = hasRt && rt.changePct < 0;
              const appetite = riskAppetites[idx];
              return (
              <>
              <Card className="rounded-2xl border-slate-100 shadow-sm overflow-hidden">
                {/* Header */}
                <CardHeader className="pb-3 pt-4 px-5 border-b border-slate-50">
                  <CardTitle className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-bold text-lg text-slate-900">{s.name}</span>
                      <Badge variant="outline" className="text-xs font-mono text-slate-500 border-slate-200 bg-white">{s.ticker}</Badge>
                      <Badge className="text-xs bg-slate-100 text-slate-600 hover:bg-slate-100 font-normal">{s.sector}</Badge>
                    </div>
                    <div className="text-right hidden sm:block">
                      <div className="text-xs text-slate-400">建议仓位</div>
                      <div className="text-lg font-bold text-slate-900">{aiPcts[idx]}%</div>
                    </div>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  {/* Sub-tabs for selected stock */}
                  <Tabs defaultValue="overview" className="w-full">
                    <TabsList className="grid w-full grid-cols-2 mb-3">
                      <TabsTrigger value="overview" className="text-xs"><LayoutGrid className="w-3 h-3 mr-1"/>行情概览</TabsTrigger>
                      <TabsTrigger value="technical" className="text-xs"><Activity className="w-3 h-3 mr-1"/>技术分析</TabsTrigger>
                    </TabsList>

                    <TabsContent value="technical" className="space-y-3">
                  {/* ═══ Technical Analysis Collapsible Panel ═══ */}
                  <Collapsible open={expandedTechnicalPanel} onOpenChange={setExpandedTechnicalPanel}>
                    <div className={`rounded-lg border-2 p-3 ${(s.warnings || []).some(w => w.level === "critical") ? "bg-red-50 border-red-500" : (s.warnings || []).length > 0 ? "bg-orange-50 border-orange-400" : "bg-slate-50 border-slate-200"}`}>
                      <CollapsibleTrigger asChild>
                        <button className="flex w-full items-center justify-between text-left">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className={`w-4 h-4 ${(s.warnings || []).some(w => w.level === "critical") ? "text-red-600" : "text-orange-600"}`} />
                            <span className={`text-xs font-bold ${(s.warnings || []).some(w => w.level === "critical") ? "text-red-700" : "text-orange-700"}`}>技术预警信号{(s.warnings || []).length >= 3 ? "（多指标共振）" : ""}</span>
                            <Badge variant="outline" className={`text-xs ${(s.warnings || []).some(w => w.level === "critical") ? "border-red-500 text-red-600" : "border-orange-400 text-orange-600"}`}>{(s.warnings || []).length}项</Badge>
                          </div>
                          <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${expandedTechnicalPanel ? "rotate-180" : ""}`} />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="overflow-hidden transition-all data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
                        <div className="pt-3 space-y-3">
                          {/* 见顶/企稳信号汇总 */}
                          <div className="space-y-2">
                            <div className="text-xs font-bold text-slate-700 flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5"/> 趋势转折信号汇总</div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div className="p-2 bg-red-50 border border-red-100 rounded">
                                <div className="text-[10px] font-bold text-red-700 mb-1">🔴 见顶信号 ({(s.topSignals || []).length})</div>
                                {(s.topSignals || []).length > 0 ? (
                                  <ul className="space-y-0.5">
                                    {pickTopSignals(s.topSignals, 4).map((w, i) => (
                                      <li key={`top-${i}`} className="text-[11px] text-red-700 flex items-start gap-1">
                                        <span className={`mt-0.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${w.level === "critical" ? "bg-red-500" : "bg-orange-400"}`} />
                                        <span title={w.whyBrief}><strong>{w.type}</strong>：{w.msg}</span>
                                      </li>
                                    ))}
                                  </ul>
                                ) : <div className="text-[11px] text-gray-500">暂无见顶信号</div>}
                              </div>
                              <div className="p-2 bg-emerald-50 border border-emerald-100 rounded">
                                <div className="text-[10px] font-bold text-emerald-700 mb-1">🟢 企稳信号 ({(s.bottomSignals || []).length})</div>
                                {(s.bottomSignals || []).length > 0 ? (
                                  <ul className="space-y-0.5">
                                    {pickTopSignals(s.bottomSignals, 4).map((w, i) => (
                                      <li key={`bot-${i}`} className="text-[11px] text-emerald-700 flex items-start gap-1">
                                        <span className={`mt-0.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${w.level === "critical" ? "bg-emerald-500" : "bg-blue-400"}`} />
                                        <span title={w.whyBrief}><strong>{w.type}</strong>：{w.msg}</span>
                                      </li>
                                    ))}
                                  </ul>
                                ) : <div className="text-[11px] text-gray-500">暂无企稳信号</div>}
                              </div>
                            </div>
                          </div>

                          {/* Warnings list */}
                          {(s.warnings || []).length > 0 && (
                            <div className="space-y-1.5">
                              {(s.warnings || []).map((w, wi) => {
                                const warnKey = `${s.ticker}-w-${wi}`;
                                const isExpanded = expandedSignals.has(warnKey);
                                return (
                                  <div key={wi} className="rounded p-1.5">
                                    <div className="flex items-start gap-1.5 text-xs">
                                      <span className={`mt-0.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${w.level === "critical" ? "bg-red-500" : w.level === "warning" ? "bg-orange-500" : "bg-amber-400"}`} />
                                      <span className={w.level === "critical" ? "text-red-700 font-medium" : w.level === "warning" ? "text-orange-700" : "text-amber-700"}>
                                        <strong>[{w.type}]</strong> {w.msg}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-muted-foreground mt-0.5 ml-3 pl-1.5 border-l-2 border-gray-300 flex items-center gap-1">
                                      <span className="flex-1">{w.whyBrief}</span>
                                      <button onClick={(e) => { e.stopPropagation(); setExpandedSignals(prev => { const n = new Set(prev); if (n.has(warnKey)) n.delete(warnKey); else n.add(warnKey); return n; }); }} className="text-blue-600 underline font-bold hover:text-blue-800 flex-shrink-0">{isExpanded ? "↑收起" : "↓展开"}</button>
                                    </div>
                                    {isExpanded && <div className="text-[11px] text-gray-600 mt-1 ml-3 p-2 bg-white rounded border leading-relaxed">{w.whyBrief}</div>}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* ═══ 方案三：多周期量价共振分析 ═══ */}
                          {/* Step 1: 日线位置判断 */}
                          {(() => {
                            const cfg = getTechnicalThresholds();
                            // Calculate position relative to support/resistance
                            const support = s.support ?? s.ma10 * 0.97;
                            const resistance = s.resistance ?? s.ma5 * 1.02;
                            const price = hasRt ? rt.price : s.close;
                            
                            // 60-minute pattern simulation (based on intraday range)
                            const dayRange = hasRt ? rt.high - rt.low : Math.abs(s.ret1d) * s.close / 100;
                            const dayAmplitude = hasRt ? ((rt.high - rt.low) / price) * 100 : Math.abs(s.ret1d);
                            const isDoji = dayAmplitude < 1.5; // 十字星
                            const isLongUpperShadow = hasRt ? (rt.high - Math.max(price, s.prevClose)) / dayRange > 0.6 : false;
                            
                            // Multi-period resonance analysis
                            let dayPos = "";
                            let hourPattern = "";
                            let resonance = "";
                            let action = "";
                            let actionColor = "text-gray-600";
                            let actionBg = "bg-gray-50";
                            let resonanceColor = "";
                            
                            // Day-level position
                            if (price < support * 1.01) {
                              dayPos = "靠近支撑位";
                              if (s.volRatio < cfg.volRatio.low && isDoji) {
                                hourPattern = "缩量十字星（抛压枯竭）";
                                resonance = "日线支撑 + 60分缩量十字 = 共振";
                                action = "✅ 高胜率加仓点";
                                actionColor = "text-red-700 font-bold";
                                actionBg = "bg-red-100 border-red-300";
                                resonanceColor = "text-red-600";
                              } else if (s.volRatio > cfg.volRatio.high) {
                                hourPattern = "放量下跌（恐慌盘）";
                                resonance = "日线支撑 + 60分放量下跌 = 未共振，等明天";
                                action = "⏸️ 恐慌下跌，等缩量再考虑";
                                actionColor = "text-orange-700 font-bold";
                                actionBg = "bg-orange-100 border-orange-300";
                                resonanceColor = "text-orange-600";
                              } else {
                                hourPattern = "正常震荡";
                                resonance = "日线支撑附近，等待量价确认";
                                action = "📊 在支撑位附近，观察量比变化";
                                actionColor = "text-blue-700";
                                actionBg = "bg-blue-50 border-blue-200";
                                resonanceColor = "text-blue-600";
                              }
                            } else if (price > resistance * 0.99) {
                              dayPos = "靠近压力位";
                              if (isLongUpperShadow && s.volRatio > cfg.volRatio.breakout) {
                                hourPattern = "放量长上影（主力出货）";
                                resonance = "日线压力 + 60分放量长上影 = 共振减仓";
                                action = "❌ 高胜率减仓点";
                                actionColor = "text-emerald-700 font-bold";
                                actionBg = "bg-emerald-100 border-emerald-300";
                                resonanceColor = "text-emerald-600";
                              } else if (s.volRatio > cfg.volRatio.breakout && price > s.prevClose) {
                                hourPattern = "放量阳线突破";
                                resonance = "日线压力 + 60分放量阳线 = 真突破";
                                action = "🚀 真突破，持有待涨";
                                actionColor = "text-red-700 font-bold";
                                actionBg = "bg-red-100 border-red-300";
                                resonanceColor = "text-red-600";
                              } else if (s.volRatio < cfg.volRatio.low) {
                                hourPattern = "缩量冲高";
                                resonance = "日线压力 + 60分缩量 = 假突破风险";
                                action = "⚠️ 上涨无力，不要追";
                                actionColor = "text-orange-700 font-bold";
                                actionBg = "bg-orange-100 border-orange-300";
                                resonanceColor = "text-orange-600";
                              } else {
                                hourPattern = "正常震荡";
                                resonance = "日线压力附近，观察能否放量突破";
                                action = "📊 在压力位附近，观望";
                                actionColor = "text-blue-700";
                                actionBg = "bg-blue-50 border-blue-200";
                                resonanceColor = "text-blue-600";
                              }
                            } else if (Math.abs(s.bias5) < 3 && s.volRatio > cfg.volRatio.weak) {
                              dayPos = "均线附近震荡";
                              hourPattern = "放量";
                              resonance = "横盘 + 量比放大 = 资金进场，即将变盘";
                              action = "📊 资金在打架，等方向明确";
                              actionColor = "text-purple-700";
                              actionBg = "bg-purple-50 border-purple-200";
                              resonanceColor = "text-purple-600";
                            } else {
                              dayPos = s.bias5 > 0 ? "均线上方（偏强）" : "均线下方（偏弱）";
                              hourPattern = dayAmplitude < 2 ? "窄幅震荡" : "宽幅震荡";
                              resonance = "趋势延续中";
                              action = s.bias5 > 0 ? "📈 走势偏强，持仓" : "📉 走势偏弱，减仓";
                              actionColor = s.bias5 > 0 ? "text-red-600" : "text-orange-600";
                              actionBg = s.bias5 > 0 ? "bg-red-50 border-red-200" : "bg-orange-50 border-orange-200";
                              resonanceColor = s.bias5 > 0 ? "text-red-600" : "text-orange-600";
                            }
                            
                            return (
                              <>
                                {/* Multi-period Resonance Analysis */}
                                <div className={`px-3 py-2 rounded-lg text-xs font-bold mb-2 border ${actionBg} ${actionColor}`}>
                                  {action}
                                </div>
                                
                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                                  <div className="font-bold text-slate-700 text-sm flex items-center gap-2">
                                    <Activity className="w-4 h-4"/> 多周期量价共振分析
                                  </div>
                                  <div className="grid grid-cols-3 gap-2 text-xs">
                                    <div className="p-2 bg-white rounded border">
                                      <div className="text-muted-foreground">日线位置</div>
                                      <div className="font-bold">{dayPos}</div>
                                    </div>
                                    <div className="p-2 bg-white rounded border">
                                      <div className="text-muted-foreground">60分钟形态</div>
                                      <div className="font-bold">{hourPattern}</div>
                                    </div>
                                    <div className="p-2 bg-white rounded border">
                                      <div className="text-muted-foreground">量比</div>
                                      <div className={`font-bold ${s.volRatio > cfg.volRatio.breakout ? "text-emerald-600" : s.volRatio < cfg.volRatio.low ? "text-orange-600" : ""}`}>{s.volRatio.toFixed(2)}x</div>
                                    </div>
                                  </div>
                                  <div className={`text-xs font-bold ${resonanceColor}`}>
                                    → {resonance}
                                  </div>
                                </div>
                              </>
                            );
                          })()}

                          {/* Risk Factors */}
                          {s.riskFactors.length > 0 && (
                            <div>
                              <div className="font-bold text-red-700 text-sm mb-1 flex items-center gap-1"><Zap className="w-4 h-4"/> 风险信号</div>
                              <ul className="space-y-0.5">{s.riskFactors.map((f, i) => <li key={i} className="text-sm text-red-600 flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-red-400 flex-shrink-0"/>{f}</li>)}</ul>
                            </div>
                          )}

                          {/* Technical Indicators - Compact */}
                          <div>
                            <div className="font-bold text-sm mb-1 flex items-center gap-2"><BarChart3 className="w-4 h-4"/> 技术指标</div>
                            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 text-xs">
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MA5 </span><strong>{s.ma5.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MA10 </span><strong>{s.ma10.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MA20 </span><strong>{s.ma20.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">乖离5日 </span><strong className={Math.abs(s.bias5) > getSectorTechnicalThresholds(s.sector).bias5.overbought ? "text-red-500" : ""}>{s.bias5 > 0 ? "+" : ""}{s.bias5.toFixed(1)}%</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">乖离20日 </span><strong className={Math.abs(s.bias20) > getSectorTechnicalThresholds(s.sector).bias20.high ? "text-red-500" : ""}>{s.bias20 > 0 ? "+" : ""}{s.bias20.toFixed(1)}%</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">RSI </span><strong className={s.rsi > getSectorTechnicalThresholds(s.sector).rsi.overboughtWarning ? "text-red-500" : s.rsi > 60 ? "text-orange-500" : s.rsi < getSectorTechnicalThresholds(s.sector).rsi.oversoldCritical ? "text-emerald-600" : ""}>{s.rsi.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MACD.DIF </span><strong className={s.macd > getSectorTechnicalThresholds(s.sector).macd.neutralThreshold ? "text-red-500" : "text-emerald-500"}>{s.macd > getSectorTechnicalThresholds(s.sector).macd.neutralThreshold ? "+" : ""}{s.macd.toFixed(3)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MACD.DEA </span><strong>{s.macdDea.toFixed(3)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">MACD.HIST </span><strong className={s.macdHist > getSectorTechnicalThresholds(s.sector).macd.neutralThreshold ? "text-red-500" : "text-emerald-500"}>{s.macdHist > getSectorTechnicalThresholds(s.sector).macd.neutralThreshold ? "+" : ""}{s.macdHist.toFixed(3)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">KDJ.K </span><strong className={s.kdjK !== null && s.kdjK > getSectorTechnicalThresholds(s.sector).kdj.overbought ? "text-red-500" : s.kdjK !== null && s.kdjK < getSectorTechnicalThresholds(s.sector).kdj.oversold ? "text-emerald-600" : ""}>{s.kdjK === null ? "N/A" : s.kdjK.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">KDJ.D </span><strong className={s.kdjD !== null && s.kdjD > getSectorTechnicalThresholds(s.sector).kdj.overbought ? "text-red-500" : s.kdjD !== null && s.kdjD < getSectorTechnicalThresholds(s.sector).kdj.oversold ? "text-emerald-600" : ""}>{s.kdjD === null ? "N/A" : s.kdjD.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">KDJ.J </span><strong className={s.kdjJ !== null && s.kdjJ > 100 ? "text-red-500" : s.kdjJ !== null && s.kdjJ < 0 ? "text-emerald-600" : ""}>{s.kdjJ === null ? "N/A" : s.kdjJ.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">OBV </span><strong>{(s.obv / 1e6).toFixed(1)}M</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">ADX </span><strong className={s.adx !== null && s.adx > getSectorTechnicalThresholds(s.sector).adx.trendStrong ? "text-red-500" : ""}>{s.adx === null ? "N/A" : s.adx.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">PDI/MDI </span><strong>{s.pdi === null ? "N/A" : s.pdi.toFixed(1)}/{s.mdi === null ? "N/A" : s.mdi.toFixed(1)}</strong></div>
                              <div className="p-1.5 bg-muted rounded"><span className="text-muted-foreground">量比 </span><strong className={s.volRatio > getSectorTechnicalThresholds(s.sector).volRatio.breakout ? "text-emerald-600" : s.volRatio < getSectorTechnicalThresholds(s.sector).volRatio.low ? "text-orange-600" : ""}>{s.volRatio.toFixed(2)}x</strong></div>
                            </div>
                          </div>

                          {/* Six Dimensions */}
                          <div>
                            <div className="font-bold text-sm mb-1 flex items-center gap-2"><Activity className="w-4 h-4"/> 六维回调风险评分（{s.riskScore}分{appetite > 0 ? <span className="text-emerald-600 font-normal text-xs"> 风偏+{appetite}</span> : ""}）</div>
                            <div className="space-y-1.5">
                              <DimBar label="乖离率（偏离均线越远越危险）" value={s.dim.bias} max={25} />
                              <DimBar label="RSI超买（越高越危险）" value={s.dim.rsi} max={20} />
                              <DimBar label="连涨天数（连涨越久越危险）" value={s.dim.up} max={15} />
                              <DimBar label="量价背离（价涨量缩=假突破）" value={s.dim.vol} max={15} />
                              <DimBar label="布林带上轨（触及上轨=压力位）" value={s.dim.bb} max={15} />
                              <DimBar label="MACD动能（红柱缩小=衰竭）" value={s.dim.macd} max={10} />
                            </div>
                          </div>
                        </div>
                      </CollapsibleContent>
                    </div>
                  </Collapsible>
                    </TabsContent>

                    <TabsContent value="overview" className="space-y-3">

                  {/* Price Row - Real-time + Returns */}
                  <div className="flex gap-2 flex-wrap">
                    {/* Real-time Price */}
                    {hasRt ? (
                      <div className={`px-4 py-2 rounded border-2 flex-shrink-0 ${isUp ? "border-red-300 bg-red-50" : isDown ? "border-emerald-300 bg-emerald-50" : "border-gray-300 bg-gray-50"}`}>
                        <div className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                          <Radio className="w-3 h-3"/> 实时价
                        </div>
                        <div className={`text-2xl font-black ${isUp ? "text-red-600" : isDown ? "text-emerald-600" : ""}`}>
                          {rt.price.toFixed(2)}
                        </div>
                        <div className={`text-xs font-bold ${isUp ? "text-red-600" : "text-emerald-600"}`}>
                          {rt.changePct > 0 ? "+" : ""}{rt.changePct.toFixed(2)}%
                        </div>
                      </div>
                    ) : (
                      <div className="px-4 py-2 rounded border-2 border-gray-300 bg-gray-50 flex-shrink-0">
                        <div className="text-xs font-bold text-muted-foreground">昨收价</div>
                        <div className="text-2xl font-black">{s.close.toFixed(2)}</div>
                        <div className="text-xs text-muted-foreground">等待刷新</div>
                      </div>
                    )}
                    {/* 1D / 5D / 20D */}
                    <div className="flex-1 grid grid-cols-3 gap-2 min-w-[200px]">
                      <div className="text-center p-2 bg-muted rounded"><div className="text-xs text-muted-foreground">1日涨跌</div><RetBadge v={s.ret1d} /></div>
                      <div className="text-center p-2 bg-muted rounded"><div className="text-xs text-muted-foreground">5日涨跌</div><RetBadge v={s.ret5d} /></div>
                      <div className="text-center p-2 bg-muted rounded"><div className="text-xs text-muted-foreground">20日涨跌</div><RetBadge v={s.ret20d} /></div>

                    </div>
                  </div>

                  {/* ═══ 趋势转折预警系统 ═══ */}
                  {(() => {
                    // Real trend days from price history (往前倒推统计)
                    const histPrices = priceHistory[s.ticker] || [s.close];
                    const td = countTrendDays(histPrices);
                    const isBull = td?.trend === "多头";
                    const isBear = td?.trend === "空头";
                    const trendName = isBull ? "多头排列" : isBear ? "空头排列" : "数据不足";
                    const trendColor = isBull ? "bg-red-500" : isBear ? "bg-emerald-500" : "bg-gray-400";
                    const trendTextColor = isBull ? "text-red-700" : isBear ? "text-emerald-700" : "text-gray-700";
                    const trendBg = isBull ? "bg-red-50 border-red-300" : isBear ? "bg-emerald-50 border-emerald-300" : "bg-gray-50 border-gray-300";
                    const trendDays = td?.days ?? 0;
                    
                    const alerts: { emoji: string; text: string; level: string }[] = [];
                    if (s.ma5 < s.ma10 && s.bias5 > -2 && s.bias5 < 2) alerts.push({ emoji: "🔴", text: "MA5下穿MA10，中期趋势转空", level: "high" });
                    else if (s.ma5 > s.ma10 && s.bias5 > -2 && s.bias5 < 2) alerts.push({ emoji: "🟢", text: "MA5上穿MA10，中期趋势转多", level: "medium" });
                    if (s.macd < -getSectorTechnicalThresholds(s.sector).macd.weakThreshold) alerts.push({ emoji: "🔴", text: `MACD绿柱扩大(${s.macd.toFixed(2)})，动能向下`, level: "high" });
                    else if (s.macd > getSectorTechnicalThresholds(s.sector).macd.weakThreshold) alerts.push({ emoji: "🟢", text: `MACD红柱(${s.macd.toFixed(2)})，动能向上`, level: "medium" });
                    if (s.close < s.ma5 * 0.99) alerts.push({ emoji: "🟠", text: `跌破MA5(${s.ma5.toFixed(1)})，短期走弱`, level: "high" });
                    else if (s.close > s.ma5 * 1.01) alerts.push({ emoji: "🟢", text: `站上MA5(${s.ma5.toFixed(1)})，短期走强`, level: "low" });
                    if (s.rsi > getSectorTechnicalThresholds(s.sector).rsi.overboughtWarning) alerts.push({ emoji: "🟠", text: `RSI ${s.rsi.toFixed(0)} 超买，注意回落`, level: "medium" });
                    else if (s.rsi < getSectorTechnicalThresholds(s.sector).rsi.oversold) alerts.push({ emoji: "🔵", text: `RSI ${s.rsi.toFixed(0)} 超卖，可能反弹`, level: "low" });
                    if (s.bias5 > getSectorTechnicalThresholds(s.sector).bias5.extremeOverbought) alerts.push({ emoji: "🟠", text: `乖离率+${s.bias5.toFixed(1)}%过高，有回调风险`, level: "medium" });
                    else if (s.bias5 < getSectorTechnicalThresholds(s.sector).bias5.extremeOversold) alerts.push({ emoji: "🔵", text: `乖离率${s.bias5.toFixed(1)}%过低，超跌反弹`, level: "low" });
                    if (s.volRatio > getSectorTechnicalThresholds(s.sector).volRatio.high && s.ret1d < -3) alerts.push({ emoji: "🔴", text: `放量大跌${s.ret1d.toFixed(1)}%，资金出逃`, level: "high" });
                    
                    return (
                      <div className={`${trendBg} border rounded-lg px-4 py-3`}>
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`w-3 h-3 rounded-full ${trendColor} inline-block`} />
                            <span className={`font-bold text-sm ${trendTextColor}`}>{trendName}</span>
                            {trendDays > 0 && <Badge variant="outline" className="text-xs">第{trendDays}天</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground">MA5/MA10/MA20: {s.ma5.toFixed(1)}/{s.ma10.toFixed(1)}/{s.ma20.toFixed(1)}</div>
                        </div>
                        {s.ret1d > 0 && isBear && <div className="mt-2 text-xs font-bold text-red-600">⚠️ 今日反弹但仍是空头趋势，谨慎对待</div>}
                        {s.ret1d < 0 && isBull && <div className="mt-2 text-xs font-bold text-red-600">⚠️ 今日回调但仍是多头趋势，观察是否跌破MA5</div>}
                        {alerts.length > 0 ? (
                          <div className="mt-2 space-y-1">
                            {alerts.map((a, i) => (
                              <div key={i} className={`text-xs flex items-center gap-1.5 ${a.level === "high" ? "font-bold" : ""}`}>
                                <span>{a.emoji}</span>
                                <span className={a.level === "high" ? "text-red-600" : a.level === "medium" ? "text-orange-600" : "text-blue-600"}>{a.text}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-2 text-xs text-muted-foreground">✅ 暂无明确转折信号</div>
                        )}
                        {/* Trend History - 20 days */}
                        {(() => {
                          const hp = priceHistory[s.ticker] || [s.close];
                          if (hp.length < 5) return null;
                          const days: { idx: number; price: number; ma5: number; ma10: number; ma20: number; trend: string }[] = [];
                          for (let i = 4; i < hp.length; i++) {
                            const ma5 = hp.slice(i-4, i+1).reduce((a,b)=>a+b,0)/5;
                            const ma10 = hp.slice(Math.max(0,i-9), i+1).reduce((a,b)=>a+b,0)/Math.min(10,i+1);
                            const ma20 = hp.slice(Math.max(0,i-19), i+1).reduce((a,b)=>a+b,0)/Math.min(20,i+1);
                            let t = "震荡";
                            if (ma5>ma10 && ma10>ma20) t="多头";
                            else if (ma5<ma10 && ma10<ma20) t="空头";
                            days.push({ idx: i+1, price: hp[i], ma5, ma10, ma20, trend: t });
                          }
                          const showDays = days.slice(-20);
                          return (
                            <div className="mt-3 pt-2 border-t border-dashed">
                              <div className="text-xs font-bold text-muted-foreground mb-1">📅 近{showDays.length}天趋势历史（往前倒推）</div>
                              <div className="grid grid-cols-5 gap-1">
                                {showDays.map((d, i) => {
                                  const isLast = i === showDays.length - 1;
                                  const color = d.trend==="多头"?"bg-red-100 text-red-700 border-red-300":d.trend==="空头"?"bg-emerald-100 text-emerald-700 border-emerald-300":"bg-amber-100 text-amber-700 border-amber-300";
                                  return (
                                    <div key={i} className={`text-center text-[10px] p-1 rounded border ${color} ${isLast?"ring-2 ring-offset-1 ring-blue-400": ""}`}>
                                      <div className="font-bold">{d.trend}</div>
                                      <div className="text-muted-foreground">{d.price.toFixed(1)}</div>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="text-[10px] text-muted-foreground mt-1">← 越早 &nbsp;&nbsp; 最近 →（蓝色框=今天）</div>
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()}


                  {/* Entry Zone -->
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <div className="font-bold text-blue-700 text-sm mb-1 flex items-center gap-1"><TrendingDown className="w-4 h-4"/> 建议操作区间</div>
                    <p className="text-sm text-blue-600">{s.entryZone}</p>
                    {appetite > 0 && <p className="text-xs text-emerald-600 mt-1">AI风偏+{appetite}：当前价格吸引力较高，可在区间内分批建仓</p>}
                  </div>

                  {/* 消息面（研报 / 股吧 / 论坛）按来源分组展示 */}
                  {(() => {
                    const posts = newsSentiment?.forumPosts || [];
                    if (posts.length === 0) return null;
                    const sourceOrder = ["东财研报", "机构调研", "龙虎榜", "东财股吧", "新浪股吧", "雪球", "同花顺", "韭研公社", "财联社"];
                    const grouped = new Map<string, typeof posts>();
                    for (const s of sourceOrder) grouped.set(s, []);
                    for (const p of posts) {
                      if (!grouped.has(p.source)) grouped.set(p.source, []);
                      grouped.get(p.source)!.push(p);
                    }
                    const bullish = posts.filter((p) => p.sentiment === "bullish").length;
                    const bearish = posts.filter((p) => p.sentiment === "bearish").length;
                    const neutral = posts.length - bullish - bearish;
                    const totalBull = posts.reduce((sum, p) => sum + p.bull, 0);
                    const totalBear = posts.reduce((sum, p) => sum + p.bear, 0);
                    let overall: "bullish" | "bearish" | "neutral" = "neutral";
                    if (bullish > bearish) overall = "bullish";
                    else if (bearish > bullish) overall = "bearish";
                    const overallLabel = overall === "bullish" ? "利好占优" : overall === "bearish" ? "利空占优" : "中性";
                    const overallColor = overall === "bullish" ? "bg-red-100 text-red-700 border-red-300" : overall === "bearish" ? "bg-emerald-100 text-emerald-700 border-emerald-300" : "bg-gray-100 text-gray-700 border-gray-300";
                    const sentimentBadge = (sentiment: string) => {
                      const color = sentiment === "bullish" ? "bg-red-100 text-red-700 border-red-300" : sentiment === "bearish" ? "bg-emerald-100 text-emerald-700 border-emerald-300" : "bg-gray-100 text-gray-700 border-gray-300";
                      const label = sentiment === "bullish" ? "利好" : sentiment === "bearish" ? "利空" : "中性";
                      return <Badge className={`text-[10px] shrink-0 ${color}`}>{label}</Badge>;
                    };
                    return (
                      <div className="p-4 bg-white border border-slate-100 rounded-2xl shadow-sm">
                        <div className="flex items-center justify-between mb-3">
                          <div className="font-semibold text-slate-800 text-sm flex items-center gap-1.5"><MessageCircle className="w-4 h-4 text-blue-500"/> 消息面</div>
                          <Badge variant="outline" className={`text-xs ${overallColor}`}>{overallLabel}</Badge>
                        </div>
                        <div className="text-xs text-slate-500 mb-3">
                          共 {posts.length} 条：{bullish} 利好 / {bearish} 利空 / {neutral} 中性
                          <span className="ml-2 text-slate-400">（情绪词 +{totalBull}/-{totalBear}）</span>
                        </div>
                        <div className="max-h-80 overflow-y-auto pr-1 space-y-2">
                          {[...grouped.entries()].map(([source, list]) => (
                            <div key={source} className="bg-slate-50/60 rounded-xl border border-slate-100 p-2.5">
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-semibold text-slate-700">{source}</span>
                                {list.length > 0 && (
                                  <span className="text-[10px] text-slate-400">
                                    {list.filter((p) => p.sentiment === "bullish").length}利/{list.filter((p) => p.sentiment === "bearish").length}空/{list.filter((p) => p.sentiment === "neutral").length}中
                                  </span>
                                )}
                              </div>
                              {list.length === 0 ? (
                                <div className="text-[10px] text-slate-400">暂无相关话题</div>
                              ) : (
                                <div className="space-y-1.5">
                                  {list.slice(0, 3).map((p, i) => {
                                    const borderColor = p.sentiment === "bullish" ? "border-l-red-400" : p.sentiment === "bearish" ? "border-l-emerald-400" : "border-l-slate-300";
                                    return (
                                      <div key={i} className={`flex items-start gap-2 text-xs p-2 bg-white rounded-lg border border-slate-100 border-l-4 ${borderColor} shadow-sm`}>
                                        {p.url ? (
                                          <a href={p.url} target="_blank" rel="noreferrer" className="flex-1 hover:text-blue-600 hover:underline line-clamp-2 text-slate-700">
                                            {p.title}
                                          </a>
                                        ) : (
                                          <span className="flex-1 line-clamp-2 text-slate-700">{p.title}</span>
                                        )}
                                        {p.hot && <span className="text-[10px] text-slate-400 shrink-0 hidden sm:inline">{p.hot}</span>}
                                        {p.isInWatchlist && (
                                          <Badge className="text-[10px] shrink-0 bg-amber-50 text-amber-600 border-amber-200 font-normal">
                                            <Star className="w-3 h-3 mr-0.5 fill-amber-400" />自选
                                          </Badge>
                                        )}
                                        {sentimentBadge(p.sentiment)}
                                      </div>
                                    );
                                  })}
                                  {list.length > 3 && (
                                    <div className="text-[10px] text-slate-400 pl-1">还有 {list.length - 3} 条...</div>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Prediction Signals */}
                  <div className="flex flex-wrap gap-1">
                    {s.signals.map((sig, i) => <Badge key={i} variant="outline" className="text-xs">{sig}</Badge>)}
                  </div>
                </TabsContent>

            </Tabs>
          </CardContent>
        </Card>

              </>
              );
            })() : (
              <Card className="border border-dashed">
                <CardContent className="p-8 text-center text-muted-foreground">
                  <BarChart3 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/60" />
                  <p className="text-sm font-medium">点击上方任意股票卡片，查看详细分析</p>
                  <p className="text-xs mt-1">选中后此处将展示该股票的风险信号、技术指标、量价共振等深度内容</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {/* Tab: Trend Research */}
          <TabsContent value="trend" className="space-y-6 mt-6">
            {selectedTicker ? (() => {
              return (
                <TrendResearchPanel
                  ticker={selectedTicker}
                  decision={selectedStockDecision}
                  decisionLoading={stockDecisionsLoading}
                  decisionError={stockDecisionsError}
                  currentPositionPct={safeUserPcts[displayStocks.findIndex(x => x.ticker === selectedTicker)] ?? 0}
                  onInterpret={() => setInterpretationRequested(true)}
                  isLoadingInterpretation={stockInterpretationLoading}
                  interpretation={stockInterpretation ? { summary: stockInterpretation.summary, dataEvidence: stockInterpretation.dataEvidence, unavailable: stockInterpretation.unavailable } : null}
                />
              );
            })() : (
              <div className="text-center text-muted-foreground py-12">请先选择一只股票</div>
            )}
          </TabsContent>

          {/* Tab: Charts */}
          <TabsContent value="charts" className="space-y-6 mt-6">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-sm">
                    <TrendingUp className="w-4 h-4 inline"/> 走势图表（支撑/压力发射线 + 量比共振分析）
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    {rtLastUpdate && <Badge variant="outline" className="text-xs">更新于 {rtLastUpdate}</Badge>}
                    <button
                      onClick={fetchRealtime}
                      disabled={rtLoading}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 text-white rounded-lg text-xs font-bold transition flex items-center gap-1"
                    >
                      <Activity className="w-3 h-3" /> {rtLoading ? "刷新中..." : "刷新行情"}
                    </button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {displayStocks.map(s => {
                    const rt = realtimeData[s.ticker];
                    const h = dailyHistory?.[s.ticker];
                    const fallbackMults = getLevelMultipliers(s.ticker, s.sector);
                    const fallbackSupport = s.support ?? s.ma10 * (1 - fallbackMults.supportDist);
                    return (
                      <PriceChart
                        key={s.ticker}
                        ticker={s.ticker}
                        name={s.name}
                        ma10={s.ma10}
                        ma5={s.ma5}
                        close={s.close}
                        support={fallbackSupport}
                        resistance={s.resistance ?? s.ma5 * (1 + fallbackMults.resistanceDist)}
                        stopLoss={s.stopLoss ?? fallbackSupport * (1 - fallbackMults.stopLossDist)}
                        addLow={s.addZoneLow ?? fallbackSupport * (1 - fallbackMults.addZoneDist)}
                        addHigh={s.addZoneHigh ?? fallbackSupport * (1 + fallbackMults.addZoneDist)}
                        hasAddZone={(s.riskScore < 45 && !!s.addZoneLow) || s.riskScore < 45}
                        realtimePrice={rt?.price}
                        realtimeChangePct={rt?.changePct}
                        history={h ? { dates: h.dates, closes: h.closes } : undefined}
                      />
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>


        </Tabs>
      </main>
    </div>
  );
}
