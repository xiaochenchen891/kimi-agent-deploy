/**
 * 论坛/社交媒体舆情抓取
 *
 * 覆盖：东方财富股吧（稳定可用）、雪球（API 常被 WAF，已预留 Cookie 扩展）、
 *       同花顺（页面多为 JS 渲染，做基础 HTML 解析兜底）。
 *
 * 每条帖子都会用情绪词库打上利好/利空/中性标签，供前端展示并纳入情绪面评分。
 */

import iconv from "iconv-lite";
import { getDataSourceConfig } from "./config/data-source-config";
import { countSentiment } from "./analyzers/sentiment";
import { callTushare } from "./tushare";
import { getSentimentConfig } from "./config/sentiment-config";

export type ForumPostSentiment = "bullish" | "bearish" | "neutral";

export interface ForumPost {
  source: string;
  title: string;
  hot?: string;
  url?: string;
  time?: string;
  sentiment: ForumPostSentiment;
  bull: number;
  bear: number;
  isInWatchlist?: boolean;
}

export type SourceStatus = "ok" | "error";

export interface ForumPostsResult {
  posts: ForumPost[];
  status: SourceStatus;
}

export function judgeForumPost(title: string): { sentiment: ForumPostSentiment; bull: number; bear: number } {
  const { bull, bear } = countSentiment(title);
  let sentiment: ForumPostSentiment = "neutral";
  if (bull > bear) sentiment = "bullish";
  else if (bear > bull) sentiment = "bearish";
  return { sentiment, bull, bear };
}

// ============================================================
// 消息有效性过滤工具
// ============================================================

/** 高可信度来源：标题不一定包含股票名，但内容本身就与个股强相关 */
const HIGH_CREDIBILITY_SOURCES = new Set(["东财研报", "机构调研", "龙虎榜"]);

