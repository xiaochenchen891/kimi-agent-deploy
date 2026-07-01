/**
 * 外部数据源配置
 * 集中管理第三方 API 的 base URL、endpoint 模板、超时、字段映射、fallback 映射等，
 * 避免在业务代码中直接写死 URL 或来源特定常量。
 */

export interface SectorFallbackEntry {
  name: string;
  industry: string;
}

export interface DataSourceConfig {
  tushare: {
    baseUrl: string;
    timeoutMs: number;
  };
  sina: {
    hotNewsUrl: () => string;
    announcementsUrl: (shortCode: string) => string;
    announcementBaseUrl: string;
    usConceptUrl: (symbols: string) => string;
    industryRankingUrl: string;
    referer: string;
    userAgent: string;
    timeoutMs: number;
    hotNewsCount: number;
    announcementCount: number;
  };
  eastmoney: {
    gubaListUrl: (stockCode: string) => string;
    suggestUrl: (input: string, type: number, count: number) => string;
    financeArticleUrl: (code: string) => string;
    gubaNewsUrl: (id: string, barCode?: string) => string;
    futuresPositionCodeUrl: string;
    futuresDailyPositionUrl: (filter: string) => string;
    reportListUrl: (code: string, beginTime: string, endTime: string, pageSize: number) => string;
    reportArticleUrl: (infoCode: string) => string;
    orgSurveyUrl: (code: string, pageSize: number) => string;
    noticeDetailUrl: (code: string, noticeId: string) => string;
    sectorRankingUrl: (fs: string, fid: string, fields: string, pz?: number) => string;
    referer: string;
    userAgent: string;
    timeoutMs: number;
  };
  xueqiu: {
    searchUrl: (keyword: string) => string;
    referer: string;
    userAgent: string;
    timeoutMs: number;
    count: number;
    cookie?: string;
  };
  tonghuashun: {
    newsUrl: (code: string) => string;
    referer: string;
    userAgent: string;
    timeoutMs: number;
    count: number;
  };
  sinaGuba: {
    listUrl: (code: string) => string;
    threadUrl: (tid: string, bid: string) => string;
    referer: string;
    userAgent: string;
    timeoutMs: number;
    count: number;
  };
  searxng: {
    searchUrl: (q: string) => string;
    timeoutMs: number;
    count: number;
  };
  tencent: {
    realtimeUrl: (codes: string) => string;
    referer: string;
    userAgent: string;
  };
  futures: {
    contracts: string[];
    brokerNames: string[];
    requiredContracts: number;
  };
  sectorFallback: Record<string, SectorFallbackEntry>;
  regex: {
    style: RegExp;
    mainlineSector: RegExp;
    excludeConcept: RegExp;
  };
  /** 用于主线板块“成分股重叠”判定的 AI 概念关键词（同花顺概念名称） */
  aiConceptKeywords: string[];
  /** 板块成分股与 AI 概念股集合重叠比例阈值，超过即视为 AI 相关主线 */
  mainlineSectorOverlapThreshold: number;
}

