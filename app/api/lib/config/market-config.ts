/**
 * 市场情绪数据相关配置
 *
 * 把 stock.ts 中的硬编码焦点概念、美股映射龙头、市场综合分映射表、
 * 缓存 TTL、超时时间等抽取到这里。
 */

export interface MarketScoreRule {
  /** 涨停家数严格大于此值 */
  limitUpGt?: number;
  /** 涨停家数小于此值 */
  limitUpLt?: number;
  /** 跌停家数严格大于此值 */
  limitDownGt?: number;
  /** 跌停家数小于此值 */
  limitDownLt?: number;
  score: number;
}

export interface UsConceptLeader {
  symbol: string;
  label: string;
  name: string;
}

export interface MarketConfig {
  /** 市场情绪缓存 TTL（毫秒） */
  marketSentimentTTL: number;
  /** Tushare API 调用超时（毫秒） */
  tushareTimeoutMs: number;
  /** 新浪港股/美股行情超时（毫秒） */
  sinaTimeoutMs: number;
  /** 默认焦点概念关键词（逗号分隔） */
  defaultFocusSectorKeywords: string;
  /** 美股映射龙头列表 */
  usConceptLeaders: UsConceptLeader[];
  /** 市场综合分映射规则（按顺序匹配） */
  marketScoreRules: MarketScoreRule[];
  /** 无规则匹配时的默认市场综合分 */
  defaultMarketScore: number;
}

export const DEFAULT_MARKET_CONFIG: MarketConfig = {
  marketSentimentTTL: 5 * 60 * 1000,
  tushareTimeoutMs: 5000,
  sinaTimeoutMs: 8000,
  defaultFocusSectorKeywords:
    "AI,CPO,光模块,算力,光通信,光刻,液冷,铜缆,芯片,半导体,存储,封测,PCB,服务器,通信",
  usConceptLeaders: [
    // AI / 算力 / 半导体
    { symbol: "nvda", label: "AI算力芯片", name: "英伟达" },
    { symbol: "amd", label: "AI算力芯片", name: "AMD" },
    { symbol: "smci", label: "AI服务器", name: "超微电脑" },
    { symbol: "avgo", label: "AI芯片/通信", name: "博通" },
    { symbol: "arm", label: "芯片IP", name: "ARM" },
    { symbol: "mu", label: "存储芯片", name: "美光科技" },
    { symbol: "tsm", label: "晶圆代工", name: "台积电" },
    { symbol: "pltr", label: "AI软件/大数据", name: "Palantir" },
    // 新能源车 / 锂矿
    { symbol: "tsla", label: "新能源车", name: "特斯拉" },
    { symbol: "alb", label: "锂矿/锂电", name: "雅保化工" },
    { symbol: "sgml", label: "锂矿/锂电", name: "Sigma Lithium" },
  ],
  marketScoreRules: [
    // 极端强势：涨停极多且跌停极少
    { limitUpGt: 100, limitDownLt: 10, score: 85 },
    // 强势：涨停较多且跌停少
    { limitUpGt: 50, limitDownLt: 20, score: 70 },
    // 偏强：涨停/上涨家数明显占优
    { limitUpGt: 20, limitDownLt: 30, score: 60 },
    // 高涨停 + 中等跌停（如 60/30 的真实行情）
    { limitUpGt: 50, limitDownLt: 50, score: 55 },
    // 低涨停/上涨 + 跌停极少
    { limitUpGt: 0, limitDownLt: 10, score: 55 },
    // 中性偏多：涨跌家数均 moderate
    { limitUpGt: 20, limitDownLt: 50, score: 50 },
    // 中性平衡：涨跌家数都在 10~50 之间
    { limitUpGt: 10, limitDownGt: 10, limitUpLt: 50, limitDownLt: 50, score: 45 },
    // 低跌停 + 涨停极少
    { limitDownGt: 0, limitUpLt: 10, score: 45 },
    // 偏弱：跌停较多
    { limitDownGt: 20, limitUpLt: 50, score: 30 },
    // 弱势：跌停很多且涨停少
    { limitDownGt: 50, limitUpLt: 20, score: 20 },
    // 极端弱势：跌停极多且涨停极少
    { limitDownGt: 100, limitUpLt: 10, score: 10 },
  ],
  // 无规则匹配时的默认市场综合分（避免在正常但温和的交易日返回 null）
  defaultMarketScore: 50,
};

let configuredMarketConfig: MarketConfig = DEFAULT_MARKET_CONFIG;

export function setMarketConfig(config: MarketConfig): void {
  configuredMarketConfig = config;
}

export function getMarketConfig(): MarketConfig {
  return configuredMarketConfig;
}
