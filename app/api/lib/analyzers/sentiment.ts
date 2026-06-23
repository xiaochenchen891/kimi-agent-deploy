/**
 * 市场情绪面分析器
 * 综合新闻、公告、板块热度、涨跌停情绪、美股映射等计算情绪评分。
 */

import { getSentimentConfig } from "../config/sentiment-config";

export interface NewsItem {
  title: string;
  content?: string;
}

export interface MarketContext {
  topGainers?: Array<{ name: string; pctChg: number; code?: string }>;
  topLosers?: Array<{ name: string; pctChg: number; code?: string }>;
  focusSectors?: Array<{ name: string; pctChg: number; rank?: number }>;
  stockSectorContext?: { name: string; pctChg: number; rankByPct?: number; position?: string } | null;
  limitUpStats?: { total: number; first: number; second: number; third: number; fourth: number; fifth: number; ultra: number } | null;
  ultraLimitUpList?: Array<{ name: string; boards: number; concepts: string[] }>;
  usStockConcepts?: Array<{ name: string; changePct: number; label?: string }>;
  /** 上涨/下跌家数比 */
  upDownRatio?: number;
  /** 昨日涨停股今日平均收益率（%） */
  yesterdayLimitUpReturn?: number;
  /** 昨日涨停股样本数量 */
  yesterdayLimitUpCount?: number;
  /** 主线板块统计 */
  mainlineSectorStats?: {
    avgPctChg: number;
    top10Count: number;
    consecutiveDays: number;
  };
  /** 大盘研判综合得分（-100 ~ +100） */
  compositeScore?: number;
  /** 大盘研判信号标签 */
  compositeSignal?: string;
}

export interface SentimentInput {
  ticker: string;
  name?: string;
  sector?: string;
  marketContext?: MarketContext;
  announcements?: NewsItem[];
  majorNews?: NewsItem[];
  hotNews?: NewsItem[];
  topicNews?: NewsItem[];
  /** 论坛舆情（雪球/同花顺/股吧等） */
  forumPosts?: NewsItem[];
}

export interface SentimentAnalysis {
  score: number;        // 0-100，越高情绪越偏多
  evidence: string[];
}

export function countSentiment(text: string): { bull: number; bear: number } {
  const config = getSentimentConfig();
  const normalized = text.toLowerCase();
  let bull = 0;
  let bear = 0;
  for (const w of config.lexicon.bullish) {
    if (normalized.includes(w)) bull++;
  }
  for (const w of config.lexicon.bearish) {
    if (normalized.includes(w)) bear++;
  }
  return { bull, bear };
}

function analyzeNews(headline: string, items: NewsItem[] | undefined): { score: number; evidence: string[] } {
  if (!items || items.length === 0) return { score: 0, evidence: [] };
  const config = getSentimentConfig();
  let net = 0;
  let bullCount = 0;
  let bearCount = 0;
  for (const item of items.slice(0, config.thresholds.newsMaxItems)) {
    const text = `${item.title} ${item.content ?? ""}`;
    const { bull, bear } = countSentiment(text);
    net += bull - bear;
    bullCount += bull;
    bearCount += bear;
  }
  const evidence: string[] = [];
  let score = 0;
  if (net > config.thresholds.newsNetScore) {
    score = config.scores.newsBullish;
    evidence.push(`${headline} 利好情绪占优（+${bullCount}/-${bearCount}）`);
  } else if (net < -config.thresholds.newsNetScore) {
    score = config.scores.newsBearish;
    evidence.push(`${headline} 利空情绪占优（+${bullCount}/-${bearCount}）`);
  } else {
    evidence.push(`${headline} 情绪中性（+${bullCount}/-${bearCount}）`);
  }
  return { score, evidence };
}