/** 尝试解析帖子时间，支持 ISO、YYYY-MM-DD、YYYYMMDD、MM-DD 等常见格式 */
export function parsePostTime(time?: string): Date | undefined {
  if (!time) return undefined;
  const raw = String(time).trim();
  if (!raw) return undefined;

  // ISO / 标准日期时间
  const iso = new Date(raw);
  if (!Number.isNaN(iso.getTime())) return iso;

  // YYYYMMDD
  if (/^\d{8}$/.test(raw)) {
    const y = raw.slice(0, 4);
    const m = raw.slice(4, 6);
    const d = raw.slice(6, 8);
    const parsed = new Date(`${y}-${m}-${d}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  // YYYY-MM-DD 或 YYYY/MM/DD（可能带时间）
  const dateMatch = raw.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (dateMatch) {
    const [, y, m, d] = dateMatch;
    const timeMatch = raw.match(/(\d{1,2}):(\d{2})/);
    const timeStr = timeMatch ? `T${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}:00` : "T00:00:00";
    const parsed = new Date(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}${timeStr}`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  // MM-DD（补当前年）
  const shortMatch = raw.match(/(\d{1,2})-(\d{1,2})/);
  if (shortMatch) {
    const year = new Date().getFullYear();
    const parsed = new Date(`${year}-${shortMatch[1].padStart(2, "0")}-${shortMatch[2].padStart(2, "0")}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  return undefined;
}

/** 只保留近 N 天内的消息 */
export function filterByRecency(posts: ForumPost[], days?: number): ForumPost[] {
  const cfg = getSentimentConfig().messageFilters;
  const maxAgeDays = days ?? cfg.maxAgeDays;
  const cutoff = new Date(Date.now() - maxAgeDays * 86400000);
  cutoff.setHours(0, 0, 0, 0);
  return posts.filter((p) => {
    const t = parsePostTime(p.time);
    if (!t) return true; // 无法解析时间的不轻易丢弃，交给前端提示
    return t.getTime() >= cutoff.getTime();
  });
}

/** 过滤 spam / 广告 / 低质量标题 */
export function filterSpamPosts(posts: ForumPost[]): ForumPost[] {
  const cfg = getSentimentConfig().messageFilters;
  const spamPattern = new RegExp(cfg.spamKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  return posts.filter((p) => {
    if (!p.title || p.title.length < cfg.minTitleLength) return false;
    return !spamPattern.test(p.title);
  });
}

/** 过滤与指定股票明显无关的 UGC 帖子；高可信度来源跳过 */
export function filterRelevantPosts(posts: ForumPost[], name: string, tsCode: string): ForumPost[] {
  if (!name && !tsCode) return posts;
  const code = tsCode ? tsCode.split(".")[0] : "";
  const names: string[] = [];
  if (name) names.push(name);
  if (tsCode) names.push(tsCode);
  if (code) names.push(code);
  const patterns = names
    .filter(Boolean)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .filter((n) => n.length >= 2);
  if (patterns.length === 0) return posts;
  const relevanceRegex = new RegExp(patterns.join("|"), "i");
  return posts.filter((p) => {
    if (HIGH_CREDIBILITY_SOURCES.has(p.source)) return true;
    return relevanceRegex.test(p.title);
  });
}

/** 归一化标题，用于去重 */
function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, "")
    .slice(0, 60);
}

/** 计算两个字符串的 Levenshtein 相似度（0~1） */
function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const matrix: number[][] = Array(a.length + 1)
    .fill(null)
    .map(() => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  const dist = matrix[a.length][b.length];
  return 1 - dist / Math.max(a.length, b.length);
}

/** 按标题相似度去重，保留来源优先级高或时间新的条目 */
export function deduplicatePosts(posts: ForumPost[]): ForumPost[] {
  const cfg = getSentimentConfig().messageFilters;
  const threshold = cfg.dedupSimilarityThreshold;
  const result: ForumPost[] = [];
  for (const p of posts) {
    const norm = normalizeTitle(p.title);
    if (!norm) continue;
    const dupIndex = result.findIndex((r) => {
      const rNorm = normalizeTitle(r.title);
      if (!rNorm) return false;
      const sim = levenshteinSimilarity(norm, rNorm);
      return sim >= threshold;
    });
    if (dupIndex === -1) {
      result.push(p);
      continue;
    }
    const existing = result[dupIndex];
    const existingPrio = SOURCE_PRIORITY[existing.source] || 0;
    const newPrio = SOURCE_PRIORITY[p.source] || 0;
    const existingTime = parsePostTime(existing.time)?.getTime() || 0;
    const newTime = parsePostTime(p.time)?.getTime() || 0;
    if (newPrio > existingPrio || (newPrio === existingPrio && newTime > existingTime)) {
      result[dupIndex] = p;
    }
  }
  return result;
}

/** 综合过滤入口：时效 + 质量 + 相关性 + 去重 */
export function filterValidForumPosts(posts: ForumPost[], name: string, tsCode: string): ForumPost[] {
  return deduplicatePosts(filterRelevantPosts(filterSpamPosts(filterByRecency(posts)), name, tsCode));
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

// 东方财富股吧热帖（按阅读 + 评论排序）
async function fetchEastmoneyGubaPosts(tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().eastmoney;
  const stockCode = tsCode.split(".")[0] || "";
  if (!stockCode) return { posts: [], status: "ok" };
  try {
    const res = await fetchWithTimeout(
      cfg.gubaListUrl(stockCode),
      { headers: { "User-Agent": cfg.userAgent, Referer: "https://guba.eastmoney.com/" } },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const text = await res.text();
    const m = text.match(/var article_list=({.*?});/s);
    if (!m) return { posts: [], status: "error" };
    const json = JSON.parse(m[1]);
    const postsRaw = (json.re || []).map((p: any) => ({
      title: String(p.post_title || ""),
      author: String(p.user_nickname || ""),
      time: String(p.post_publish_time || ""),
      clicks: Number(p.post_click_count) || 0,
      comments: Number(p.post_comment_count) || 0,
      id: String(p.post_id || ""),
      barCode: String(p.stockbar_code || ""),
    }));
    postsRaw.sort((a: any, b: any) => b.clicks + b.comments * 10 - (a.clicks + a.comments * 10));
    const posts = postsRaw.slice(0, 5).map((p: any) => {
      const judge = judgeForumPost(p.title);
      return {
        source: "东财股吧",
        title: p.title.slice(0, 80),
        hot: `${p.author || "股友"} · 阅${p.clicks} 评${p.comments}`,
        url: p.id && p.barCode ? cfg.gubaNewsUrl(p.id, p.barCode) : "",
        time: p.time,
        ...judge,
      };
    });
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum eastmoney] ${tsCode} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

// 东方财富研报评级
async function fetchEastmoneyReports(tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().eastmoney;
  const code = tsCode.split(".")[0] || "";
  if (!code) return { posts: [], status: "ok" };
  const end = new Date();
  const begin = new Date(end.getTime() - 365 * 86400000);
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  try {
    const res = await fetchWithTimeout(
      cfg.reportListUrl(code, fmt(begin), fmt(end), 5),
      { headers: { "User-Agent": cfg.userAgent, Referer: "https://data.eastmoney.com/" } },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const json = (await res.json()) as any;
    const items = json?.data || [];
    const posts = items.slice(0, 5).map((item: any) => {
      const title = `【${item.orgSName || "券商"}】${String(item.title || "").replace(/<[^>]+>/g, "")}`;
      const rating = String(item.emRatingName || "");
      let sentiment: ForumPostSentiment = "neutral";
      let bull = 0;
      let bear = 0;
      if (/买入|增持|强烈推荐|推荐|优于大市|增持评级|买入评级/.test(rating)) {
        sentiment = "bullish";
        bull = 1;
      } else if (/减持|卖出|回避|中性/.test(rating)) {
        sentiment = rating.includes("中性") ? "neutral" : "bearish";
        bear = rating.includes("中性") ? 0 : 1;
      } else {
        const judge = judgeForumPost(title);
        sentiment = judge.sentiment;
        bull = judge.bull;
        bear = judge.bear;
      }
      return {
        source: "东财研报",
        title: title.slice(0, 100),
        hot: `${rating || "研报"} · ${item.publishDate ? String(item.publishDate).slice(0, 10) : ""}`,
        url: item.infoCode ? cfg.reportArticleUrl(String(item.infoCode)) : "",
        time: item.publishDate ? String(item.publishDate).slice(0, 10) : undefined,
        sentiment,
        bull,
        bear,
      };
    });
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum eastmoney report] ${tsCode} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

// 机构调研（东方财富 RPT_ORG_SURVEY）
async function fetchOrgSurveys(tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().eastmoney;
  const code = tsCode.split(".")[0] || "";
  if (!code) return { posts: [], status: "ok" };
  try {
    const res = await fetchWithTimeout(
      cfg.orgSurveyUrl(code, 3),
      { headers: { "User-Agent": cfg.userAgent, Referer: "https://data.eastmoney.com/" } },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const json = (await res.json()) as any;
    const items = json?.result?.data || [];
    const posts = items.slice(0, 3).map((item: any) => {
      const receiveObj = String(item.RECEIVE_OBJECT || "投资者").slice(0, 30);
      const way = String(item.RECEIVE_WAY_EXPLAIN || "调研").slice(0, 40);
      const title = `【机构调研】${receiveObj}：${way}`;
      const content = String(item.CONTENT || "").slice(0, 300);
      const judge = judgeForumPost(`${title} ${content}`);
      return {
        source: "机构调研",
        title: title.slice(0, 100),
        hot: `${item.RECEIVE_TIME_EXPLAIN || ""} · ${item.SUM || 1}家机构`,
        url: item.URL ? cfg.noticeDetailUrl(code, String(item.URL)) : "",
        time: item.NOTICE_DATE ? String(item.NOTICE_DATE).slice(0, 10) : undefined,
        ...judge,
      };
    });
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum org survey] ${tsCode} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

// 龙虎榜（Tushare top_list + top_inst）
async function getRecentTradeDates(count: number): Promise<string[]> {
  const end = new Date();
  const begin = new Date(end.getTime() - count * 86400000);
  const fmt = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  try {
    const j = await callTushare("trade_cal", { exchange: "SSE", start_date: fmt(begin), end_date: fmt(end), is_open: "1" }, "cal_date,is_open");
    return (j.data?.items || []).map((i: any[]) => String(i[0])).sort((a: string, b: string) => b.localeCompare(a));
  } catch {
    const dates: string[] = [];
    const d = new Date();
    while (dates.length < count) {
      const dw = d.getDay();
      if (dw >= 1 && dw <= 5) dates.push(fmt(d));
      d.setDate(d.getDate() - 1);
    }
    return dates;
  }
}

async function fetchDragonList(tsCode: string): Promise<ForumPostsResult> {
  const dates = await getRecentTradeDates(15);
  let hasError = false;
  for (const date of dates) {
    try {
      const listRes = await callTushare("top_list", { trade_date: date }, "");
      const listItems = (listRes.data?.items || []).filter((row: any[]) => row[0] === tsCode);
      if (listItems.length === 0) continue;
      const reason = String(listItems[0][6] || "");
      const instRes = await callTushare("top_inst", { trade_date: date }, "");
      const instItems = (instRes.data?.items || []).filter((row: any[]) => row[1] === tsCode);
      const netBuy = instItems.reduce((sum: number, row: any[]) => sum + (Number(row[7]) || 0), 0);
      let sentiment: ForumPostSentiment = "neutral";
      let bull = 0;
      let bear = 0;
      if (netBuy > 10000000) {
        sentiment = "bullish";
        bull = 1;
      } else if (netBuy < -10000000) {
        sentiment = "bearish";
        bear = 1;
      } else {
        const judge = judgeForumPost(reason);
        sentiment = judge.sentiment;
        bull = judge.bull;
        bear = judge.bear;
      }
      return {
        posts: [{
          source: "龙虎榜",
          title: `龙虎榜：${reason.slice(0, 60)}`,
          hot: `${date} · 机构净买入 ${(netBuy / 10000).toFixed(0)} 万`,
          url: `https://data.eastmoney.com/stock/lhb/${date}/${tsCode.split(".")[0]}.html`,
          time: date,
          sentiment,
          bull,
          bear,
        }],
        status: "ok",
      };
    } catch (e: any) {
      hasError = true;
      console.warn(`[forum dragon list] ${tsCode} ${date} 失败:`, e.message);
    }
  }
  return { posts: [], status: hasError ? "error" : "ok" };
}

