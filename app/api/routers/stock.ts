import { z } from "zod";
import iconv from "iconv-lite";
import { createRouter, publicQuery } from "../middleware";
import { normalizeTicker } from "../lib/ticker";
import { detectMarketStress } from "../lib/analyzers/market-stress";
import { fetchForumPosts, parsePostTime } from "../lib/social-scraper";
import { getSentimentConfig } from "../lib/config/sentiment-config";
import { getMarketComposite } from "../lib/market-composite";
import { analyzeSentiment } from "../lib/analyzers/sentiment";
import { analyzeFundamental } from "../lib/analyzers/fundamental";
import { getMarketConfig } from "../lib/config/market-config";
import { getDataSourceConfig } from "../lib/config/data-source-config";
import { callTushare } from "../lib/tushare";
import { getRecentTradeDates, getLastTradeDate, getTradeCalendar } from "../lib/trade-calendar";
import { getLimitUpDownCounts } from "../lib/market-data-cache";
import { fetchDailyBarsStrict, fetchMarketContextStrict, fetchFundamentalData } from "../lib/trend-research/fetcher";
import { computeTechTrendScore, computeCompositeScore, trendFromScore, suggestionFromScore } from "../lib/trend-research/compute";

// ============================================================
// 类型定义
// ============================================================

export interface FuturesData {
  date: string;
  ifLong: number; ifShort: number;
  icLong: number; icShort: number;
  imLong: number; imShort: number;
  ihLong: number; ihShort: number;
}

interface TushareRealtime {
  price: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  volume: number;
  source: string;
}

// ============================================================
// 工具函数
// ============================================================

// 简单服务端缓存：按交易日 + ticker 缓存市场情绪，避免同一时间段重复调用 Tushare
const marketSentimentCache = new Map<string, { data: any; expiresAt: number }>();
const marketConfig = getMarketConfig();
const dataSourceConfig = getDataSourceConfig();
const MARKET_SENTIMENT_TTL = marketConfig.marketSentimentTTL;

function getMarketSentimentCacheKey(tradeDate: string, ticker?: string) {
  return `${tradeDate}:${ticker || ""}`;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

// 判断当前是否处于 A 股交易时段（仅用于决定是否请求实时行情）
// 注意：容器内 Node 默认 UTC，需先转换到北京时间（UTC+8）再判断。
function isMarketOpenNow(tradeDates: string[]): boolean {
  const now = new Date();
  const cst = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const day = cst.getUTCDay();
  if (day === 0 || day === 6) return false;
  const dateStr = cst.toISOString().slice(0, 10).replace(/-/g, "");
  if (!tradeDates.includes(dateStr)) return false;
  const time = cst.getUTCHours() * 60 + cst.getUTCMinutes();
  // 9:30-11:30, 13:00-15:00
  return (time >= 570 && time <= 690) || (time >= 780 && time <= 900);
}

// 从最近 10 个交易日中，找到已经有 Tushare 指数日线数据（000001.SH）的最新日期
// 用 index_daily 代替 limit_list_d 做存在性检查，避免消耗 limit_list_d 的日配额
const latestDateWithDataCache = new Map<string, { date: string; expiresAt: number }>();
const LATEST_DATE_TTL_MS = 30 * 60 * 1000;

async function getLatestTradeDateWithData(): Promise<string> {
  const cacheKey = "latest";
  const cached = latestDateWithDataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.date;
  }

  const dates = await getRecentTradeDates(10);
  for (const date of dates) {
    try {
      const idxRes = await callTushare("index_daily", { ts_code: "000001.SH", trade_date: date }, "trade_date,close");
      if ((idxRes.data?.items || []).length > 0) {
        latestDateWithDataCache.set(cacheKey, { date, expiresAt: Date.now() + LATEST_DATE_TTL_MS });
        return date;
      }
    } catch (e: any) {
      console.warn(`[latestDate] ${date} 检查失败:`, e.message);
    }
  }
  // 兜底：返回最近一个交易日
  return await getLastTradeDate();
}

interface SectorInfo {
  code: string;
  name: string;
  pctChg: number;
  rank: number;
  upNums: number;
}

interface SectorRankingResult {
  sectors: SectorInfo[];
  topGainers: SectorInfo[];
  topLosers: SectorInfo[];
  stockIndustry?: string;
  stockSectorContext?: { name: string; pctChg: number; rankByPct: number; position: string };
}

interface LimitUpStats {
  total: number;
  first: number;
  second: number;
  third: number;
  fourth: number;
  fifth: number;
  ultra: number;
}

// 服务端内部缓存：按交易日避免重复调用
const sectorRankingCache = new Map<string, Promise<SectorRankingResult>>();
const industryRankingCache = new Map<string, Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }>>();
const limitUpStatsCache = new Map<string, Promise<LimitUpStats>>();

let thsSectorNamesCache: Map<string, string> | null = null;
let stockBasicMapCache: Map<string, { name: string; industry: string }> | null = null;
const thsMemberCache = new Map<string, Promise<string[]>>();

// 🆕 获取全部同花顺概念板块名称（长期缓存）
export async function getThsSectorNames(): Promise<Map<string, string>> {
  if (thsSectorNamesCache) return thsSectorNamesCache;
  const map = new Map<string, string>();
  try {
    const res = await callTushare("ths_index", {}, "ts_code,name");
    for (const item of res.data?.items || []) {
      map.set(String(item[0]), String(item[1] || ""));
    }
  } catch (e: any) {
    console.warn("[ths_index] 失败:", e.message);
  }
  thsSectorNamesCache = map;
  return map;
}

// 兜底行业映射：当 Tushare stock_basic 不可用或返回行业为空时使用，
// 避免所有股票都变成“自定义”，让板块阈值/情绪分析正常生效。
// 映射表集中维护在 data-source-config.ts。
const SECTOR_FALLBACK = dataSourceConfig.sectorFallback;

// 🆕 获取全部股票基础信息（长期缓存）
async function getStockBasicMap(): Promise<Map<string, { name: string; industry: string }>> {
  if (stockBasicMapCache) return stockBasicMapCache;
  const map = new Map<string, { name: string; industry: string }>();
  try {
    const res = await callTushare("stock_basic", { list_status: "L" }, "ts_code,name,industry");
    for (const item of res.data?.items || []) {
      map.set(String(item[0]), { name: String(item[1] || ""), industry: String(item[2] || "") });
    }
  } catch (e: any) {
    console.warn("[stock_basic] 全量失败:", e.message);
  }
  // 兜底：补充常见股票的行业，避免行业数组为空
  for (const [tsCode, info] of Object.entries(SECTOR_FALLBACK)) {
    if (!map.has(tsCode) || !map.get(tsCode)?.industry) {
      map.set(tsCode, info);
    }
  }
  stockBasicMapCache = map;
  return map;
}

// 🆕 获取某只股票所属的同花顺概念板块代码
async function getThsSectorsForStock(tsCode: string): Promise<string[]> {
  if (!thsMemberCache.has(tsCode)) {
    thsMemberCache.set(tsCode, getThsSectorsForStockImpl(tsCode));
  }
  return thsMemberCache.get(tsCode)!;
}

async function getThsSectorsForStockImpl(tsCode: string): Promise<string[]> {
  try {
    const res = await callTushare("ths_member", { con_code: tsCode }, "ts_code,con_code");
    return (res.data?.items || []).map((item: any[]) => String(item[0]));
  } catch (e: any) {
    console.warn(`[ths_member] ${tsCode} 失败:`, e.message);
    return [];
  }
}

// 🆕 获取某个同花顺概念板块的成分股代码
const thsSectorMembersCache = new Map<string, Promise<string[]>>();
async function getThsMembersForSector(sectorCode: string): Promise<string[]> {
  if (!thsSectorMembersCache.has(sectorCode)) {
    thsSectorMembersCache.set(sectorCode, getThsMembersForSectorImpl(sectorCode));
  }
  return thsSectorMembersCache.get(sectorCode)!;
}

async function getThsMembersForSectorImpl(sectorCode: string): Promise<string[]> {
  try {
    const res = await callTushare("ths_member", { con_code: sectorCode }, "ts_code,con_code");
    return (res.data?.items || []).map((item: any[]) => String(item[0]));
  } catch (e: any) {
    console.warn(`[ths_member sector] ${sectorCode} 失败:`, e.message);
    return [];
  }
}

// 🆕 AI 概念股集合：从名称匹配 AI 关键词的同花顺概念板块里取所有成分股的并集
let aiStockClusterCache: { codes: Set<string>; expiresAt: number } | null = null;
const AI_STOCK_CLUSTER_TTL_MS = 30 * 60 * 1000; // 30 分钟缓存

