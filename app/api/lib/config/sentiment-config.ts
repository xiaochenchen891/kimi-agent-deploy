/**
 * 情绪面分析配置
 *
 * 把 sentiment.ts 中的硬编码词典、阈值、分数抽取到这里，便于后续：
 * - 热更新词库/阈值
 * - A/B 测试不同参数
 * - 多市场/多语言扩展
 *
 * 注意：默认值与改造前硬编码行为保持一致，修改前请补充回归测试。
 */

export interface SentimentThresholds {
  /** 新闻情感净得分阈值，绝对值超过此值才判定为利好/利空占优 */
  newsNetScore: number;
  /** 新闻条数上限 */
  newsMaxItems: number;
  /** 论坛舆情净得分阈值 */
  forumNetScore: number;
  /** 论坛舆情条数上限 */
  forumMaxItems: number;
  /** 板块/焦点概念涨跌幅阈值（%） */
  sectorPctChg: number;
  /** 美股映射涨跌幅阈值（%） */
  usConceptPctChg: number;
  /** 涨停家数偏多阈值 */
  limitUpHot: number;
  /** 涨停家数偏冷阈值 */
  limitUpCold: number;
  /** 高位连板股偏多阈值 */
  ultraLimitUpHot: number;
  /** 焦点概念取前 N 条计算平均 */
  focusSectorTopN: number;
  /** 美股映射取前 N 条计算平均 */
  usConceptTopN: number;
  /** 上涨/下跌家数比偏多阈值 */
  upDownRatioHot: number;
  /** 上涨/下跌家数比偏冷阈值 */
  upDownRatioCold: number;
  /** 昨日涨停股今日平均收益偏多阈值（%） */
  yesterdayLimitUpReturnHot: number;
  /** 昨日涨停股今日平均收益偏冷阈值（%） */
  yesterdayLimitUpReturnCold: number;
  /** 昨日涨停股样本最小数量 */
  yesterdayLimitUpMinCount: number;
  /** 主线板块平均涨幅偏多阈值（%） */
  mainlineAvgHot: number;
  /** 主线板块平均涨幅偏冷阈值（%） */
  mainlineAvgCold: number;
  /** 涨幅前 10 中主线板块数量偏多阈值 */
  mainlineTop10CountHot: number;
  /** 大盘研判综合得分生效阈值（绝对值），超过才调整情绪面 */
  compositeScoreThreshold: number;
}

export interface SentimentScores {
  newsBullish: number;
  newsBearish: number;
  forumBullish: number;
  forumBearish: number;
  sectorBullish: number;
  sectorBearish: number;
  focusBullish: number;
  focusBearish: number;
  limitUpHot: number;
  limitUpCold: number;
  ultraLimitUpHot: number;
  usConceptBullish: number;
  usConceptBearish: number;
  upDownRatioBullish: number;
  upDownRatioBearish: number;
  yesterdayLimitUpReturnBullish: number;
  yesterdayLimitUpReturnBearish: number;
  mainlineStrong: number;
  mainlineWeak: number;
  /** 大盘研判对情绪面的最大单边影响（分） */
  compositeMaxImpact: number;
}

export interface MessageFilters {
  /** 消息最大保留天数（默认 7 天） */
  maxAgeDays: number;
  /** 判定为 spam/广告/低质的关键词 */
  spamKeywords: string[];
  /** 标题最小有效长度 */
  minTitleLength: number;
  /** 自选股聚合消息最大条数 */
  watchlistNewsMaxItems: number;
  /** 标题相似度去重阈值（0~1） */
  dedupSimilarityThreshold: number;
}

export interface SentimentConfig {
  lexicon: {
    bullish: string[];
    bearish: string[];
  };
  thresholds: SentimentThresholds;
  scores: SentimentScores;
  messageFilters: MessageFilters;
}

export const DEFAULT_SENTIMENT_CONFIG: SentimentConfig = {
  lexicon: {
    bullish: [
      "涨",
      "升",
      "突破",
      "利好",
      "增长",
      "盈利",
      "超预期",
      "回购",
      "增持",
      "订单",
      "获批",
      "扩张",
      "创新",
      "领先",
      "景气",
      "复苏",
      "放量",
      "涨停",
      "强势",
    ],
    bearish: [
      "跌",
      "降",
      "跌破",
      "利空",
      "下滑",
      "亏损",
      "不及预期",
      "减持",
      "套现",
      "退市",
      "监管",
      "调查",
      "诉讼",
      "爆雷",
      "衰退",
      "缩量",
      "跌停",
      "弱势",
      "回调",
    ],
  },
  thresholds: {
    newsNetScore: 2,
    newsMaxItems: 20,
    forumNetScore: 1,
    forumMaxItems: 20,
    sectorPctChg: 2,
    usConceptPctChg: 3,
    limitUpHot: 50,
    limitUpCold: 20,
    ultraLimitUpHot: 3,
    focusSectorTopN: 5,
    usConceptTopN: 3,
    upDownRatioHot: 2.5,
    upDownRatioCold: 0.4,
    yesterdayLimitUpReturnHot: 3,
    yesterdayLimitUpReturnCold: -2,
    yesterdayLimitUpMinCount: 5,
    mainlineAvgHot: 2,
    mainlineAvgCold: 0,
    mainlineTop10CountHot: 4,
    compositeScoreThreshold: 30,
  },
  scores: {
    newsBullish: 10,
    newsBearish: -10,
    forumBullish: 8,
    forumBearish: -8,
    sectorBullish: 8,
    sectorBearish: -8,
    focusBullish: 5,
    focusBearish: -5,
    limitUpHot: 5,
    limitUpCold: -5,
    ultraLimitUpHot: 3,
    usConceptBullish: 4,
    usConceptBearish: -4,
    upDownRatioBullish: 6,
    upDownRatioBearish: -6,
    yesterdayLimitUpReturnBullish: 6,
    yesterdayLimitUpReturnBearish: -6,
    mainlineStrong: 5,
    mainlineWeak: -3,
    compositeMaxImpact: 10,
  },
  messageFilters: {
    maxAgeDays: 7,
    spamKeywords: [
      "加群",
      "荐股",
      "老师",
      "微信",
      "qq",
      "二维码",
      "涨停敢死队",
      "跟庄",
      "稳赚",
      "包赚",
      "内幕",
      "代操",
      "配资",
      "开户",
      "送牛股",
      "免费领取",
      "点击领取",
      "VIP",
      "vip",
    ],
    minTitleLength: 5,
    watchlistNewsMaxItems: 30,
    dedupSimilarityThreshold: 0.85,
  },
};

let configuredSentimentConfig: SentimentConfig = DEFAULT_SENTIMENT_CONFIG;

export function setSentimentConfig(config: SentimentConfig): void {
  configuredSentimentConfig = config;
}

export function getSentimentConfig(): SentimentConfig {
  return configuredSentimentConfig;
}