// 雪球讨论搜索（API 容易被 WAF，失败静默返回空，后续可通过 Cookie/代理增强）
async function fetchXueqiuPosts(keyword: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().xueqiu;
  try {
    const res = await fetchWithTimeout(
      cfg.searchUrl(keyword),
      {
        headers: {
          "User-Agent": cfg.userAgent,
          Referer: cfg.referer,
          ...(cfg.cookie ? { Cookie: cfg.cookie } : {}),
        },
      },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const json = (await res.json()) as any;
    const list = json?.data?.list || json?.list || [];
    const posts = list.slice(0, cfg.count).map((item: any) => {
      const title = String(item.title || item.description || "").replace(/<[^>]+>/g, "");
      const id = String(item.id || "");
      const userId = String(item.user_id || "");
      return {
        source: "雪球",
        title: title.slice(0, 80),
        hot: item.user ? `作者 ${item.user.screen_name}` : "热门讨论",
        url: id ? `https://xueqiu.com/${userId || "u"}/${id}` : "",
        time: item.created_at ? new Date(item.created_at).toISOString() : undefined,
        ...judgeForumPost(title),
      };
    });
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum xueqiu] ${keyword} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

// 新浪财经股吧热帖（GB2312 编码，可直接解析帖子列表）
async function fetchSinaGubaPosts(tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().sinaGuba;
  const code = tsCode.split(".")[0] || "";
  if (!code) return { posts: [], status: "ok" };
  try {
    const res = await fetchWithTimeout(
      cfg.listUrl(code),
      { headers: { "User-Agent": cfg.userAgent, Referer: cfg.referer } },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const buf = await res.arrayBuffer();
    const text = iconv.decode(Buffer.from(buf), "gb2312");
    const posts: ForumPost[] = [];
    const re = /<a\s+href="\/\?s=thread&tid=(\d+)&bid=(\d+)"[^>]*>([^<]{6,120})<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && posts.length < cfg.count) {
      const title = m[3].trim();
      if (!title || title.includes("stock_tip") || title.includes("我要为")) continue;
      posts.push({
        source: "新浪股吧",
        title: title.slice(0, 80),
        url: cfg.threadUrl(m[1], m[2]),
        ...judgeForumPost(title),
      });
    }
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum sina guba] ${tsCode} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

// 同花顺个股资讯页（GBK 编码，多为 JS 渲染，这里做基础 HTML 链接解析兜底）
async function fetchTonghuashunPosts(name: string, tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().tonghuashun;
  const code = tsCode.split(".")[0] || "";
  if (!code) return { posts: [], status: "ok" };
  try {
    const res = await fetchWithTimeout(
      cfg.newsUrl(code),
      { headers: { "User-Agent": cfg.userAgent, Referer: cfg.referer } },
      cfg.timeoutMs
    );
    if (!res.ok) return { posts: [], status: "error" };
    const buf = await res.arrayBuffer();
    const text = iconv.decode(Buffer.from(buf), "gbk");
    const posts: ForumPost[] = [];
    const re = /<a[^>]+href="([^"]+)"[^>]*>([^<]{10,120})<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && posts.length < cfg.count) {
      const href = m[1].trim();
      const rawTitle = m[2].trim().replace(/<[^>]+>/g, "");
      if (!rawTitle.includes(name) && !rawTitle.includes(code)) continue;
      const url = href.startsWith("http")
        ? href
        : `https://stockpage.10jqka.com.cn${href.startsWith("/") ? "" : "/"}${href}`;
      posts.push({
        source: "同花顺",
        title: rawTitle.slice(0, 80),
        url,
        ...judgeForumPost(rawTitle),
      });
    }
    return { posts, status: "ok" };
  } catch (e: any) {
    console.warn(`[forum tonghuashun] ${tsCode} 失败:`, e.message);
    return { posts: [], status: "error" };
  }
}