async function getAiStockCluster(): Promise<Set<string>> {
  if (aiStockClusterCache && aiStockClusterCache.expiresAt > Date.now()) {
    return aiStockClusterCache.codes;
  }
  const cfg = getDataSourceConfig();
  const sectorNames = await getThsSectorNames();
  const aiSectorCodes: string[] = [];
  const aiRegex = new RegExp(cfg.aiConceptKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  for (const [code, name] of sectorNames.entries()) {
    if (cfg.regex.excludeConcept.test(name)) continue;
    if (aiRegex.test(name)) {
      aiSectorCodes.push(code);
    }
  }
  const allCodes = new Set<string>();
  await Promise.all(
    aiSectorCodes.slice(0, 30).map(async (code) => {
      const members = await getThsMembersForSector(code);
      for (const c of members) allCodes.add(c);
    })
  );
  aiStockClusterCache = { codes: allCodes, expiresAt: Date.now() + AI_STOCK_CLUSTER_TTL_MS };
  console.log(`[aiStockCluster] 构建完成，AI 概念板块 ${aiSectorCodes.length} 个，去重后股票 ${allCodes.size} 只`);
  return allCodes;
}

// 🆕 获取股票所属行业
async function getStockIndustry(tsCode: string): Promise<string | undefined> {
  const map = await getStockBasicMap();
  return map.get(tsCode)?.industry;
}

// 焦点概念关键词：支持通过环境变量 FOCUS_SECTOR_KEYWORDS 配置，逗号分隔，默认覆盖 AI / CPO / 光模块 / 算力等
function getFocusSectorKeywords(override?: string[]): RegExp {
  const raw = override?.length
    ? override.join(",")
    : (process.env.FOCUS_SECTOR_KEYWORDS || marketConfig.defaultFocusSectorKeywords);
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return /$^/;
  return new RegExp(parts.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
}

// 🆕 A 股焦点概念排名（AI / CPO / 光模块 等）
export async function getFocusSectors(tradeDate: string, keywords?: string[]): Promise<SectorInfo[]> {
  const sectorNames = await getThsSectorNames();
  let dailyItems: any[][] = [];
  try {
    const res = await callTushare("ths_daily", { trade_date: tradeDate }, "ts_code,pct_change");
    dailyItems = res.data?.items || [];
  } catch (e: any) {
    console.warn(`[focus sectors] ths_daily ${tradeDate} 失败:`, e.message);
    return [];
  }

  const sectors: SectorInfo[] = dailyItems
    .map((item: any[]) => {
      const code = String(item[0]);
      return {
        code,
        name: sectorNames.get(code) || code,
        pctChg: Number(item[1]) || 0,
        rank: 0,
        upNums: 0,
      };
    })
    .filter((s) => getFocusSectorKeywords(keywords).test(s.name));

  sectors.sort((a, b) => b.pctChg - a.pctChg);
  sectors.forEach((s, i) => (s.rank = i + 1));
  return sectors.slice(0, 10);
}

// 🆕 概念板块排名（按涨幅排序）—— 改用同花顺概念指数，无需 limit_cpt_list 高权限
export async function getSectorRanking(tradeDate: string, ticker?: string): Promise<SectorRankingResult> {
  const cacheKey = `${tradeDate}:${ticker || ""}`;
  if (!sectorRankingCache.has(cacheKey)) {
    sectorRankingCache.set(cacheKey, getSectorRankingImpl(tradeDate, ticker));
  }
  return sectorRankingCache.get(cacheKey)!;
}

async function getSectorRankingImpl(tradeDate: string, ticker?: string): Promise<SectorRankingResult> {
  const sectorNames = await getThsSectorNames();

  // 1. 获取同花顺概念板块当日涨幅
  let dailyItems: any[][] = [];
  try {
    const res = await callTushare("ths_daily", { trade_date: tradeDate }, "ts_code,pct_change");
    dailyItems = res.data?.items || [];
  } catch (e: any) {
    console.warn(`[ths_daily] ${tradeDate} 失败:`, e.message);
  }

  const sectors: SectorInfo[] = dailyItems.map((item: any[]) => {
    const code = String(item[0]);
    return {
      code,
      name: sectorNames.get(code) || code,
      pctChg: Number(item[1]) || 0,
      rank: 0,
      upNums: 0,
    };
  });

  const byPct = [...sectors].sort((a, b) => b.pctChg - a.pctChg);
  byPct.forEach((s, i) => (s.rank = i + 1));

  const result: SectorRankingResult = {
    sectors,
    topGainers: byPct.slice(0, 5),
    topLosers: byPct.slice(-3).reverse(),
  };

  // 2. 个股板块位置
  if (ticker) {
    const tsCode = normalizeTicker(ticker);
    result.stockIndustry = await getStockIndustry(tsCode);

    const stockSectorCodes = new Set(await getThsSectorsForStock(tsCode));
    const matched = byPct.filter((s) => stockSectorCodes.has(s.code));
    if (matched.length > 0) {
      const best = matched.sort((a, b) => a.rank - b.rank)[0];
      const total = byPct.length || 1;
      const position = best.rank <= Math.ceil(total * 0.2) ? "靠前" : best.rank >= Math.ceil(total * 0.8) ? "靠后" : "中游";
      result.stockSectorContext = { name: best.name, pctChg: best.pctChg, rankByPct: best.rank, position };
    }
  }

  return result;
}

// 🆕 真实行业板块排名（基于 stock_basic 行业 + 个股日涨幅）
export async function getIndustryRanking(tradeDate: string): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  if (!industryRankingCache.has(tradeDate)) {
    industryRankingCache.set(tradeDate, getIndustryRankingImpl(tradeDate));
  }
  return industryRankingCache.get(tradeDate)!;
}

async function getIndustryRankingImpl(tradeDate: string): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  const empty = { topGainers: [] as SectorInfo[], topLosers: [] as SectorInfo[] };
  try {
    const [dailyRes, basicMap] = await Promise.all([
      callTushare("daily", { trade_date: tradeDate }, "ts_code,pct_chg"),
      getStockBasicMap(),
    ]);
    const items: any[][] = dailyRes.data?.items || [];
    if (items.length === 0) return empty;

    const industryMap = new Map<string, number[]>();
    for (const item of items) {
      const tsCode = String(item[0]);
      const pctChg = Number(item[1]) || 0;
      const industry = basicMap.get(tsCode)?.industry;
      if (!industry) continue;
      if (!industryMap.has(industry)) industryMap.set(industry, []);
      industryMap.get(industry)!.push(pctChg);
    }

    const sectors: SectorInfo[] = [];
    industryMap.forEach((returns, industry) => {
      if (returns.length < 3) return; // 过滤样本过少的行业
      const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
      sectors.push({
        code: industry,
        name: industry,
        pctChg: avg,
        rank: 0,
        upNums: returns.filter((r) => r > 0).length,
      });
    });

    const byPct = [...sectors].sort((a, b) => b.pctChg - a.pctChg);
    byPct.forEach((s, i) => (s.rank = i + 1));

    return {
      topGainers: byPct.slice(0, 10),
      topLosers: byPct.slice(-10).reverse(),
    };
  } catch (e: any) {
    console.warn(`[industryRanking] ${tradeDate} 失败:`, e.message);
    return empty;
  }
}

// ============================================================
// 实时板块排名（Eastmoney）
// ============================================================

const realtimeSectorRankingCache = new Map<string, { data: { topGainers: SectorInfo[]; topLosers: SectorInfo[] }; expiresAt: number }>();
const REALTIME_SECTOR_TTL_MS = 30 * 1000;

interface EastmoneySectorResponse {
  rc?: number;
  data?: {
    total?: number;
    diff?: Array<{
      f12?: string;
      f14?: string;
      f2?: number;
      f3?: number;
      f4?: number;
      f20?: number;
      f104?: number;
      f105?: number;
    }>;
  };
}

async function fetchRealtimeSectorRanking(fs: string): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  const empty = { topGainers: [] as SectorInfo[], topLosers: [] as SectorInfo[] };
  const em = dataSourceConfig.eastmoney;
  const url = em.sectorRankingUrl(fs, "f3", "f12,f14,f2,f3,f4,f20,f104,f105", 500);

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), em.timeoutMs);
    const res = await fetch(url, {
      headers: { "User-Agent": em.userAgent, Referer: em.referer },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as EastmoneySectorResponse;
    const diff = json?.data?.diff || [];

    if (diff.length === 0) return empty;

    const sectors: SectorInfo[] = diff.map((item) => ({
      code: String(item.f12 || ""),
      name: String(item.f14 || ""),
      pctChg: Number(item.f3) || 0,
      rank: 0,
      upNums: Number(item.f104) || 0,
    }));

    const byPct = [...sectors].sort((a, b) => b.pctChg - a.pctChg);
    byPct.forEach((s, i) => (s.rank = i + 1));

    // 持仓关联板块需要覆盖更多概念，仅取 TOP10 涨跌往往匹配不到用户持仓
    const limit = fs.includes("t:3") ? 200 : 10;
    return {
      topGainers: byPct.slice(0, limit),
      topLosers: byPct.slice(-limit).reverse(),
    };
  } catch (e: any) {
    console.warn(`[eastmoney realtime sector] ${fs} 失败:`, e.message);
    return empty;
  }
}

async function getRealtimeSectorRanking(type: string, fs: string): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  const cached = realtimeSectorRankingCache.get(type);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const data = await fetchRealtimeSectorRanking(fs);
  realtimeSectorRankingCache.set(type, { data, expiresAt: Date.now() + REALTIME_SECTOR_TTL_MS });
  return data;
}

async function getRealtimeIndustryRankingFromSina(): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  const cacheKey = "sina-industry";
  const cached = realtimeSectorRankingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const empty = { topGainers: [] as SectorInfo[], topLosers: [] as SectorInfo[] };
  const sina = dataSourceConfig.sina;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), sina.timeoutMs);
    const res = await fetch(sina.industryRankingUrl, {
      headers: { "User-Agent": sina.userAgent, Referer: sina.referer },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    const text = iconv.decode(Buffer.from(buffer), "gbk");

    const match = text.match(/var S_Finance_bankuai_sinaindustry = ({[\s\S]*?})\s*$/);
    if (!match) throw new Error("无法解析新浪行业数据");

    const data = JSON.parse(match[1]);
    const sectors: SectorInfo[] = [];
    for (const value of Object.values(data)) {
      const parts = String(value).split(",");
      if (parts.length < 6) continue;
      sectors.push({
        code: parts[0],
        name: parts[1],
        pctChg: Number(parts[5]) || 0,
        rank: 0,
        upNums: Number(parts[2]) || 0,
      });
    }

    if (sectors.length === 0) return empty;

    const byPct = [...sectors].sort((a, b) => b.pctChg - a.pctChg);
    byPct.forEach((s, i) => (s.rank = i + 1));

    const result = {
      topGainers: byPct.slice(0, 10),
      topLosers: byPct.slice(-10).reverse(),
    };
    realtimeSectorRankingCache.set(cacheKey, { data: result, expiresAt: Date.now() + REALTIME_SECTOR_TTL_MS });
    return result;
  } catch (e: any) {
    console.warn("[sina realtime industry] 失败:", e.message);
    return empty;
  }
}

export async function getRealtimeIndustryRanking(): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  // 新浪行业数据当前更稳定，优先使用；失败时回退东方财富
  const sina = await getRealtimeIndustryRankingFromSina();
  if (sina.topGainers.length > 0 || sina.topLosers.length > 0) return sina;
  return getRealtimeSectorRanking("industry", "m:90+t:2");
}

export async function getRealtimeConceptRanking(): Promise<{ topGainers: SectorInfo[]; topLosers: SectorInfo[] }> {
  return getRealtimeSectorRanking("concept", "m:90+t:3");
}