export const DEFAULT_DATA_SOURCE_CONFIG: DataSourceConfig = {
  tushare: {
    baseUrl: "https://api.tushare.pro",
    timeoutMs: 5000,
  },
  sina: {
    hotNewsUrl: () =>
      `https://zhibo.sina.com.cn/api/zhibo/feed?callback=liveCallback&page=1&page_size=20&zhibo_id=152&tag_id=0&dire=2&dpc=1&_=${Date.now()}`,
    announcementsUrl: (shortCode: string) =>
      `https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllBulletin.php?stockid=${shortCode}`,
    announcementBaseUrl: "https://vip.stock.finance.sina.com.cn",
    usConceptUrl: (symbols: string) =>
      `https://hq.sinajs.cn/list=${symbols}`,
    industryRankingUrl: "https://vip.stock.finance.sina.com.cn/q/view/newSinaHy.php",
    referer: "https://finance.sina.com.cn/",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8000,
    hotNewsCount: 15,
    announcementCount: 10,
  },
  eastmoney: {
    gubaListUrl: (stockCode: string) =>
      `https://guba.eastmoney.com/list,${stockCode}.html`,
    suggestUrl: (input: string, type: number, count: number) =>
      `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(input)}&type=${type}&count=${count}`,
    financeArticleUrl: (code: string) =>
      `https://finance.eastmoney.com/a/${code}.html`,
    gubaNewsUrl: (id: string, barCode?: string) =>
      barCode
        ? `https://guba.eastmoney.com/news,${id},${barCode}.html`
        : `https://guba.eastmoney.com/news/${id}.html`,
    futuresPositionCodeUrl:
      "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_FUTU_POSITIONCODE&columns=TRADE_MARKET_CODE,TRADE_CODE,TRADE_TYPE,SECURITY_CODE,IS_MAINCODE&pageNumber=1&pageSize=500&sortColumns=IS_MAINCODE,SECURITY_CODE&sortTypes=1,-1&source=WEB&client=WEB",
    futuresDailyPositionUrl: (filter: string) =>
      `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_FUTU_DAILYPOSITION&columns=ALL&filter=${encodeURIComponent(filter)}&pageNumber=1&pageSize=20&source=WEB&client=WEB`,
    reportListUrl: (code: string, beginTime: string, endTime: string, pageSize: number) =>
      `https://reportapi.eastmoney.com/report/list?industryCode=*&pageNo=1&pageSize=${pageSize}&code=${code}&beginTime=${beginTime}&endTime=${endTime}&qType=0`,
    reportArticleUrl: (infoCode: string) =>
      `https://data.eastmoney.com/report/zw_stock.jshtml?infocode=${infoCode}`,
    orgSurveyUrl: (code: string, pageSize: number) =>
      `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ORG_SURVEY&columns=ALL&filter=(SECURITY_CODE="${code}")&pageNumber=1&pageSize=${pageSize}&sortColumns=NOTICE_DATE&sortTypes=-1`,
    noticeDetailUrl: (code: string, noticeId: string) =>
      `https://data.eastmoney.com/notices/detail/${code}/${noticeId}.html`,
    sectorRankingUrl: (fs: string, fid: string, fields: string, pz = 500) =>
      `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=${pz}&po=1&np=1&fltt=2&invt=2&fid=${fid}&fs=${encodeURIComponent(fs)}&fields=${fields}`,
    referer: "https://data.eastmoney.com/",
    userAgent: "Mozilla/5.0",
    timeoutMs: 8000,
  },
  xueqiu: {
    searchUrl: (keyword: string) =>
      `https://xueqiu.com/query/v1/search/web.json?count=10&q=${encodeURIComponent(keyword)}&page=1&sort=time`,
    referer: "https://xueqiu.com/",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8000,
    count: 5,
    cookie: process.env.XUEQIU_COOKIE,
  },
  tonghuashun: {
    newsUrl: (code: string) =>
      `https://stockpage.10jqka.com.cn/${code}/news/`,
    referer: "https://stockpage.10jqka.com.cn/",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8000,
    count: 5,
  },
  sinaGuba: {
    listUrl: (code: string) =>
      `https://guba.sina.com.cn/?s=bar&name=${code}`,
    threadUrl: (tid: string, bid: string) =>
      `https://guba.sina.com.cn/?s=thread&tid=${tid}&bid=${bid}`,
    referer: "https://guba.sina.com.cn/",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8000,
    count: 8,
  },
  searxng: {
    searchUrl: (q: string) =>
      `http://searxng:8080/search?q=${encodeURIComponent(q)}&format=json`,
    timeoutMs: 15000,
    count: 6,
  },
  tencent: {
    realtimeUrl: (codes: string) =>
      `http://qt.gtimg.cn/q=${codes}`,
    referer: "http://qt.gtimg.cn/",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  },
  futures: {
    contracts: ["IF", "IC", "IM", "IH"],
    brokerNames: ["中信期货"],
    requiredContracts: 4,
  },
  sectorFallback: {
    "600519.SH": { name: "贵州茅台", industry: "食品饮料" },
    "000858.SZ": { name: "五粮液", industry: "食品饮料" },
    "002594.SZ": { name: "比亚迪", industry: "汽车" },
    "300750.SZ": { name: "宁德时代", industry: "电气设备" },
    "600036.SH": { name: "招商银行", industry: "银行" },
    "000001.SZ": { name: "平安银行", industry: "银行" },
    "600276.SH": { name: "恒瑞医药", industry: "医药" },
    "000333.SZ": { name: "美的集团", industry: "家用电器" },
    "600900.SH": { name: "长江电力", industry: "电力" },
    "688981.SH": { name: "中芯国际", industry: "半导体" },
    "603501.SH": { name: "韦尔股份", industry: "半导体" },
    "000063.SZ": { name: "中兴通讯", industry: "通信" },
    "600570.SH": { name: "恒生电子", industry: "计算机" },
    "300059.SZ": { name: "东方财富", industry: "证券" },
    "601318.SH": { name: "中国平安", industry: "保险" },
  },
  regex: {
    style: /^同花顺/,
    mainlineSector: /CPO|光模块|光通信|芯片|半导体|存储|封测|PCB|算力|服务器|AI|液冷|铜缆/i,
    excludeConcept: /^(同花顺|融资融券)|昨日|\(A股\)$|指数|主板|股通|QFII|重仓|贝塔值|减持新规|新高|强势|近期|百日|专精特新|国企改革/,
  },
  aiConceptKeywords: [
    "AI",
    "人工智能",
    "CPO",
    "光模块",
    "光通信",
    "光刻",
    "芯片",
    "半导体",
    "存储",
    "封测",
    "PCB",
    "算力",
    "服务器",
    "液冷",
    "铜缆",
    "数据中心",
    "云计算",
    "边缘计算",
  ],
  mainlineSectorOverlapThreshold: 0.3,
};

let configuredDataSourceConfig: DataSourceConfig = DEFAULT_DATA_SOURCE_CONFIG;

export function setDataSourceConfig(config: DataSourceConfig): void {
  configuredDataSourceConfig = config;
}

export function getDataSourceConfig(): DataSourceConfig {
  return configuredDataSourceConfig;
}
