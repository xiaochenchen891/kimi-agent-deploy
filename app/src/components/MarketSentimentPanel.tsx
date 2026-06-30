import { useState } from "react";
import { ChevronDown, TrendingUp, TrendingDown, Minus, Activity } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { marketSentimentPanelConfig } from "@/lib/config/ui-panels-config";
import { FearGreedIndex } from "@/components/FearGreedIndex";

interface RankItem {
  name: string;
  count: number;
}

export interface SectorRankItem {
  name: string;
  pctChg: number;
}

export interface RelatedSectorItem {
  ticker: string;
  name: string;
  sectors: SectorRankItem[];
}

export interface MarketSentimentData {
  upCount?: number;
  downCount?: number;
  limitUpCount?: number;
  limitDownCount?: number;
  upDownRatio?: number;
  limitUpIndustryStats?: RankItem[];
  limitDownIndustryStats?: RankItem[];
  limitUpConceptStats?: RankItem[];
  limitDownConceptStats?: RankItem[];
  yesterdayLimitUpReturn?: { avgReturn: number; count: number } | null;
  mainlineSectorStats?: { avgPctChg: number; top10Count: number; consecutiveDays: number } | null;
  topGainers?: SectorRankItem[];
  topLosers?: SectorRankItem[];
  industryTopGainers?: SectorRankItem[];
  industryTopLosers?: SectorRankItem[];
  relatedSectors?: RelatedSectorItem[];
  marketDataStatus?: "ok" | "no_data" | "quota_exhausted" | "no_matching_rule";
  sectorRealtime?: boolean;
  marketOpen?: boolean;
}

interface Props {
  marketSentiment?: MarketSentimentData | null;
}

function formatRatio(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  return n.toFixed(2);
}