// 行业 -> 关联概念关键词映射（用于展示持仓相关主题板块）
// 关键词同时覆盖同花顺概念和东方财富概念命名习惯
const INDUSTRY_TO_SECTOR_KEYWORDS: Record<string, string[]> = {
  "能源金属": ["锂", "钴", "镍", "稀土", "盐湖提锂", "动力电池回收", "锂电池", "固态电池", "动力电池", "钠离子电池", "能源金属", "小金属"],
  "有色金属": ["锂", "钴", "镍", "稀土", "有色", "钨", "钼", "小金属", "能源金属"],
  "电池": ["锂电池", "固态电池", "动力电池", "钠离子电池", "储能", "能源金属"],
  "通信设备": ["CPO", "光芯片", "光模块", "光通信", "光互连", "算力", "算力概念", "6G", "卫星通信", "卫星导航", "射频", "通信设备", "消费电子"],
  "消费电子": ["消费电子", "无线充电", "智能音箱", "AI手机", "智能穿戴", "通信设备", "元器件"],
  "电子": ["消费电子", "射频", "6G", "卫星通信", "卫星导航", "PCB", "半导体", "芯片", "CPO", "光芯片", "光通信", "通信设备", "元器件"],
  "半导体": ["光芯片", "CPO", "半导体", "算力芯片", "Chiplet", "存储芯片", "芯片", "集成电路"],
  "计算机": ["算力", "算力概念", "AI算力", "数据中心", "云计算", "边缘计算"],
  "国防军工": ["卫星通信", "卫星导航", "6G", "军工信息化", "商业航天", "军工"],
  "汽车": ["智能汽车", "无人驾驶", "车联网", "新能源汽车", "一体化压铸", "汽车整车", "汽车零部件"],
  "电力": ["电力", "虚拟电厂", "绿电", "储能"],
  "医药": ["创新药", "CXO", "医疗器械", "中药", "减肥药", "生物制品", "化学制药"],
  "化工": ["氟化工", "磷化工", "锂电池", "固态电池"],
  "机械设备": ["机器人", "工业母机", "智能制造", "风电设备", "光伏设备"],
  "传媒": ["短剧游戏", "文化传媒", "AI应用", "多模态AI"],
};

function getSectorKeywordsForStock(basic?: { name: string; industry: string }): string[] {
  if (!basic) return [];
  const keywords = new Set<string>();
  const industry = basic.industry;
  if (INDUSTRY_TO_SECTOR_KEYWORDS[industry]) {
    INDUSTRY_TO_SECTOR_KEYWORDS[industry].forEach((k) => keywords.add(k));
  }
  // 根据股票名称补充关键词
  const name = basic.name;
  if (name.includes("锂") || name.includes("赣锋") || name.includes("天齐") || name.includes("融捷")) {
    ["锂", "锂电池", "盐湖提锂", "固态电池", "动力电池", "能源金属", "小金属"].forEach((k) => keywords.add(k));
  }
  if (name.includes("光") || name.includes("仕佳") || name.includes("源杰") || name.includes("新易盛") || name.includes("中际")) {
    ["光芯片", "CPO", "光模块", "光通信", "光互连", "算力", "算力概念"].forEach((k) => keywords.add(k));
  }
  if (name.includes("通信") || name.includes("信维") || name.includes("射频")) {
    ["射频", "6G", "卫星通信", "卫星导航", "消费电子", "通信设备"].forEach((k) => keywords.add(k));
  }
  return Array.from(keywords);
}

export interface RelatedSectorInfo {
  ticker: string;
  name: string;
  sectors: SectorInfo[];
}

function buildRelatedSectors(tickers: string[], allSectors: SectorInfo[], basicMap: Map<string, { name: string; industry: string }>): RelatedSectorInfo[] {
  return tickers.map((ticker) => {
    const tsCode = normalizeTicker(ticker);
    const basic = basicMap.get(tsCode);
    const keywords = getSectorKeywordsForStock(basic);
    const matched = keywords.length > 0
      ? allSectors
          .filter((s) => keywords.some((k) => s.name.includes(k)))
          .sort((a, b) => b.pctChg - a.pctChg)
          .slice(0, 8)
      : [];
    return {
      ticker,
      name: basic?.name || ticker,
      sectors: matched,
    };
  });
}

// 🆕 获取持仓股票关联的概念板块涨跌幅
export async function getRelatedSectors(tradeDate: string, tickers: string[]): Promise<RelatedSectorInfo[]> {
  if (!tickers || tickers.length === 0) return [];
  try {
    const [ranking, basicMap] = await Promise.all([
      getSectorRanking(tradeDate),
      getStockBasicMap(),
    ]);
    return buildRelatedSectors(tickers, ranking.sectors, basicMap);
  } catch (e: any) {
    console.warn(`[relatedSectors] ${tradeDate} 失败:`, e.message);
    return [];
  }
}

// 🆕 计算连板统计（基于最近 10 日 limit_list_d）
async function getLimitUpStats(tradeDate: string): Promise<LimitUpStats> {
  if (!limitUpStatsCache.has(tradeDate)) {
    limitUpStatsCache.set(tradeDate, getLimitUpStatsImpl(tradeDate));
  }
  return limitUpStatsCache.get(tradeDate)!;
}

async function getLimitUpStatsImpl(tradeDate: string): Promise<LimitUpStats> {
  const dates = await getRecentTradeDates(10);
  if (dates.length === 0) dates.push(tradeDate);
  const empty = { total: 0, first: 0, second: 0, third: 0, fourth: 0, fifth: 0, ultra: 0 };

  // 找到最近一个有 limit_list_d 数据的交易日（共享缓存，减少重复请求）
  let latestIndex = -1;
  let latestCodes: string[] = [];
  for (const [idx, date] of dates.entries()) {
    try {
      const { upItems } = await getLimitUpDownCounts(date);
      const codes = upItems
        .filter((item: any[]) => (Number(item[1]) || 0) > 0)
        .map((item: any[]) => String(item[0]));
      if (codes.length > 0) {
        latestIndex = idx;
        latestCodes = codes;
        break;
      }
    } catch (e: any) {
      console.warn(`[limitUpStats] ${date} 失败:`, e.message);
    }
  }

  if (latestCodes.length === 0) return empty;

  const counts = new Map<string, number>();
  for (const code of latestCodes) counts.set(code, 1);

  let prevCodes = new Set(latestCodes);
  for (const date of dates.slice(latestIndex + 1)) {
    if (prevCodes.size === 0) break;
    try {
      const { upItems } = await getLimitUpDownCounts(date);
      const dayCodes = new Set(
        upItems
          .filter((item: any[]) => (Number(item[1]) || 0) > 0)
          .map((item: any[]) => String(item[0]))
      );
      const nextCodes = new Set<string>();
      for (const code of prevCodes) {
        if (dayCodes.has(code)) {
          counts.set(code, (counts.get(code) || 1) + 1);
          nextCodes.add(code);
        }
      }
      prevCodes = nextCodes;
    } catch (e: any) {
      console.warn(`[limitUpStats] ${date} 失败:`, e.message);
      break;
    }
  }

  const stats = { ...empty };
  for (const count of counts.values()) {
    stats.total++;
    if (count === 1) stats.first++;
    else if (count === 2) stats.second++;
    else if (count === 3) stats.third++;
    else if (count === 4) stats.fourth++;
    else if (count === 5) stats.fifth++;
    else stats.ultra++;
  }
  return stats;
}

// 🆕 3 板及以上涨停股名单（含名称、连板数、所属概念）
async function getUltraLimitUpList(tradeDate: string): Promise<Array<{ code: string; name: string; boards: number; concepts: string[] }>> {
  const dates = await getRecentTradeDates(10);
  if (dates.length === 0) dates.push(tradeDate);
  const basicMap = await getStockBasicMap();
  const sectorNames = await getThsSectorNames();

  // 找到最近一个有 limit_list_d 数据的交易日（共享缓存）
  let latestIndex = -1;
  let latestCodes: string[] = [];
  for (const [idx, date] of dates.entries()) {
    try {
      const { upItems } = await getLimitUpDownCounts(date);
      const codes = upItems
        .filter((item: any[]) => (Number(item[1]) || 0) > 0)
        .map((item: any[]) => String(item[0]));
      if (codes.length > 0) {
        latestIndex = idx;
        latestCodes = codes;
        break;
      }
    } catch (e: any) {
      console.warn(`[ultra limit-up] ${date} 失败:`, e.message);
    }
  }
  if (latestCodes.length === 0) return [];

  const counts = new Map<string, number>();
  for (const code of latestCodes) counts.set(code, 1);

  let prevCodes = new Set(latestCodes);
  for (const date of dates.slice(latestIndex + 1)) {
    if (prevCodes.size === 0) break;
    try {
      const { upItems } = await getLimitUpDownCounts(date);
      const dayCodes = new Set(
        upItems
          .filter((item: any[]) => (Number(item[1]) || 0) > 0)
          .map((item: any[]) => String(item[0]))
      );
      const nextCodes = new Set<string>();
      for (const code of prevCodes) {
        if (dayCodes.has(code)) {
          counts.set(code, (counts.get(code) || 1) + 1);
          nextCodes.add(code);
        }
      }
      prevCodes = nextCodes;
    } catch (e: any) {
      console.warn(`[ultra limit-up] ${date} 失败:`, e.message);
      break;
    }
  }

  const ultraCodes = [...counts.entries()]
    .filter(([_, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([code]) => code);

  // 过滤同花顺风格/宽基分类，只保留行业/主题概念
  const STYLE_RE = dataSourceConfig.regex.style;
  const result: Array<{ code: string; name: string; boards: number; concepts: string[] }> = [];
  for (const code of ultraCodes) {
    const name = basicMap.get(code)?.name || "";
    const boards = counts.get(code) || 1;
    try {
      const sectors = await getThsSectorsForStock(code);
      const concepts = sectors
        .map((c) => sectorNames.get(c) || c)
        .filter((n) => !STYLE_RE.test(n))
        .slice(0, 5);
      result.push({ code, name, boards, concepts });
    } catch (e: any) {
      result.push({ code, name, boards, concepts: [] });
    }
  }
  return result;
}

// 主线板块关键词（AI 硬件 / 算力 / 半导体 / 通信等）
const MAINLINE_SECTOR_RE = dataSourceConfig.regex.mainlineSector;

// 🆕 统计涨停/跌停个股所属概念的频次排名
const limitConceptStatsCache = new Map<string, Promise<Array<{ name: string; count: number }>>>();

function getLimitConceptStatsCacheKey(tradeDate: string, limitType: "U" | "D", topN: number) {
  return `${tradeDate}:${limitType}:${topN}`;
}

async function getLimitConceptStats(
  tradeDate: string,
  limitType: "U" | "D",
  topN: number,
): Promise<Array<{ name: string; count: number }>> {
  const key = getLimitConceptStatsCacheKey(tradeDate, limitType, topN);
  if (!limitConceptStatsCache.has(key)) {
    limitConceptStatsCache.set(key, getLimitConceptStatsImpl(tradeDate, limitType, topN));
  }
  return limitConceptStatsCache.get(key)!;
}

async function getLimitConceptStatsImpl(
  tradeDate: string,
  limitType: "U" | "D",
  topN: number,
): Promise<Array<{ name: string; count: number }>> {
  try {
    const counts = await getLimitUpDownCounts(tradeDate);
    const items = limitType === "U" ? counts.upItems : counts.downItems;
    if (items.length === 0) return [];

    const sectorNames = await getThsSectorNames();
    // 过滤无引导性的概念：同花顺风格/宽基、融资融券、昨日类指标、A股宽基行业分类、
    // 指数/市场分层/交易通道/机构重仓/技术指标/政策规则/企业属性等
    const EXCLUDE_CONCEPT_RE = dataSourceConfig.regex.excludeConcept;
    const conceptCount = new Map<string, number>();

    for (const item of items) {
      const code = String(item[0]);
      try {
        const sectors = await getThsSectorsForStock(code);
        for (const sectorCode of sectors) {
          const name = sectorNames.get(sectorCode);
          if (!name || EXCLUDE_CONCEPT_RE.test(name)) continue;
          conceptCount.set(name, (conceptCount.get(name) || 0) + 1);
        }
      } catch (e: any) {
        console.warn(`[limitConceptStats] ${code} 概念获取失败:`, e.message);
      }
    }

    return [...conceptCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name, count]) => ({ name, count }));
  } catch (e: any) {
    console.warn(`[limitConceptStats] ${limitType} 失败:`, e.message);
    return [];
  }
}