export function analyzeSentiment(input: SentimentInput): SentimentAnalysis {
  if (!input.marketContext) {
    throw new Error("缺少市场情绪数据");
  }

  const config = getSentimentConfig();
  const evidence: string[] = [];
  let score = 50; // baseline-neutral: 市场情绪维度中性基准，后续按多空信号加减分

  const ctx = input.marketContext;

  // 0. 大盘研判综合信号
  if (
    ctx?.compositeScore !== undefined &&
    Math.abs(ctx.compositeScore) >= config.thresholds.compositeScoreThreshold
  ) {
    const impact = Math.round(
      (ctx.compositeScore / 100) * config.scores.compositeMaxImpact,
    );
    score += impact;
    evidence.push(
      `大盘研判综合得分 ${ctx.compositeScore}（${ctx.compositeSignal || "未知"}），情绪面${impact > 0 ? "加分" : "减分"}${Math.abs(impact)}`,
    );
  }

  // 1. 个股所在板块表现
  if (ctx?.stockSectorContext) {
    const sc = ctx.stockSectorContext;
    const threshold = config.thresholds.sectorPctChg;
    if (sc.pctChg > threshold) {
      score += config.scores.sectorBullish;
      evidence.push(`所属板块「${sc.name}」今日涨 ${sc.pctChg.toFixed(2)}%，情绪热烈`);
    } else if (sc.pctChg < -threshold) {
      score += config.scores.sectorBearish;
      evidence.push(`所属板块「${sc.name}」今日跌 ${Math.abs(sc.pctChg).toFixed(2)}%，情绪低迷`);
    } else {
      evidence.push(`所属板块「${sc.name}」今日涨 ${sc.pctChg.toFixed(2)}%，情绪平稳`);
    }
  }

  // 2. 焦点概念/行业热度
  if (ctx?.focusSectors && ctx.focusSectors.length > 0) {
    const hot = ctx.focusSectors.slice(0, config.thresholds.focusSectorTopN);
    const avg = hot.reduce((s, x) => s + x.pctChg, 0) / hot.length;
    const threshold = config.thresholds.sectorPctChg;
    if (avg > threshold) {
      score += config.scores.focusBullish;
      evidence.push(`焦点概念平均涨 ${avg.toFixed(2)}%，题材情绪偏暖`);
    } else if (avg < -threshold) {
      score += config.scores.focusBearish;
      evidence.push(`焦点概念平均跌 ${Math.abs(avg).toFixed(2)}%，题材情绪偏冷`);
    }
  }

  // 3. 涨跌停情绪
  if (ctx?.limitUpStats) {
    const s = ctx.limitUpStats;
    if (s.total > config.thresholds.limitUpHot) {
      score += config.scores.limitUpHot;
      evidence.push(`涨停家数 ${s.total} 家，短线情绪活跃`);
    } else if (s.total < config.thresholds.limitUpCold) {
      score += config.scores.limitUpCold;
      evidence.push(`涨停家数仅 ${s.total} 家，短线情绪谨慎`);
    }
    if (s.ultra >= config.thresholds.ultraLimitUpHot) {
      score += config.scores.ultraLimitUpHot;
      evidence.push(`高位连板股 ${s.ultra} 只以上，风险偏好较高`);
    }
  }

  // 4. 美股映射
  if (ctx?.usStockConcepts && ctx.usStockConcepts.length > 0) {
    const related = ctx.usStockConcepts.slice(0, config.thresholds.usConceptTopN);
    const avg = related.reduce((s, x) => s + x.changePct, 0) / related.length;
    const threshold = config.thresholds.usConceptPctChg;
    if (avg > threshold) {
      score += config.scores.usConceptBullish;
      evidence.push(`隔夜美股映射龙头平均涨 ${avg.toFixed(2)}%，外围情绪偏多`);
    } else if (avg < -threshold) {
      score += config.scores.usConceptBearish;
      evidence.push(`隔夜美股映射龙头平均跌 ${Math.abs(avg).toFixed(2)}%，外围情绪偏空`);
    }
  }

  // 5. 涨跌家数比（市场整体情绪）
  if (ctx?.upDownRatio !== undefined) {
    const ratio = ctx.upDownRatio;
    if (ratio > config.thresholds.upDownRatioHot) {
      score += config.scores.upDownRatioBullish;
      evidence.push(`上涨/下跌家数比 ${ratio.toFixed(2)}，市场情绪高涨`);
    } else if (ratio < config.thresholds.upDownRatioCold) {
      score += config.scores.upDownRatioBearish;
      evidence.push(`上涨/下跌家数比 ${ratio.toFixed(2)}，市场情绪低迷`);
    }
  }

  // 6. 昨日涨停股今日收益（赚钱效应）
  if (
    ctx?.yesterdayLimitUpReturn !== undefined &&
    ctx.yesterdayLimitUpCount !== undefined &&
    ctx.yesterdayLimitUpCount >= config.thresholds.yesterdayLimitUpMinCount
  ) {
    const ret = ctx.yesterdayLimitUpReturn;
    if (ret > config.thresholds.yesterdayLimitUpReturnHot) {
      score += config.scores.yesterdayLimitUpReturnBullish;
      evidence.push(`昨日涨停股今日平均涨 ${ret.toFixed(2)}%，打板赚钱效应强`);
    } else if (ret < config.thresholds.yesterdayLimitUpReturnCold) {
      score += config.scores.yesterdayLimitUpReturnBearish;
      evidence.push(`昨日涨停股今日平均跌 ${Math.abs(ret).toFixed(2)}%，短线接力情绪差`);
    }
  }

  // 7. 主线板块强度（AI 硬件/算力主线持续性）
  if (ctx?.mainlineSectorStats) {
    const stats = ctx.mainlineSectorStats;
    const hotAvg = stats.avgPctChg > config.thresholds.mainlineAvgHot;
    const hotTop10 = stats.top10Count >= config.thresholds.mainlineTop10CountHot;
    if (hotAvg && hotTop10) {
      score += config.scores.mainlineStrong;
      evidence.push(`主线板块（AI/算力/芯片等）平均涨 ${stats.avgPctChg.toFixed(2)}%，前 10 占 ${stats.top10Count} 席，主线强势`);
    } else if (stats.avgPctChg < config.thresholds.mainlineAvgCold || stats.top10Count === 0) {
      score += config.scores.mainlineWeak;
      evidence.push(`主线板块表现乏力，平均涨 ${stats.avgPctChg.toFixed(2)}%，前 10 仅占 ${stats.top10Count} 席`);
    }
  }

  // 8. 新闻/公告情感
  const ann = analyzeNews("公司公告", input.announcements);
  score += ann.score;
  evidence.push(...ann.evidence);

  const major = analyzeNews("重大新闻", input.majorNews);
  score += major.score;
  evidence.push(...major.evidence);

  const hot = analyzeNews("市场热帖", input.hotNews);
  score += hot.score;
  evidence.push(...hot.evidence);

  const topic = analyzeNews("话题新闻", input.topicNews);
  score += topic.score;
  evidence.push(...topic.evidence);

  // 9. 论坛舆情（雪球/同花顺/股吧等热门讨论）
  const forum = analyzeForumSentiment(input.forumPosts);
  score += forum.score;
  evidence.push(...forum.evidence);

  return {
    score: Math.max(5, Math.min(95, Math.round(score))),
    evidence,
  };
}

function analyzeForumSentiment(items: NewsItem[] | undefined): { score: number; evidence: string[] } {
  if (!items || items.length === 0) return { score: 0, evidence: [] };
  const config = getSentimentConfig();
  let net = 0;
  let bullCount = 0;
  let bearCount = 0;
  for (const item of items.slice(0, config.thresholds.forumMaxItems)) {
    const text = `${item.title} ${item.content ?? ""}`;
    const { bull, bear } = countSentiment(text);
    net += bull - bear;
    bullCount += bull;
    bearCount += bear;
  }
  const evidence: string[] = [];
  let score = 0;
  if (net > config.thresholds.forumNetScore) {
    score = config.scores.forumBullish;
    evidence.push(`论坛舆情（雪球/同花顺/股吧）利好情绪占优（+${bullCount}/-${bearCount}）`);
  } else if (net < -config.thresholds.forumNetScore) {
    score = config.scores.forumBearish;
    evidence.push(`论坛舆情（雪球/同花顺/股吧）利空情绪占优（+${bullCount}/-${bearCount}）`);
  } else {
    evidence.push(`论坛舆情（雪球/同花顺/股吧）情绪中性（+${bullCount}/-${bearCount}）`);
  }
  return { score, evidence };
}