/**
 * 聚合多论坛热门/最新话题。
 * 雪球/同花顺若被反爬则自动降级，东财股吧作为主要稳定来源。
 */
// SearXNG 聚合搜索（雪球/同花顺/韭研公社等），失败静默降级
async function fetchSearxNGPosts(name: string, tsCode: string): Promise<ForumPostsResult> {
  const cfg = getDataSourceConfig().searxng;
  const code = tsCode.split(".")[0] || "";
  const queries = [`${name} 雪球`, `${name} 同花顺`, `${name} 股吧`, `${code} 股票 讨论`];
  let hasError = false;
  const domainSourceMap: Record<string, string> = {
    "xueqiu.com": "雪球",
    "10jqka.com.cn": "同花顺",
    "eastmoney.com": "东财",
    "sina.com.cn": "新浪",
    "jiuyangongshe.com": "韭研公社",
    "cls.cn": "财联社",
  };
  const results: ForumPost[] = [];
  const seen = new Set<string>();
  for (const q of queries) {
    try {
      const res = await fetchWithTimeout(
        cfg.searchUrl(q),
        { headers: { Accept: "application/json" } },
        cfg.timeoutMs
      );
      if (!res.ok) continue;
      const json = (await res.json()) as any;
      for (const r of json?.results || []) {
        const title = String(r.title || "").replace(/<[^>]+>/g, "");
        const url = String(r.url || "");
        if (!title || title.length < 8 || seen.has(url)) continue;
        const host = String((r.parsed_url?.[1] || "")).toLowerCase();
        let source = "";
        for (const [domain, s] of Object.entries(domainSourceMap)) {
          if (host.includes(domain)) {
            source = s;
            break;
          }
        }
        if (!source) continue; // 只保留已知金融站点的结果
        seen.add(url);
        results.push({
          source,
          title: title.slice(0, 80),
          url,
          ...judgeForumPost(title),
        });
        if (results.length >= cfg.count) return { posts: results, status: "ok" };
      }
    } catch (e: any) {
      hasError = true;
      console.warn(`[forum searxng] ${q} 失败:`, e.message);
    }
  }
  return { posts: results, status: hasError ? "error" : "ok" };
}