function formatPct(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function SectorRankingList({ title, icon, items, emptyText, colorClass, valueClass }: {
  title: string;
  icon: React.ReactNode;
  items?: SectorRankItem[];
  emptyText: string;
  colorClass: string;
  valueClass: string;
}) {
  return (
    <div className="space-y-1">
      <div className={`flex items-center gap-1 text-[11px] font-medium ${colorClass}`}>
        {icon}
        {title}
      </div>
      {items && items.length > 0 ? (
        <div className="space-y-0.5">
          {items.map((item, i) => (
            <div key={i} className="flex items-center justify-between text-[11px]">
              <span className="truncate flex-1">{i + 1}. {item.name}</span>
              <span className={`ml-1 flex-shrink-0 ${valueClass}`}>
                {item.pctChg >= 0 ? "+" : ""}{item.pctChg.toFixed(2)}%
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-muted-foreground">{emptyText}</div>
      )}
    </div>
  );
}

function SectorRankingBanner({ topGainers, topLosers, realtime, marketOpen }: { topGainers?: SectorRankItem[]; topLosers?: SectorRankItem[]; realtime?: boolean; marketOpen?: boolean }) {
  const hasData = (topGainers && topGainers.length > 0) || (topLosers && topLosers.length > 0);
  if (!hasData) return null;

  const gainers = topGainers?.slice(0, 3) || [];
  const losers = topLosers?.slice(0, 3) || [];

  return (
    <div className="mb-4 rounded-xl border border-slate-100 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-medium text-slate-500">行业板块涨跌榜</div>
        {realtime ? (
          marketOpen ? (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100">🟢 实时</span>
          ) : (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600 border border-blue-100">🔵 当日</span>
          )
        ) : (
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">⏸ 收盘</span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="text-[10px] font-medium text-red-500 mb-1 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> 领涨 TOP3
          </div>
          {gainers.length > 0 ? (
            <div className="space-y-0.5">
              {gainers.map((s, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="truncate flex-1">{i + 1}. {s.name}</span>
                  <span className="text-red-500 font-medium ml-1">+{s.pctChg.toFixed(2)}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">暂无数据</div>
          )}
        </div>
        <div>
          <div className="text-[10px] font-medium text-emerald-500 mb-1 flex items-center gap-1">
            <TrendingDown className="w-3 h-3" /> 领跌 TOP3
          </div>
          {losers.length > 0 ? (
            <div className="space-y-0.5">
              {losers.map((s, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="truncate flex-1">{i + 1}. {s.name}</span>
                  <span className="text-emerald-500 font-medium ml-1">{s.pctChg.toFixed(2)}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">暂无数据</div>
          )}
        </div>
      </div>
    </div>
  );
}

function RelatedSectorsBanner({ relatedSectors }: { relatedSectors?: RelatedSectorItem[] }) {
  const [open, setOpen] = useState(true);
  if (!relatedSectors || relatedSectors.length === 0) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mb-4 rounded-xl border border-blue-100 bg-blue-50/50 shadow-sm overflow-hidden">
      <CollapsibleTrigger asChild>
        <button className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-blue-100/40 transition-colors">
          <div className="text-xs font-medium text-slate-700">持仓关联板块</div>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden transition-all data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <div className="px-4 pb-3 space-y-3">
          {relatedSectors.map((holding) => (
            <div key={holding.ticker}>
              <div className="text-[11px] font-medium text-slate-600 mb-1">{holding.name}</div>
              {holding.sectors.length > 0 ? (
                <div className="space-y-0.5">
                  {holding.sectors.map((s, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="truncate flex-1">{s.name}</span>
                      <span className={`ml-1 font-medium ${s.pctChg >= 0 ? "text-red-500" : "text-emerald-500"}`}>
                        {s.pctChg >= 0 ? "+" : ""}{s.pctChg.toFixed(2)}%
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">未匹配到关联板块</div>
              )}
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function MarketSentimentPanel({ marketSentiment }: Props) {
  const [open, setOpen] = useState(false);

  const ratio = marketSentiment?.upDownRatio;
  const yesterday = marketSentiment?.yesterdayLimitUpReturn;
  const mainline = marketSentiment?.mainlineSectorStats;

  const ratioCfg = marketSentimentPanelConfig.upDownRatio;
  let ratioLabel = ratioCfg.labels.neutral;
  let ratioColor = ratioCfg.colors.neutral;
  let ratioIcon = <Minus className="w-4 h-4" />;
  if (ratio !== undefined) {
    if (ratio > ratioCfg.high) {
      ratioLabel = ratioCfg.labels.high;
      ratioColor = ratioCfg.colors.high;
      ratioIcon = <TrendingUp className="w-4 h-4" />;
    } else if (ratio < ratioCfg.low) {
      ratioLabel = ratioCfg.labels.low;
      ratioColor = ratioCfg.colors.low;
      ratioIcon = <TrendingDown className="w-4 h-4" />;
    }
  }

  const yestCfg = marketSentimentPanelConfig.yesterdayLimitUpReturn;
  let yesterdayLabel = yestCfg.labels.noSample;
  let yesterdayColor = yestCfg.colors.noSample;
  if (yesterday && yesterday.count >= yestCfg.minSample) {
    if (yesterday.avgReturn > yestCfg.strong) {
      yesterdayLabel = yestCfg.labels.strong;
      yesterdayColor = yestCfg.colors.strong;
    } else if (yesterday.avgReturn < yestCfg.weak) {
      yesterdayLabel = yestCfg.labels.weak;
      yesterdayColor = yestCfg.colors.weak;
    } else {
      yesterdayLabel = yestCfg.labels.neutral;
      yesterdayColor = yestCfg.colors.neutral;
    }
  }

  const mainCfg = marketSentimentPanelConfig.mainlineSector;
  let mainlineLabel = mainCfg.labels.noData;
  let mainlineColor = mainCfg.colors.noData;
  if (mainline) {
    if (mainline.avgPctChg > mainCfg.strongAvgPctChg && mainline.top10Count >= mainCfg.strongTop10Count) {
      mainlineLabel = mainCfg.labels.strong;
      mainlineColor = mainCfg.colors.strong;
    } else if (mainline.avgPctChg < mainCfg.weakAvgPctChg || mainline.top10Count === mainCfg.weakTop10Count) {
      mainlineLabel = mainCfg.labels.weak;
      mainlineColor = mainCfg.colors.weak;
    } else {
      mainlineLabel = mainCfg.labels.neutral;
      mainlineColor = mainCfg.colors.neutral;
    }
  }

  return (
    <>
      <SectorRankingBanner
        topGainers={marketSentiment?.industryTopGainers}
        topLosers={marketSentiment?.industryTopLosers}
        realtime={marketSentiment?.sectorRealtime}
        marketOpen={marketSentiment?.marketOpen}
      />
      <RelatedSectorsBanner relatedSectors={marketSentiment?.relatedSectors} />
      <Collapsible open={open} onOpenChange={setOpen} className="w-full">
      <div className="rounded-2xl border border-slate-100 bg-white shadow-sm">
        <CollapsibleTrigger asChild>
          <button className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-slate-50/60 transition-colors rounded-2xl">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-800">
              <Activity className="w-4 h-4 text-blue-500" />
              市场情绪指标
            </div>
            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden transition-all data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-5 pt-0">
            {!marketSentiment && (
              <div className="col-span-full text-xs text-muted-foreground py-2">
                市场情绪数据加载中，请确保已添加股票并等待数据返回...
              </div>
            )}
            {marketSentiment && marketSentiment.marketDataStatus && marketSentiment.marketDataStatus !== "ok" && (
              <div className="col-span-full text-xs font-medium text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                {marketSentiment.marketDataStatus === "quota_exhausted" && "⚠️ 涨跌停数据获取失败（可能 Tushare 配额耗尽），市场分未参与计算"}
                {marketSentiment.marketDataStatus === "no_data" && "⚠️ 当日无涨跌停数据，市场分未计算"}
                {marketSentiment.marketDataStatus === "no_matching_rule" && "⚠️ 当前涨跌停数据无匹配规则，市场分未计算"}
              </div>
            )}

            {/* 涨停跌停家数比 + 行业/概念分布 */}
            <div className="col-span-full rounded-2xl border border-slate-100 bg-slate-50/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-medium text-slate-500">涨停跌停家数比</div>
                <div className={`flex items-center gap-1 text-xs font-medium ${ratioColor}`}>
                  {ratioIcon}
                  {ratioLabel}
                </div>
              </div>

              {/* 核心指标 */}
              <div className="flex items-center gap-6 text-xs">
                <div className="p-3 bg-white rounded-xl border border-slate-100 flex-1">
                  <div className="text-2xl font-bold text-slate-800">{formatRatio(ratio)}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    上涨 {marketSentiment?.upCount ?? "--"} / 下跌 {marketSentiment?.downCount ?? "--"}
                  </div>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100 text-center flex-1">
                  <div className="font-bold text-red-500 text-xl">{marketSentiment?.limitUpCount ?? "--"}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">涨停</div>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100 text-center flex-1">
                  <div className="font-bold text-emerald-500 text-xl">{marketSentiment?.limitDownCount ?? "--"}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">跌停</div>
                </div>
              </div>

              {/* 板块涨跌榜 */}
              <div className="rounded-xl border border-slate-100 bg-white p-3 space-y-3">
                <div className="text-xs font-medium text-slate-500">行业板块涨跌榜（按 Tushare 行业分类的个股平均涨跌幅）</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <SectorRankingList
                    title="领涨 TOP10"
                    icon={<TrendingUp className="w-3 h-3" />}
                    items={marketSentiment?.industryTopGainers}
                    emptyText="暂无数据"
                    colorClass="text-red-600"
                    valueClass="text-red-500"
                  />
                  <SectorRankingList
                    title="领跌 TOP10"
                    icon={<TrendingDown className="w-3 h-3" />}
                    items={marketSentiment?.industryTopLosers}
                    emptyText="暂无数据"
                    colorClass="text-emerald-600"
                    valueClass="text-emerald-500"
                  />
                </div>
              </div>

            </div>

            {/* 恐慌/贪婪指数 */}
            <FearGreedIndex marketSentiment={marketSentiment} />

            {/* 昨日涨停收益 */}
            <div className="rounded-2xl border border-slate-100 bg-white p-4 space-y-2 shadow-sm">
              <div className="text-xs font-medium text-slate-500">昨日涨停股今日收益</div>
              <div className="text-2xl font-bold text-slate-800">{yesterday ? formatPct(yesterday.avgReturn) : "--"}</div>
              <div className={`flex items-center gap-1 text-xs font-medium ${yesterdayColor}`}>
                {yesterday && yesterday.count >= 5 ? <TrendingUp className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
                {yesterdayLabel}
              </div>
              <div className="text-[10px] text-slate-400">
                样本数 {yesterday?.count ?? "--"}
              </div>
            </div>

            {/* 主线板块强度 */}
            <div className="rounded-2xl border border-slate-100 bg-white p-4 space-y-2 shadow-sm">
              <div className="text-xs font-medium text-slate-500">主线板块强度</div>
              <div className="text-2xl font-bold text-slate-800">{mainline ? formatPct(mainline.avgPctChg) : "--"}</div>
              <div className={`flex items-center gap-1 text-xs font-medium ${mainlineColor}`}>
                {mainline ? <TrendingUp className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
                {mainlineLabel}
              </div>
              <div className="text-[10px] text-slate-400">
                涨幅前 10 占 {mainline?.top10Count ?? "--"} 席
              </div>
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
    </>
  );
}