// 🆕 统计涨停/跌停个股所属行业（基于 stock_basic）的频次排名
const limitIndustryStatsCache = new Map<string, Promise<Array<{ name: string; count: number }>>>();

function getLimitIndustryStatsCacheKey(tradeDate: string, limitType: "U" | "D", topN: number) {
  return `${tradeDate}:${limitType}:${topN}`;
}

async function getLimitIndustryStats(
  tradeDate: string,
  limitType: "U" | "D",
  topN: number,
): Promise<Array<{ name: string; count: number }>> {
  const key = getLimitIndustryStatsCacheKey(tradeDate, limitType, topN);
  if (!limitIndustryStatsCache.has(key)) {
    limitIndustryStatsCache.set(key, getLimitIndustryStatsImpl(tradeDate, limitType, topN));
  }
  return limitIndustryStatsCache.get(key)!;
}

async function getLimitIndustryStatsImpl(
  tradeDate: string,
  limitType: "U" | "D",
  topN: number,
): Promise<Array<{ name: string; count: number }>> {
  try {
    const counts = await getLimitUpDownCounts(tradeDate);
    const items = limitType === "U" ? counts.upItems : counts.downItems;
    if (items.length === 0) return [];

    const basicMap = await getStockBasicMap();
    const industryCount = new Map<string, number>();

    for (const item of items) {
      const code = String(item[0]);
      const industry = basicMap.get(code)?.industry;
      if (!industry) continue;
      industryCount.set(industry, (industryCount.get(industry) || 0) + 1);
    }

    return [...industryCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name, count]) => ({ name, count }));
  } catch (e: any) {
    console.warn(`[limitIndustryStats] ${limitType} 失败:`, e.message);
    return [];
  }
}

// 🆕 获取昨日涨停股今日收益率（赚钱效应）
async function getYesterdayLimitUpReturn(tradeDate: string): Promise<{ avgReturn: number; count: number } | null> {
  try {
    const dates = await getRecentTradeDates(5);
    if (dates.length < 2) return null;
    const yesterday = dates[1]; // dates 按降序排列，第 1 个是昨日

    // 1. 取昨日涨停股
    const { upItems } = await getLimitUpDownCounts(yesterday);
    const codes = upItems
      .filter((item: any[]) => (Number(item[1]) || 0) > 0)
      .map((item: any[]) => String(item[0]));
    if (codes.length === 0) return { avgReturn: 0, count: 0 };

    // 2. 取今日涨跌幅
    const dailyRes = await callTushare("daily", { trade_date: tradeDate, ts_code: codes.join(",") }, "ts_code,pct_chg");
    const dailyItems = dailyRes.data?.items || [];
    const returns = dailyItems.map((item: any[]) => Number(item[1]) || 0);
    if (returns.length === 0) return { avgReturn: 0, count: codes.length };

    const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
    return { avgReturn, count: codes.length };
  } catch (e: any) {
    console.warn("[yesterdayLimitUpReturn] 失败:", e.message);
    return null;
  }
}

// 🆕 判断一个板块是否属于 AI 主线：名称直接命中，或成分股与 AI 概念股高度重叠
async function isMainlineSector(sector: { code: string; name: string }, aiCluster: Set<string>, threshold: number): Promise<boolean> {
  if (MAINLINE_SECTOR_RE.test(sector.name)) return true;
  const members = await getThsMembersForSector(sector.code);
  if (members.length === 0 || aiCluster.size === 0) return false;
  let overlap = 0;
  for (const code of members) {
    if (aiCluster.has(code)) overlap++;
  }
  const ratio = overlap / members.length;
  if (ratio >= threshold) {
    console.log(`[mainlineSector] 成分股重叠判定：${sector.name} 与 AI 概念股重叠 ${(ratio * 100).toFixed(1)}% (${overlap}/${members.length})`);
  }
  return ratio >= threshold;
}

// 🆕 获取主线板块强度统计
async function getMainlineSectorStats(tradeDate: string): Promise<{ avgPctChg: number; top10Count: number; consecutiveDays: number } | null> {
  try {
    const cfg = getDataSourceConfig();
    const ranking = await getSectorRanking(tradeDate);
    const byPct = ranking.sectors.sort((a, b) => b.pctChg - a.pctChg);
    const aiCluster = await getAiStockCluster();

    // 名称直接命中的主线板块全部纳入平均
    const directMainline = byPct.filter((s) => MAINLINE_SECTOR_RE.test(s.name));

    // 对非名称命中的板块，只检测涨幅靠前的前 30 个是否与 AI 概念股重叠（控制 API 调用量）
    const overlapCandidates = byPct
      .filter((s) => !MAINLINE_SECTOR_RE.test(s.name))
      .slice(0, 30);
    const overlapChecks = await Promise.all(
      overlapCandidates.map(async (s) => ({ sector: s, isMainline: await isMainlineSector(s, aiCluster, cfg.mainlineSectorOverlapThreshold) }))
    );
    const overlapMainline = overlapChecks.filter((x) => x.isMainline).map((x) => x.sector);

    const mainlineSectors = [...directMainline, ...overlapMainline];
    if (mainlineSectors.length === 0) {
      return { avgPctChg: 0, top10Count: 0, consecutiveDays: 0 };
    }
    const avgPctChg = mainlineSectors.reduce((s, x) => s + x.pctChg, 0) / mainlineSectors.length;

    // 前 10 名中的主线板块数量：前 10 一定在前 30 候选里，直接复用检测结果
    const top10 = byPct.slice(0, 10);
    const top10Set = new Set(top10.map((s) => s.code));
    const directTop10 = top10.filter((s) => MAINLINE_SECTOR_RE.test(s.name)).length;
    const overlapTop10 = overlapChecks.filter((x) => top10Set.has(x.sector.code) && x.isMainline).length;
    const top10Count = directTop10 + overlapTop10;

    return { avgPctChg, top10Count, consecutiveDays: avgPctChg > 0 ? 1 : 0 };
  } catch (e: any) {
    console.warn("[mainlineSectorStats] 失败:", e.message);
    return null;
  }
}