const SOURCE_PRIORITY: Record<string, number> = {
  "东财研报": 400,
  "机构调研": 300,
  "龙虎榜": 200,
  "东财股吧": 50,
  "新浪股吧": 50,
  "雪球": 40,
  "同花顺": 35,
  "韭研公社": 35,
  "财联社": 35,
};

export interface ForumPostsAggregate {
  posts: ForumPost[];
  sourceStatus: Record<string, SourceStatus>;
}

export async function fetchForumPosts(name: string, tsCode: string): Promise<ForumPostsAggregate> {
  const [eastmoneyGuba, eastmoneyReport, orgSurvey, dragonList, sinaGuba, xueqiu, tonghuashun, searxng] = await Promise.all([
    fetchEastmoneyGubaPosts(tsCode),
    fetchEastmoneyReports(tsCode),
    fetchOrgSurveys(tsCode),
    fetchDragonList(tsCode),
    fetchSinaGubaPosts(tsCode),
    fetchXueqiuPosts(name),
    fetchTonghuashunPosts(name, tsCode),
    fetchSearxNGPosts(name, tsCode),
  ]);
  const merged = [
    ...eastmoneyGuba.posts,
    ...eastmoneyReport.posts,
    ...orgSurvey.posts,
    ...dragonList.posts,
    ...sinaGuba.posts,
    ...xueqiu.posts,
    ...tonghuashun.posts,
    ...searxng.posts,
  ];
  const sourceStatus: Record<string, SourceStatus> = {
    东财股吧: eastmoneyGuba.status,
    东财研报: eastmoneyReport.status,
    机构调研: orgSurvey.status,
    龙虎榜: dragonList.status,
    新浪股吧: sinaGuba.status,
    雪球: xueqiu.status,
    同花顺: tonghuashun.status,
    SearXNG: searxng.status,
  };
  // 综合过滤：时效 + 质量 + 相关性 + 去重
  const filtered = filterValidForumPosts(merged, name, tsCode);
  // 按来源优先级 + 情绪词命中密度排序，高质量/高观点密度优先
  filtered.sort((a, b) => {
    const prioA = (SOURCE_PRIORITY[a.source] || 0) + a.bull + a.bear;
    const prioB = (SOURCE_PRIORITY[b.source] || 0) + b.bull + b.bear;
    return prioB - prioA;
  });
  // 不截断总数：各抓取器内部已限制数量，前端按来源分组展示
  return { posts: filtered, sourceStatus };
}