// 解析 JSONP 或纯 JSON（兼容新浪 `try{callback(...)}catch(e){};` 包裹）
function parseJsonp(text: string): any {
  text = text.trim();
  // 新浪 7x24: try{liveCallback({...})}catch(e){};
  if (text.startsWith("try{")) {
    text = text.replace(/^try\{[^(]+\(/, "").replace(/\);?\}\s*catch\(e\)\{[^}]*\};?\s*$/, "");
    return JSON.parse(text);
  }
  const m = text.match(/^[^({]+\((.*)\);?$/s);
  if (m) text = m[1];
  return JSON.parse(text);
}

// 🆕 新浪财经 7x24 实时快讯（市场热讯）
async function fetchSinaHotNews(): Promise<Array<{ time: string; title: string; url: string; src: string }>> {
  const sina = dataSourceConfig.sina;
  const url = sina.hotNewsUrl();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), sina.timeoutMs ?? 8000);
  const res = await fetch(url, {
    headers: { Referer: sina.referer },
    signal: ctrl.signal,
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const json = parseJsonp(text);
  const list = json?.result?.data?.feed?.list || [];
  return list.slice(0, sina.hotNewsCount).map((item: any) => ({
    time: String(item.create_time || ""),
    title: String(item.rich_text || "").replace(/<[^>]+>/g, ""),
    url: String(item.docurl || ""),
    src: "新浪 7x24",
  }));
}

// 🆕 新浪财经个股公告页（GB2312 HTML）
async function fetchSinaAnnouncements(code: string): Promise<Array<{ date: string; title: string; url: string }>> {
  const sina = dataSourceConfig.sina;
  const shortCode = code.split(".")[0];
  const url = sina.announcementsUrl(shortCode);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), sina.timeoutMs ?? 8000);
  const res = await fetch(url, {
    headers: {
      "User-Agent": sina.userAgent,
      Accept: "text/html,application/xhtml+xml",
      Referer: sina.referer,
    },
    signal: ctrl.signal,
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const buf = Buffer.from(await res.arrayBuffer());
  const text = iconv.decode(buf, "gb2312");

  const startIdx = text.indexOf('class="datelist"');
  const endIdx = text.indexOf("</ul>", startIdx);
  if (startIdx === -1 || endIdx === -1) return [];

  const html = text.slice(startIdx, endIdx);
  const items = html.split("<br>").map((s) => s.trim()).filter(Boolean);

  return items.slice(0, 10).map((item) => {
    const dateMatch = item.match(/(\d{4}-\d{2}-\d{2})&nbsp;/);
    const linkMatch = item.match(/href=['"]([^'"]+)['"]>([^<]+)<\/a>/);
    return {
      date: dateMatch?.[1] || "",
      title: linkMatch?.[2]?.trim() || "",
      url: linkMatch?.[1] ? (linkMatch[1].startsWith("http") ? linkMatch[1] : `${sina.announcementBaseUrl}${linkMatch[1]}`) : "",
    };
  }).filter((x) => x.title);
}

// 🆕 隔夜美股概念龙头（新浪港股/美股行情）
// 字段顺序参考 hq.sinajs.cn：name, price, changePct, time, change, open, high, low, ...
const US_CONCEPT_LEADERS = marketConfig.usConceptLeaders;

async function getUsStockConcepts(): Promise<Array<{ symbol: string; label: string; name: string; price: number; change: number; changePct: number; time: string }>> {
  const sina = dataSourceConfig.sina;
  const symbols = US_CONCEPT_LEADERS.map((s) => `gb_${s.symbol}`).join(",");
  const url = sina.usConceptUrl(symbols);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), sina.timeoutMs);
  const res = await fetch(url, {
    headers: {
      "User-Agent": sina.userAgent,
      Referer: sina.referer,
    },
    signal: ctrl.signal,
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const text = iconv.decode(buf, "gbk");

  const result: Array<{ symbol: string; label: string; name: string; price: number; change: number; changePct: number; time: string }> = [];
  for (const leader of US_CONCEPT_LEADERS) {
    const match = text.match(new RegExp(`var hq_str_gb_${leader.symbol}="([^"]+)"`));
    if (!match) continue;
    const parts = match[1].split(",");
    result.push({
      symbol: leader.symbol.toUpperCase(),
      label: leader.label,
      name: parts[0] || leader.name,
      price: Number(parts[1]) || 0,
      changePct: Number(parts[2]) || 0,
      time: parts[3] || "",
      change: Number(parts[4]) || 0,
    });
  }
  return result;
}

// 从 ts_code 提取纯数字代码（如 002594.SZ -> 002594）
function extractStockCode(tsCode: string): string {
  return tsCode.split(".")[0] || "";
}

// 🆕 东方财富个股高讨论度内容（财经新闻 + 投资者问董秘 + 股吧热帖）
async function fetchEastmoneyTopicNews(name: string, tsCode?: string): Promise<Array<{ rank: number; title: string; hot: string; url: string }>> {
  const em = dataSourceConfig.eastmoney;
  const results: Array<{ rank: number; title: string; hot: string; url: string }> = [];

  // 1. 股吧热帖（按阅读 + 评论排序）
  const stockCode = tsCode ? extractStockCode(tsCode) : "";
  if (stockCode) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), em.timeoutMs);
      const res = await fetch(em.gubaListUrl(stockCode), {
        headers: { "User-Agent": em.userAgent, Referer: "https://guba.eastmoney.com/" },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const text = await res.text();
        const m = text.match(/var article_list=({.*?});/s);
        if (m) {
          const json = JSON.parse(m[1]);
          const posts = (json.re || []).map((p: any) => ({
            title: String(p.post_title || ""),
            author: String(p.user_nickname || ""),
            time: String(p.post_publish_time || ""),
            clicks: Number(p.post_click_count) || 0,
            comments: Number(p.post_comment_count) || 0,
            id: String(p.post_id || ""),
            barCode: String(p.stockbar_code || ""),
          }));
          posts.sort((a: any, b: any) => b.clicks + b.comments * 10 - (a.clicks + a.comments * 10));
          for (let i = 0; i < Math.min(posts.length, 5); i++) {
            const p = posts[i];
            results.push({
              rank: i + 1,
              title: `【股吧】${p.title.slice(0, 60)}`,
              hot: `${p.author || "股友"} · 阅${p.clicks} 评${p.comments}`,
              url: p.id && p.barCode ? em.gubaNewsUrl(p.id, p.barCode) : "",
            });
          }
        }
      }
    } catch (e: any) {
      console.warn(`[eastmoney guba] ${stockCode} 失败:`, e.message);
    }
  }

  // 2. 财经新闻
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), em.timeoutMs);
    const url = em.suggestUrl(name, 20, 5);
    const res = await fetch(url, {
      headers: { "User-Agent": em.userAgent, Referer: "https://www.eastmoney.com/" },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as any;
    const articles = json?.CMSArticle?.Data || [];
    for (let i = 0; i < articles.length; i++) {
      const item = articles[i];
      const code = String(item.code || "");
      results.push({
        rank: results.length + 1,
        title: String(item.title || "").replace(/<[^>]+>/g, ""),
        hot: String(item.mediaName || "东方财富"),
        url: code ? em.financeArticleUrl(code) : "",
      });
    }
  } catch (e: any) {
    console.warn(`[eastmoney news] ${name} 失败:`, e.message);
  }

  // 3. 投资者问董秘
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), em.timeoutMs);
    const wdUrl = em.suggestUrl(name, 11, 3);
    const wdRes = await fetch(wdUrl, {
      headers: { "User-Agent": em.userAgent, Referer: "https://www.eastmoney.com/" },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (wdRes.ok) {
      const wdJson = (await wdRes.json()) as any;
      const qas = wdJson?.WenDongMi?.Data || [];
      for (let i = 0; i < qas.length; i++) {
        const item = qas[i];
        const id = String(item.id || "");
        results.push({
          rank: results.length + 1,
          title: `【问董秘】${String(item.title || "").replace(/<[^>]+>/g, "").slice(0, 60)}`,
          hot: String(item.securityShortName || "投资者互动"),
          url: id ? em.gubaNewsUrl(id) : "",
        });
      }
    }
  } catch (e: any) {
    console.warn(`[eastmoney wendongmi] ${name} 失败:`, e.message);
  }

  return results.slice(0, 10);
}

// ============================================================
// 消息面过滤工具（用于 announcements / majorNews / hotNews / topicNews）
// ============================================================

interface NewsLikeItem {
  title: string;
  date?: string;
  time?: string;
  [key: string]: any;
}

function isWithinRecency(item: NewsLikeItem, days?: number): boolean {
  const cfg = getSentimentConfig().messageFilters;
  const maxAgeDays = days ?? cfg.maxAgeDays;
  const cutoff = new Date(Date.now() - maxAgeDays * 86400000);
  cutoff.setHours(0, 0, 0, 0);
  const t = parsePostTime(item.time || item.date);
  if (!t) return true;
  return t.getTime() >= cutoff.getTime();
}

function isNotSpam(item: NewsLikeItem): boolean {
  const cfg = getSentimentConfig().messageFilters;
  if (!item.title || item.title.length < cfg.minTitleLength) return false;
  const spamPattern = new RegExp(
    cfg.spamKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "i"
  );
  return !spamPattern.test(item.title);
}

function deduplicateNews<T extends NewsLikeItem>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    const key = it.title.replace(/[^\u4e00-\u9fa5a-z0-9]/gi, "").toLowerCase().slice(0, 50);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function filterNewsItems<T extends NewsLikeItem>(items: T[], days?: number): T[] {
  return deduplicateNews(items.filter((it) => isWithinRecency(it, days) && isNotSpam(it)));
}

function tagWatchlist<T extends NewsLikeItem & { isInWatchlist?: boolean }>(items: T[], watchlist: string[], _name?: string, tsCode?: string): T[] {
  if (!watchlist.length) return items;
  const normalized = new Set(watchlist.map((t) => normalizeTicker(t)));
  const watchlistCodes = watchlist.map((t) => t.split(".")[0]).filter(Boolean);
  return items.map((it) => {
    let inWatchlist = false;
    // 当前个股本身就在自选股
    if (tsCode && normalized.has(normalizeTicker(tsCode))) inWatchlist = true;
    // 市场消息标题提到某只自选股代码
    if (!inWatchlist && watchlistCodes.length > 0) {
      const title = it.title || "";
      inWatchlist = watchlistCodes.some((code) => title.includes(code));
    }
    return { ...it, isInWatchlist: inWatchlist };
  });
}

// 🆕 个股消息面（公告 + 市场热讯 + 个股相关新闻 + 东财高讨论度）
async function fetchNewsForStock(tsCode: string, name: string, watchlist: string[] = []) {
  let announcements: Array<{ date: string; title: string; url: string; isInWatchlist?: boolean }> = [];
  try {
    announcements = filterNewsItems(await fetchSinaAnnouncements(tsCode));
  } catch (e: any) {
    console.warn(`[sina announcements] ${tsCode} 失败:`, e.message);
  }

  // 市场快讯（新浪 7x24 财经）
  let marketNews: Array<{ time: string; title: string; url: string; src: string }> = [];
  try {
    marketNews = filterNewsItems(await fetchSinaHotNews());
  } catch (e: any) {
    console.warn("[sina 7x24] 失败:", e.message);
  }

  const majorNews = marketNews.map((n) => ({ time: n.time, title: n.title, src: n.src }));

  // 个股相关：优先从快讯里按标题匹配股票名称；若无匹配则退回全部市场快讯
  let hotNews = marketNews
    .filter((n) => name && n.title.includes(name))
    .map((n) => ({ time: n.time, title: n.title, channels: n.src }));
  if (hotNews.length === 0) {
    hotNews = marketNews.map((n) => ({ time: n.time, title: n.title, channels: n.src }));
  }

  // 东方财富高讨论度内容（股吧热帖 + 财经新闻 + 问董秘）
  let topicNews: Array<{ rank: number; title: string; hot: string; url: string; isInWatchlist?: boolean }> = [];
  if (name) {
    try {
      topicNews = filterNewsItems(await fetchEastmoneyTopicNews(name, tsCode));
    } catch (e: any) {
      console.warn(`[eastmoney topic] ${name} 失败:`, e.message);
    }
  }

  // 论坛/社交媒体舆情（雪球/同花顺/股吧）
  let forumResult: import("../lib/social-scraper").ForumPostsAggregate = { posts: [], sourceStatus: {} };
  if (name) {
    try {
      forumResult = await fetchForumPosts(name, tsCode);
    } catch (e: any) {
      console.warn(`[forum posts] ${name} 失败:`, e.message);
    }
  }

  return {
    ticker: tsCode,
    name,
    announcements: tagWatchlist(announcements.slice(0, 10), watchlist, name, tsCode),
    majorNews: tagWatchlist(majorNews.slice(0, 10), watchlist, name, tsCode),
    hotNews: tagWatchlist(hotNews.slice(0, 10), watchlist, name, tsCode),
    topicNews: tagWatchlist(topicNews.slice(0, 10), watchlist, name, tsCode),
    forumPosts: tagWatchlist(forumResult.posts, watchlist, name, tsCode),
    forumSourceStatus: forumResult.sourceStatus,
  };
}

// ============================================================
// Tushare 实时行情
// ============================================================

async function fetchTushareRealtime(tsCode: string): Promise<TushareRealtime | null> {
  const today = fmtDate(new Date());
  try {
    const j = await callTushare("quotation", { ts_code: tsCode },
      "ts_code,trade_date,open,high,low,close,vol,amount,pre_close,change,pct_chg");
    if (j.data!.items[0]) {
      const [_, __, open, high, low, close, vol, ___, preClose, ____, pctChg] = j.data!.items[0];
      const price = Number(close);
      if (price > 0) return { price, open: Number(open), high: Number(high), low: Number(low),
        prevClose: Number(preClose), change: Number(Number(pctChg).toFixed(2)),
        volume: Number(vol), source: "tushare" };
    }
  } catch { /* quotation 不可用 */ }
  try {
    const j = await callTushare("daily", { ts_code: tsCode, start_date: today, end_date: today },
      "trade_date,open,high,low,close,vol,amount,pre_close,change,pct_chg");
    if (j.data!.items[0]) {
      const [_, open, high, low, close, vol, __, preClose, ___, pctChg] = j.data!.items[0];
      const price = Number(close);
      if (price > 0) return { price, open: Number(open), high: Number(high), low: Number(low),
        prevClose: Number(preClose), change: Number(Number(pctChg).toFixed(2)),
        volume: Number(vol), source: "tushare" };
    }
  } catch { /* daily 也不可用 */ }
  return null;
}

// ============================================================
// 中信期货股指期货持仓数据
// ============================================================

async function fetchEastmoneyFutureMainContracts(): Promise<Record<string, string>> {
  const em = dataSourceConfig.eastmoney;
  const res = await fetch(em.futuresPositionCodeUrl, { headers: { "User-Agent": em.userAgent, Referer: em.referer } });
  const json = (await res.json()) as any;
  const map: Record<string, string> = {};
  if (json?.result?.data) {
    for (const item of json.result.data) {
      const code = String(item.TRADE_CODE || "").toUpperCase();
      if (dataSourceConfig.futures.contracts.includes(code) && String(item.IS_MAINCODE) === "1") {
        map[code] = String(item.SECURITY_CODE);
      }
    }
  } else if (json?.data) {
    for (const item of json.data) {
      const code = String(item.TRADE_CODE || "").toUpperCase();
      if (dataSourceConfig.futures.contracts.includes(code) && String(item.IS_MAINCODE) === "1") {
        map[code] = String(item.SECURITY_CODE);
      }
    }
  }
  return map;
}

export async function fetchEastmoneyCITICHoldings(tradeDate: string): Promise<FuturesData | null> {
  const contracts = await fetchEastmoneyFutureMainContracts();
  const em = dataSourceConfig.eastmoney;
  const { contracts: needed, brokerNames, requiredContracts } = dataSourceConfig.futures;
  const holdings: Record<string, { long: number; short: number }> = {};
  for (const code of needed) {
    const symbol = contracts[code];
    if (!symbol) continue;
    const filter = `(SECURITY_CODE="${symbol}")(TRADE_DATE='${tradeDate}')(TYPE="0")`;
    const url = em.futuresDailyPositionUrl(filter);
    try {
      const res = await fetch(url, { headers: { "User-Agent": em.userAgent, Referer: em.referer } });
      const json = (await res.json()) as any;
      const rows = json?.result?.data || json?.data || [];
      const citic = rows.find((r: any) => brokerNames.some((name) => String(r.MEMBER_NAME_ABBR || "").includes(name) || String(r.ORG_NAME_ABBR_NEW || "").includes(name)));
      if (citic) {
        holdings[code] = {
          long: Number(citic.LONG_POSITION) || 0,
          short: Number(citic.SHORT_POSITION) || 0,
        };
      }
    } catch (e: any) {
      console.error(`[CITIC futures] 东财 ${code} 失败:`, e.message);
    }
  }
  if (Object.keys(holdings).length < requiredContracts) return null;
  return {
    date: tradeDate,
    ifLong: holdings.IF.long, ifShort: holdings.IF.short,
    icLong: holdings.IC.long, icShort: holdings.IC.short,
    imLong: holdings.IM.long, imShort: holdings.IM.short,
    ihLong: holdings.IH.long, ihShort: holdings.IH.short,
  };
}

export async function fetchTushareCITICHoldings(tradeDate: string): Promise<FuturesData | null> {
  const { contracts: symbols, brokerNames, requiredContracts } = dataSourceConfig.futures;
  const holdings: Record<string, { long: number; short: number }> = {};
  for (const prefix of symbols) {
    try {
      // 使用近月合约近似（如 IF2606）
      const year = tradeDate.slice(2, 4);
      const month = tradeDate.slice(4, 6);
      const symbol = `${prefix}${year}${month}`;
      const j = await callTushare("fut_holding", { trade_date: tradeDate, symbol, exchange: "CFFEX" },
        "trade_date,symbol,broker,long_hld,short_hld");
      const rows = j.data?.items || [];
      const citic = rows.find((row: any[]) => brokerNames.some((name) => String(row[2]).includes(name)));
      if (citic) {
        holdings[prefix] = { long: Number(citic[3]) || 0, short: Number(citic[4]) || 0 };
      }
    } catch (e: any) {
      console.error(`[CITIC futures] Tushare ${prefix} 失败:`, e.message);
    }
  }
  if (Object.keys(holdings).length < requiredContracts) return null;
  return {
    date: tradeDate,
    ifLong: holdings.IF.long, ifShort: holdings.IF.short,
    icLong: holdings.IC.long, icShort: holdings.IC.short,
    imLong: holdings.IM.long, imShort: holdings.IM.short,
    ihLong: holdings.IH.long, ihShort: holdings.IH.short,
  };
}

// ============================================================
// 辅助函数
// ============================================================

function calcMarketScore(limitUpCount: number, limitDownCount: number): number {
  for (const rule of marketConfig.marketScoreRules) {
    const upOk = rule.limitUpGt === undefined || limitUpCount > rule.limitUpGt;
    const upLowOk = rule.limitUpLt === undefined || limitUpCount < rule.limitUpLt;
    const downOk = rule.limitDownGt === undefined || limitDownCount > rule.limitDownGt;
    const downLowOk = rule.limitDownLt === undefined || limitDownCount < rule.limitDownLt;
    if (upOk && upLowOk && downOk && downLowOk) {
      return rule.score;
    }
  }
  return marketConfig.defaultMarketScore;
}

// ============================================================

// ============================================================
// 四维度评分系统
// ============================================================


export const stockRouter = createRouter({

  // 🆕 批量获取股票基础信息（行业），避免前端使用硬编码 sector
  getStockBasics: publicQuery
    .input(z.object({ tickers: z.array(z.string()).min(1).max(50) }))
    .query(async ({ input }) => {
      const basicMap = await getStockBasicMap();
      return input.tickers.map((ticker) => {
        const tsCode = normalizeTicker(ticker);
        const basic = basicMap.get(tsCode);
        return {
          ticker,
          name: basic?.name,
          industry: basic?.industry,
          sector: basic?.industry || "自定义",
        };
      });
    }),

  getMarketSentiment: publicQuery
    .input(z.object({
      ticker: z.string().optional(),
      focusKeywords: z.array(z.string()).optional(),
      holdings: z.array(z.string()).optional(),
    }))
    .query(async ({ input }) => {
      const lastTradeDate = await getLatestTradeDateWithData();
      const tradeDates = await getTradeCalendar(30);
      const marketOpen = isMarketOpenNow(tradeDates);
      const keywordKey = (input.focusKeywords || []).join(",");
      const holdingsKey = [...(input.holdings || [])].sort().join(",");
      // 交易时段切换时必须重新请求，避免开盘前缓存的收盘数据在盘中继续返回
      const cacheKey = getMarketSentimentCacheKey(lastTradeDate, input.ticker) + `:${keywordKey}:${holdingsKey}:${marketOpen ? "rt" : "eod"}`;
      const cached = marketSentimentCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }

      let limitUpCount = 0, limitDownCount = 0, upCount = 0, downCount = 0;
      let strongSectors: string[] = [];
      let weakSectors: string[] = [];
      let marketScore: number | null = null;
      let source = "";
      let marketDataStatus: "ok" | "no_data" | "quota_exhausted" | "no_matching_rule" = "ok";

      let topGainers: SectorInfo[] = [];
      let topLosers: SectorInfo[] = [];
      let industryTopGainers: SectorInfo[] = [];
      let industryTopLosers: SectorInfo[] = [];
      let sectorRealtime = false;
      let focusSectors: SectorInfo[] = [];
      let sectorDistribution: { name: string; upNums: number }[] = [];
      let limitUpStats: LimitUpStats = { total: 0, first: 0, second: 0, third: 0, fourth: 0, fifth: 0, ultra: 0 };
      let limitUpConceptStats: Array<{ name: string; count: number }> = [];
      let limitDownConceptStats: Array<{ name: string; count: number }> = [];
      let limitUpIndustryStats: Array<{ name: string; count: number }> = [];
      let limitDownIndustryStats: Array<{ name: string; count: number }> = [];
      let ultraLimitUpList: Array<{ code: string; name: string; boards: number; concepts: string[] }> = [];
      let usStockConcepts: Array<{ symbol: string; label: string; name: string; price: number; change: number; changePct: number; time: string }> = [];
      let stockIndustry: string | undefined;
      let stockSectorContext: { name: string; pctChg: number; rankByPct: number; position: string } | undefined;
      let relatedSectors: RelatedSectorInfo[] = [];
      let compositeScore: number | undefined;
      let compositeSignal: string | undefined;
      let compositeMainForce: string | undefined;

      try {
        // 1. 涨停/跌停基础统计（带进程内缓存，减少 limit_list_d 日配额消耗）
        const { up, down, upItems, downItems } = await getLimitUpDownCounts(lastTradeDate);
        limitUpCount = upItems.length;
        limitDownCount = downItems.length;
        upCount = up;
        downCount = down;

        if (limitUpCount > 0 || limitDownCount > 0) {
          marketScore = calcMarketScore(limitUpCount, limitDownCount);
          source = `Tushare(涨停${limitUpCount}/跌停${limitDownCount})`;
          if (marketScore === null) {
            marketDataStatus = "no_matching_rule";
          }
        } else {
          marketDataStatus = "no_data";
        }

          // 2. 市场面：实时概念板块排名（优先 Eastmoney，失败则回退 Tushare EOD）
        let realtimeConceptRanking: { topGainers: SectorInfo[]; topLosers: SectorInfo[] } | null = null;
        try {
          realtimeConceptRanking = await getRealtimeConceptRanking();
          if (realtimeConceptRanking.topGainers.length > 0 || realtimeConceptRanking.topLosers.length > 0) {
            topGainers = realtimeConceptRanking.topGainers;
            topLosers = realtimeConceptRanking.topLosers;
            strongSectors = topGainers.map(s => s.name);
            weakSectors = topLosers.map(s => s.name);
            sectorRealtime = true;
          }
        } catch (e: any) {
          console.warn("[market] 实时概念板块获取失败:", e.message);
        }

        if (!sectorRealtime) {
          try {
            const ranking = await getSectorRanking(lastTradeDate, input.ticker);
            topGainers = ranking.topGainers;
            topLosers = ranking.topLosers;
            strongSectors = ranking.topGainers.map(s => s.name);
            weakSectors = ranking.topLosers.map(s => s.name);
            stockIndustry = ranking.stockIndustry;
            stockSectorContext = ranking.stockSectorContext;
          } catch (e: any) {
            console.warn("[market] 板块数据获取失败:", e.message);
          }
        }

        // 2.1 市场面：真实行业板块排名（优先 Eastmoney，失败则回退 Tushare EOD）
        try {
          const realtimeIndustry = await getRealtimeIndustryRanking();
          if (realtimeIndustry.topGainers.length > 0 || realtimeIndustry.topLosers.length > 0) {
            industryTopGainers = realtimeIndustry.topGainers;
            industryTopLosers = realtimeIndustry.topLosers;
            sectorRealtime = true;
          } else {
            const industryRanking = await getIndustryRanking(lastTradeDate);
            industryTopGainers = industryRanking.topGainers;
            industryTopLosers = industryRanking.topLosers;
          }
        } catch (e: any) {
          console.warn("[market] 行业板块数据获取失败:", e.message);
          try {
            const industryRanking = await getIndustryRanking(lastTradeDate);
            industryTopGainers = industryRanking.topGainers;
            industryTopLosers = industryRanking.topLosers;
          } catch (e2: any) {
            console.warn("[market] 行业板块EOD回退也失败:", e2.message);
          }
        }

        // 2.2 市场面：持仓股票关联板块（优先使用实时概念数据）
        if (input.holdings && input.holdings.length > 0) {
          try {
            const basicMap = await getStockBasicMap();
            if (realtimeConceptRanking && (realtimeConceptRanking.topGainers.length > 0 || realtimeConceptRanking.topLosers.length > 0)) {
              const allRealtimeSectors = [
                ...realtimeConceptRanking.topGainers,
                ...realtimeConceptRanking.topLosers,
              ];
              relatedSectors = buildRelatedSectors(input.holdings, allRealtimeSectors, basicMap);
            } else {
              relatedSectors = await getRelatedSectors(lastTradeDate, input.holdings);
            }
          } catch (e: any) {
            console.warn("[market] 关联板块数据获取失败:", e.message);
          }
        }

        // 2.5 情绪面：涨停个股的行业分布
        try {
          const basicMap = await getStockBasicMap();
          const industryCount = new Map<string, number>();
          for (const item of upItems) {
            const code = String(item[0]);
            const industry = basicMap.get(code)?.industry;
            if (industry) {
              industryCount.set(industry, (industryCount.get(industry) || 0) + 1);
            }
          }
          sectorDistribution = [...industryCount.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([name, upNums]) => ({ name, upNums }));
        } catch (e: any) {
          console.warn("[market] 涨停行业分布失败:", e.message);
        }

        // 2.8 情绪面：涨停/跌停个股概念排名
        try {
          limitUpConceptStats = await getLimitConceptStats(lastTradeDate, "U", 5);
          limitDownConceptStats = await getLimitConceptStats(lastTradeDate, "D", 3);
        } catch (e: any) {
          console.warn("[market] 涨跌停概念排名失败:", e.message);
        }

        // 2.9 情绪面：涨停/跌停个股行业排名（更明确的板块归属）
        try {
          limitUpIndustryStats = await getLimitIndustryStats(lastTradeDate, "U", 5);
          limitDownIndustryStats = await getLimitIndustryStats(lastTradeDate, "D", 3);
        } catch (e: any) {
          console.warn("[market] 涨跌停行业排名失败:", e.message);
        }

        // 3. 情绪面：连板统计
        try {
          limitUpStats = await getLimitUpStats(lastTradeDate);
        } catch (e: any) {
          console.warn("[market] 连板统计失败:", e.message);
        }

        // 3.5 情绪面：3 板及以上涨停股名单
        try {
          ultraLimitUpList = await getUltraLimitUpList(lastTradeDate);
        } catch (e: any) {
          console.warn("[market] 高位连板股失败:", e.message);
        }
      } catch (e: any) {
        console.error("[market] Tushare limit_list_d获取失败:", e.message);
        marketDataStatus = "quota_exhausted";
      }

      // 3.8 大盘研判综合信号
      try {
        const composite = await getMarketComposite(lastTradeDate);
        const hasData = composite.dimensions.some((d) => d.status === "ok");
        if (hasData) {
          compositeScore = composite.compositeScore;
          compositeSignal = composite.signalLabel;
          compositeMainForce = composite.mainForceLabel;
        }
      } catch (e: any) {
        console.warn("[market] 大盘研判失败:", e.message);
      }

      // 4. 焦点概念：AI / CPO / 光模块 等
      try {
        focusSectors = await getFocusSectors(lastTradeDate, input.focusKeywords);
      } catch (e: any) {
        console.warn("[market] 焦点概念失败:", e.message);
      }

      // 5. 隔夜美股概念龙头（与 A 股情绪联动）
      try {
        usStockConcepts = await getUsStockConcepts();
      } catch (e: any) {
        console.warn("[market] 美股概念失败:", e.message);
      }

      // 6. 昨日涨停股今日收益（赚钱效应）
      const yesterdayLimitUpReturn = await getYesterdayLimitUpReturn(lastTradeDate);

      // 7. 主线板块强度
      const mainlineSectorStats = await getMainlineSectorStats(lastTradeDate);

      const upDownRatio = downCount === 0 ? upCount : upCount / downCount;

      const sentiment = marketScore === null ? "❌ 获取失败" : marketScore >= 80 ? "🔥 盘面极强" : marketScore >= 65 ? "📈 盘面偏强" : marketScore <= 20 ? "❄️ 盘面极弱" : marketScore <= 35 ? "📉 盘面偏弱" : "➖ 盘面中性";

      const marketStress = detectMarketStress({
        marketScore,
        limitUpCount,
        limitDownCount,
        upCount,
        downCount,
        ret1d: 0, // 市场层面不针对个股，个股涨跌幅由调用方补充
        compositeScore,
      });

      const result = {
        limitUpCount, limitDownCount, upCount, downCount,
        upDownRatio,
        strongSectors, weakSectors,
        topGainers, topLosers,
        industryTopGainers, industryTopLosers,
        focusSectors,
        sectorDistribution,
        limitUpStats,
        limitUpConceptStats,
        limitDownConceptStats,
        limitUpIndustryStats,
        limitDownIndustryStats,
        ultraLimitUpList,
        usStockConcepts,
        yesterdayLimitUpReturn,
        mainlineSectorStats,
        stockIndustry,
        stockSectorContext,
        relatedSectors,
        compositeScore,
        compositeSignal,
        compositeMainForce,
        marketScore, sentiment, source,
        marketDataStatus,
        marketStress,
        sectorRealtime,
        marketOpen,
        updatedAt: new Date().toISOString(),
      };
      marketSentimentCache.set(cacheKey, { data: result, expiresAt: Date.now() + MARKET_SENTIMENT_TTL });
      return result;
    }),

  getNewsSentiment: publicQuery
    .input(z.object({ ticker: z.string(), name: z.string().optional(), watchlist: z.array(z.string()).optional() }))
    .query(async ({ input }) => {
      const tsCode = normalizeTicker(input.ticker);
      const news = await fetchNewsForStock(tsCode, input.name || tsCode, input.watchlist || []);
      return news;
    }),

  getWatchlistNewsSentiment: publicQuery
    .input(z.object({ tickers: z.array(z.string()) }))
    .query(async ({ input }) => {
      const cfg = getSentimentConfig().messageFilters;
      const normalized = input.tickers.map(normalizeTicker);
      const stockBasicMap = await getStockBasicMap();
      const results = await Promise.all(
        normalized.map(async (tsCode) => {
          const name = stockBasicMap.get(tsCode)?.name || tsCode;
          try {
            return await fetchNewsForStock(tsCode, name, normalized);
          } catch (e: any) {
            console.warn(`[watchlist news] ${tsCode} 失败:`, e.message);
            return null;
          }
        })
      );
      const allPosts: Array<{ source: string; title: string; hot?: string; url?: string; time?: string; sentiment?: string; bull?: number; bear?: number; isInWatchlist?: boolean; ticker?: string; name?: string }> = [];
      for (const r of results) {
        if (!r) continue;
        const { ticker, name } = r;
        for (const p of r.forumPosts || []) {
          allPosts.push({ ...p, ticker, name });
        }
        for (const p of r.topicNews || []) {
          allPosts.push({
            source: "东财话题",
            title: p.title,
            hot: p.hot,
            url: p.url,
            sentiment: "neutral",
            bull: 0,
            bear: 0,
            ticker,
            name,
          });
        }
        for (const p of r.announcements || []) {
          allPosts.push({
            source: "个股公告",
            title: p.title,
            time: p.date,
            url: p.url,
            sentiment: "neutral",
            bull: 0,
            bear: 0,
            isInWatchlist: p.isInWatchlist,
            ticker,
            name,
          });
        }
      }
      // 按时间倒序 + 来源优先级排序，去重后截断
      allPosts.sort((a, b) => {
        const timeA = parsePostTime(a.time)?.getTime() || 0;
        const timeB = parsePostTime(b.time)?.getTime() || 0;
        if (timeB !== timeA) return timeB - timeA;
        const prioA = (a.source === "东财研报" ? 400 : a.source === "机构调研" ? 300 : a.source === "龙虎榜" ? 200 : 0);
        const prioB = (b.source === "东财研报" ? 400 : b.source === "机构调研" ? 300 : b.source === "龙虎榜" ? 200 : 0);
        return prioB - prioA;
      });
      const seen = new Set<string>();
      const deduped = allPosts.filter((p) => {
        const key = p.title.replace(/[^\u4e00-\u9fa5a-z0-9]/gi, "").toLowerCase().slice(0, 50);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return {
        tickers: normalized,
        posts: deduped.slice(0, cfg.watchlistNewsMaxItems),
        total: deduped.length,
      };
    }),

  getRealtimeQuotes: publicQuery
    .input(z.object({ tickers: z.array(z.string()) }))
    .query(async ({ input }) => {
      const records: Record<string, { price: number; change: number; changePct: number; open: number; high: number; low: number; prevClose: number; volume: number; name: string }> = {};

      // Normalize tickers to exchange-suffixed format
      const normalizedTickers = input.tickers.map(normalizeTicker);

      // 1. 腾讯财经实时行情（主数据源）
      try {
        const codes = normalizedTickers.map(t => {
          const code = t.split(".")[0];
          if (t.endsWith(".SH")) return `sh${code}`;
          if (t.endsWith(".BJ")) return `bj${code}`;
          return `sz${code}`;
        }).join(",");
        const tencent = dataSourceConfig.tencent;
        const url = tencent.realtimeUrl(codes);
        const resp = await fetch(url, {
          headers: {
            "User-Agent": tencent.userAgent,
            Referer: tencent.referer,
          },
        });
        const buf = await resp.arrayBuffer();
        const text = iconv.decode(Buffer.from(buf), "gbk");
        for (const line of text.split(";")) {
          const m = line.match(/v_(\w+)="([^"]*)"/);
          if (!m) continue;
          const rawCode = m[1]; // e.g. sz002460
          const parts = m[2].split("~");
          if (parts.length < 35) continue;
          const ticker = `${rawCode.slice(2).toUpperCase()}.${rawCode.slice(0, 2).toUpperCase() === "SH" ? "SH" : rawCode.slice(0, 2).toUpperCase() === "BJ" ? "BJ" : "SZ"}`;
          const price = Number(parts[3]);
          const prevClose = Number(parts[4]);
          if (price <= 0 || prevClose <= 0) continue;
          records[ticker] = {
            name: String(parts[1] || ""),
            price,
            prevClose,
            open: Number(parts[5]) || prevClose,
            high: Number(parts[33]) || price,
            low: Number(parts[34]) || price,
            volume: Number(parts[6]) || 0,
            change: Number(parts[31]) || Number((price - prevClose).toFixed(2)),
            changePct: Number(parts[32]) || Number(((price - prevClose) / prevClose * 100).toFixed(2)),
          };
        }
        if (Object.keys(records).length === normalizedTickers.length) return records;
      } catch (err: any) {
        console.error("[getRealtimeQuotes] 腾讯财经失败:", err.message);
      }

      // 2. Tushare 降级：仅补充腾讯未返回的股票
      const missing = normalizedTickers.filter(t => !records[t]);
      for (const tsCode of missing) {
        try {
          const t = await fetchTushareRealtime(tsCode);
          if (t) {
            records[tsCode] = {
              price: t.price, prevClose: t.prevClose, open: t.open, high: t.high, low: t.low,
              volume: t.volume, change: t.change, changePct: t.change,
              name: tsCode,
            };
          }
        } catch (err: any) {
          console.error(`[getRealtimeQuotes] Tushare ${tsCode} 失败:`, err.message);
        }
      }
      return records;
    }),

  getCITICFutures: publicQuery
    .input(z.object({ tradeDate: z.string().optional() }))
    .query(async ({ input }) => {
      const tradeDate = input.tradeDate || await getLastTradeDate();
      const formatted = tradeDate.replace(/-/g, "");

      // 1. 东方财富
      try {
        const data = await fetchEastmoneyCITICHoldings(tradeDate);
        if (data) return { date: data.date, items: [data], source: "eastmoney" };
      } catch (e: any) {
        console.error("[getCITICFutures] 东方财富失败:", e.message);
      }

      // 2. Tushare 降级
      try {
        const data = await fetchTushareCITICHoldings(formatted);
        if (data) return { date: data.date, items: [data], source: "tushare" };
      } catch (e: any) {
        console.error("[getCITICFutures] Tushare失败:", e.message);
      }

      return { date: tradeDate, items: [] as FuturesData[], source: "none" };
    }),

  // 批量获取股票历史日线（用于首页指标计算）
  getTrendResearchScore: publicQuery
    .input(z.object({ ticker: z.string() }))
    .query(async ({ input }) => {
      const tsCode = normalizeTicker(input.ticker);
      const name = input.ticker; // 名称可由 stock_basic 补充，若失败不影响评分

      const [bars, marketContext, fundamentalData] = await Promise.all([
        fetchDailyBarsStrict(tsCode),
        fetchMarketContextStrict(tsCode),
        fetchFundamentalData(tsCode, { strict: true }),
      ]);

      const { score: techScore, details } = computeTechTrendScore(
        bars,
        marketContext.stockSectorContext?.pctChg,
      );
      const sentiment = analyzeSentiment({ ticker: tsCode, name, marketContext });
      const fundamental = analyzeFundamental(fundamentalData);
      const compositeScore = computeCompositeScore(techScore, sentiment.score, fundamental.score);
      const suggestion = suggestionFromScore(compositeScore);

      return {
        ticker: tsCode,
        techScore,
        sentimentScore: sentiment.score,
        fundamentalScore: fundamental.score,
        compositeScore,
        trend: trendFromScore(techScore),
        suggestion,
        details,
        calculation: {
          composite: {
            techWeighted: Math.round(techScore * 0.45),
            sentimentWeighted: Math.round(sentiment.score * 0.25),
            fundamentalWeighted: Math.round(fundamental.score * 0.30),
            sum: techScore * 0.45 + sentiment.score * 0.25 + fundamental.score * 0.30,
          },
          technical: {
            maWeighted: Math.round(details.maScore * 0.40),
            zigzagWeighted: Math.round(details.zigzagScore * 0.30),
            cycleWeighted: Math.round(details.cycleScore * 0.20),
            volumeWeighted: Math.round(details.volumeScore * 0.10),
            sum:
              details.maScore * 0.40 +
              details.zigzagScore * 0.30 +
              details.cycleScore * 0.20 +
              details.volumeScore * 0.10,
          },
          fundamental: {
            growthScore: fundamental.growthScore,
            qualityScore: fundamental.qualityScore,
            valueScore: fundamental.valueScore,
          },
          sentimentEvidence: sentiment.evidence.slice(0, 4),
        },
        updatedAt: new Date().toISOString(),
      };
    }),

  // 批量获取趋势研究技术面评分（用于融入决策引擎技术面）
  getTrendResearchScores: publicQuery
    .input(z.object({ tickers: z.array(z.string()).min(1).max(30) }))
    .query(async ({ input }) => {
      const result: Record<string, { techScore: number; trend: "up" | "down" | "sideways" }> = {};
      await Promise.all(
        input.tickers.map(async (ticker) => {
          try {
            const tsCode = normalizeTicker(ticker);
            const [bars, marketContext] = await Promise.all([
              fetchDailyBarsStrict(tsCode),
              fetchMarketContextStrict(tsCode),
            ]);
            const { score: techScore } = computeTechTrendScore(bars, marketContext.stockSectorContext?.pctChg);
            result[tsCode] = { techScore, trend: trendFromScore(techScore) };
          } catch (e: any) {
            console.error(`[getTrendResearchScores] ${ticker} 失败:`, e.message);
          }
        })
      );
      return result;
    }),

  getDailyHistory: publicQuery
    .input(z.object({ tickers: z.array(z.string()), days: z.number().min(5).max(120).default(60) }))
    .query(async ({ input }) => {
      const { tickers, days } = input;
      // 使用 Tushare 实际有数据的最近交易日作为 end_date，避免系统时间超前导致空数据
      const endDate = await getLatestTradeDateWithData();
      const end = new Date(
        `${endDate.slice(0, 4)}-${endDate.slice(4, 6)}-${endDate.slice(6, 8)}T00:00:00`
      );
      const start = new Date(end.getTime() - days * 2 * 86400000);
      const startStr = fmtDate(start);
      const result: Record<string, { dates: string[]; opens: number[]; highs: number[]; lows: number[]; closes: number[]; volumes: number[]; source: string }> = {};

      for (const ticker of tickers) {
        try {
          const tsCode = normalizeTicker(ticker);
          const daily = await callTushare(
            "daily",
            { ts_code: tsCode, start_date: startStr, end_date: endDate },
            "trade_date,open,high,low,close,vol"
          );
          const items = daily.data!.items
            .map((item: any[]) => ({
              date: String(item[0]),
              open: Number(item[1]) || 0,
              high: Number(item[2]) || 0,
              low: Number(item[3]) || 0,
              close: Number(item[4]) || 0,
              volume: Number(item[5]) || 0,
            }))
            .sort((a: any, b: any) => a.date.localeCompare(b.date));

          result[normalizeTicker(ticker)] = {
            dates: items.map((i) => i.date),
            opens: items.map((i) => i.open),
            highs: items.map((i) => i.high),
            lows: items.map((i) => i.low),
            closes: items.map((i) => i.close),
            volumes: items.map((i) => i.volume),
            source: "tushare",
          };
        } catch (e: any) {
          console.error(`[getDailyHistory] ${ticker} 失败:`, e.message);
        }
      }

      return result;
    }),

});
