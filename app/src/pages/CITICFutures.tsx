import { useState, useCallback, useEffect } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { trpc } from "@/providers/trpc";
import { TrendingUp, TrendingDown, ArrowLeft, Save, Activity, BarChart3, Target, Info, RefreshCw, AlertTriangle, Gauge } from "lucide-react";
import { citicFuturesPanelConfig, getCiticSignalClasses, getCiticAiActionClasses } from "@/lib/config/ui-panels-config";

// ═══════════════════════════════════════════════════════════
//  Market Composite Types & Helpers
// ═══════════════════════════════════════════════════════════

interface CompositeDimension {
  name: string;
  label: string;
  value: number;
  unit: string;
  score: number;
  weight: number;
  status: "ok" | "error";
  evidence: string;
}

interface CompositeResult {
  date: string;
  compositeScore: number;
  signal: "strong_bull" | "bull" | "neutral" | "bear" | "strong_bear";
  signalLabel: string;
  mainForce: "inflow" | "outflow" | "neutral";
  mainForceLabel: string;
  changeFromPrev: number | null;
  dimensions: CompositeDimension[];
  sourceStatus: Record<string, "ok" | "error">;
}

function getCompositeColorClasses(signal: CompositeResult["signal"]) {
  switch (signal) {
    case "strong_bull":
      return { text: "text-red-700", bg: "bg-red-50", border: "border-red-300", bar: "bg-red-600" };
    case "bull":
      return { text: "text-red-600", bg: "bg-red-50", border: "border-red-200", bar: "bg-red-500" };
    case "bear":
      return { text: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-200", bar: "bg-emerald-500" };
    case "strong_bear":
      return { text: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-300", bar: "bg-emerald-600" };
    default:
      return { text: "text-gray-600", bg: "bg-gray-50", border: "border-gray-200", bar: "bg-gray-500" };
  }
}

function formatCompositeValue(d: CompositeDimension): string {
  if (d.unit === "ratio") return d.value.toFixed(2);
  if (d.unit === "%") return `${d.value > 0 ? "+" : ""}${d.value.toFixed(2)}%`;
  if (d.unit === "手") return `${(d.value / 10000).toFixed(1)}万`;
  if (d.unit === "百万元") return `${(d.value / 10000).toFixed(1)}亿`;
  if (d.unit === "元") return `${(d.value / 1e8).toFixed(0)}亿`;
  return String(d.value);
}

function CompositePanel({ data }: { data: CompositeResult }) {
  const classes = getCompositeColorClasses(data.signal);
  const change = data.changeFromPrev ?? 0;
  const changeUp = change > 0;
  const scorePct = Math.min(100, Math.max(0, (data.compositeScore + 100) / 2));

  return (
    <Card className={`border-2 ${classes.border} overflow-hidden`}>
      <div className={`${classes.bg} p-4`}>
        <div className="flex items-center gap-3 mb-3">
          <Gauge className={`w-6 h-6 ${classes.text}`} />
          <div>
            <div className="text-sm font-bold text-gray-700">大盘研判综合信号</div>
            <div className="text-xs text-muted-foreground">数据日期: {data.date}</div>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex-1">
            <div className={`text-4xl font-black ${classes.text}`}>{data.compositeScore}</div>
            <div className="text-sm font-bold mt-0.5">{data.signalLabel}</div>
            <div className="text-xs text-muted-foreground">综合得分（-100 ~ +100）</div>
          </div>

          <div className="flex-1 space-y-2">
            <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
              <div
                className={`h-full ${classes.bar} transition-all`}
                style={{ width: `${scorePct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>空头</span>
              <span>中性</span>
              <span>多头</span>
            </div>
          </div>

          <div className="flex-shrink-0 min-w-[140px]">
            <div className="text-sm font-bold text-gray-700">主力动向</div>
            <div className={`text-lg font-bold ${classes.text}`}>{data.mainForceLabel}</div>
            {data.changeFromPrev !== null && (
              <div className={`text-xs font-bold ${changeUp ? "text-red-500" : "text-emerald-500"}`}>
                {changeUp ? "↑" : "↓"} 较昨日 {Math.abs(change)} 分
              </div>
            )}
          </div>
        </div>
      </div>

      <CardContent className="p-4">
        <div className="text-sm font-bold mb-3">五维拆解</div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.dimensions.map((d) => (
            <div
              key={d.name}
              className={`p-3 rounded-lg border ${d.status === "error" ? "bg-gray-50 border-gray-200" : d.score > 0 ? "bg-red-50/50 border-red-100" : d.score < 0 ? "bg-emerald-50/50 border-emerald-100" : "bg-gray-50 border-gray-100"}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-gray-700">{d.label}</span>
                <Badge variant="outline" className="text-[10px]">
                  {d.status === "error" ? "异常" : `权重 ${Math.round(d.weight * 100)}%`}
                </Badge>
              </div>
              <div className="text-sm font-bold">
                {d.status === "error" ? "—" : formatCompositeValue(d)}
              </div>
              <div className={`text-xs font-bold ${d.score > 0 ? "text-red-600" : d.score < 0 ? "text-emerald-600" : "text-gray-500"}`}>
                得分 {d.score > 0 ? "+" : ""}{d.score}
              </div>
              <div className="text-[10px] text-muted-foreground mt-1 leading-tight">{d.evidence}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {Object.entries(data.sourceStatus).map(([name, status]) => (
            <Badge
              key={name}
              variant="outline"
              className={`text-[10px] ${status === "ok" ? "border-green-300 text-green-700" : "border-red-300 text-red-700"}`}
            >
              {name}: {status === "ok" ? "正常" : "异常"}
            </Badge>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════
//  Signal Light Component — 多空信号灯
// ═══════════════════════════════════════════════════════════
function SignalLight({ data, latestNet, prevNet, prediction, aiAdvice }: {
  data: FuturesData[];
  latestNet: { totalNet: number; totalLong: number; totalShort: number; ifNet: number; icNet: number; imNet: number; ihNet: number };
  prevNet: { totalNet: number } | null;
  prediction: { text: string; color: string; icon: string };
  aiAdvice: { summary: string; actions: Array<{ label: string; reasoning: string; type: string }>; confidence: number; dataEvidence: string[]; unavailable?: boolean } | null | undefined;
}) {
  const netChange = prevNet ? latestNet.totalNet - prevNet.totalNet : 0;
  const netChangePct = prevNet && prevNet.totalNet !== 0 ? (netChange / Math.abs(prevNet.totalNet) * 100) : 0;

  // 连续趋势天数
  let trendDays = 0;
  const nets = data.map(d => {
    const n = d.ifLong - d.ifShort + d.icLong - d.icShort + d.imLong - d.imShort + d.ihLong - d.ihShort;
    return n;
  });
  const currentTrend = latestNet.totalNet > 0 ? "up" : latestNet.totalNet < 0 ? "down" : "neutral";
  for (let i = nets.length - 2; i >= 0; i--) {
    const t = nets[i] > 0 ? "up" : nets[i] < 0 ? "down" : "neutral";
    if (t === currentTrend) trendDays++;
    else break;
  }

  // 信号强度：根据历史净持仓绝对值分布动态分档
  const absNets = nets.map(Math.abs).sort((a, b) => a - b);
  const pct = (p: number) => {
    if (absNets.length === 0) return 0;
    const idx = Math.min(absNets.length - 1, Math.floor((p / 100) * absNets.length));
    return absNets[idx] ?? 0;
  };
  const absNet = Math.abs(latestNet.totalNet);
  const strongThresh = pct(citicFuturesPanelConfig.strengthPercentiles.strong);
  const moderateThresh = pct(citicFuturesPanelConfig.strengthPercentiles.moderate);
  let strength: keyof typeof citicFuturesPanelConfig.strengthLabels = "weak";
  if (strongThresh > 0 && absNet >= strongThresh) strength = "strong";
  else if (moderateThresh > 0 && absNet >= moderateThresh) strength = "moderate";

  // 转折强度：根据历史每日净持仓变化的标准差动态判断
  const netChanges: number[] = [];
  for (let i = 1; i < nets.length; i++) netChanges.push(nets[i] - nets[i - 1]);
  const stdChange = netChanges.length > 1
    ? Math.sqrt(netChanges.reduce((s, x) => s + x * x, 0) / netChanges.length)
    : Math.abs(netChange);
  const bigChange = stdChange > 0 && Math.abs(netChange) >= stdChange;
  let isTurning = "";
  const turn = citicFuturesPanelConfig.turningLabels;
  if (netChange > 0 && latestNet.totalNet < 0) {
    isTurning = bigChange ? turn.shortCoverStrong : turn.shortCover;
  } else if (netChange < 0 && latestNet.totalNet > 0) {
    isTurning = bigChange ? turn.longCoverStrong : turn.longCover;
  } else if (netChange > 0 && latestNet.totalNet > 0) {
    isTurning = bigChange ? turn.longAddStrong : turn.longAdd;
  } else if (netChange < 0 && latestNet.totalNet < 0) {
    isTurning = bigChange ? turn.shortAddStrong : turn.shortAdd;
  }

  const aiAction = aiAdvice?.unavailable ? undefined : aiAdvice?.actions[0];
  const action = aiAdvice?.unavailable
    ? "AI 建议服务不可用"
    : aiAction?.label || (latestNet.totalNet > 0 ? "机构净多，等待 AI 建议" : latestNet.totalNet < 0 ? "机构净空，等待 AI 建议" : "多空平衡，等待 AI 建议");
  const aiActionClasses = getCiticAiActionClasses(aiAction?.type, aiAdvice?.unavailable);
  const actionColor = aiActionClasses.color;
  const actionBg = aiActionClasses.bg;

  const isUp = latestNet.totalNet > 0;
  const signalClasses = getCiticSignalClasses(isUp ? "up" : "down");
  const lightColor = signalClasses.light;
  
  return (
    <Card className={`border-2 overflow-hidden ${signalClasses.border}`}>
      <div className={`${signalClasses.bg}`}>
        {/* 顶部：大信号灯 */}
        <div className="p-4 flex items-center gap-4">
          {/* 信号灯 */}
          <div className="flex-shrink-0">
            <div className={`w-16 h-16 rounded-full ${lightColor} flex items-center justify-center shadow-lg ${signalClasses.shadow}`}>
              {isUp ? <TrendingUp className="w-8 h-8 text-white" /> : <TrendingDown className="w-8 h-8 text-white" />}
            </div>
          </div>
          
          {/* 主要信号文字 */}
          <div className="flex-1">
            <div className={`text-2xl font-black ${signalClasses.text}`}>
              {isUp ? "🔴 看多信号" : "🟢 看空信号"}
              <span className="text-base font-bold ml-2">({citicFuturesPanelConfig.strengthLabels[strength]})</span>
            </div>
            <div className="text-sm text-muted-foreground mt-0.5">
              {trendDays > 0 && `已连续${trendDays + 1}天${isUp ? "看多" : "看空"} `}
              {prediction.text}
            </div>
          </div>
          
          {/* 净持仓大数字 */}
          <div className="flex-shrink-0 text-right">
            <div className={`text-3xl font-black ${signalClasses.text600}`}>
              {latestNet.totalNet > 0 ? "+" : ""}{(latestNet.totalNet / 10000).toFixed(1)}万
            </div>
            <div className="text-xs text-muted-foreground">净持仓（手）</div>
            {prevNet && (
              <div className={`text-xs font-bold ${netChange > 0 ? "text-red-500" : "text-emerald-500"}`}>
                {netChange > 0 ? "↑" : "↓"} {Math.abs(netChange).toLocaleString()} ({netChangePct > 0 ? "+" : ""}{netChangePct.toFixed(0)}%)
              </div>
            )}
          </div>
        </div>
        
        {/* 操作建议 */}
        <div className={`mx-4 mb-3 p-3 rounded-lg border-2 ${actionBg} ${signalClasses.actionBorder}`}>
          <div className="flex items-center gap-2">
            <Target className={`w-5 h-5 ${signalClasses.text600}`} />
            <span className={`text-base font-bold ${actionColor}`}>{action}</span>
            {aiAdvice && !aiAdvice.unavailable && (
              <Badge variant="outline" className="text-xs">AI 置信度 {aiAdvice.confidence}%</Badge>
            )}
            {aiAdvice?.unavailable && (
              <Badge variant="outline" className="text-xs border-amber-400 text-amber-600">AI 不可用</Badge>
            )}
          </div>
          {aiAdvice && !aiAdvice.unavailable && aiAdvice.actions[0]?.reasoning && (
            <div className="text-sm mt-1 ml-7 text-muted-foreground">
              {aiAdvice.actions[0].reasoning}
            </div>
          )}
          {aiAdvice && !aiAdvice.unavailable && aiAdvice.dataEvidence.length > 0 && (
            <div className="text-xs mt-2 ml-7 text-muted-foreground">
              <span className="font-bold">数据依据：</span>{aiAdvice.dataEvidence.join("；")}
            </div>
          )}
          {isTurning && (
            <div className={`text-sm mt-1 ml-7 ${signalClasses.text600}`}>
              ⚡ 转折信号: {isTurning}
            </div>
          )}
        </div>
        
        {/* 多空比条 */}
        <div className="mx-4 mb-3">
          <div className="flex justify-between text-xs text-muted-foreground mb-1">
            <span>多: {(latestNet.totalLong / 10000).toFixed(1)}万手</span>
            <span className="font-bold">多空比: {(latestNet.totalLong / latestNet.totalShort).toFixed(2)}</span>
            <span>空: {(latestNet.totalShort / 10000).toFixed(1)}万手</span>
          </div>
          <div className="h-4 bg-gray-200 rounded-full overflow-hidden flex">
            <div 
              className="h-full bg-red-500 transition-all" 
              style={{ width: `${(latestNet.totalLong / (latestNet.totalLong + latestNet.totalShort) * 100)}%` }}
            />
            <div 
              className="h-full bg-emerald-500 transition-all" 
              style={{ width: `${(latestNet.totalShort / (latestNet.totalLong + latestNet.totalShort) * 100)}%` }}
            />
          </div>
        </div>
        
        {/* 分品种速览 */}
        <div className="mx-4 mb-4 grid grid-cols-4 gap-2">
          {[
            { name: "IF300", net: latestNet.ifNet },
            { name: "IC500", net: latestNet.icNet },
            { name: "IM1000", net: latestNet.imNet },
            { name: "IH50", net: latestNet.ihNet },
          ].map(c => (
            <div key={c.name} className={`text-center p-2 rounded border ${c.net > 0 ? "bg-red-100 border-red-200" : "bg-emerald-100 border-emerald-200"}`}>
              <div className="text-[10px] text-muted-foreground">{c.name}</div>
              <div className={`text-sm font-bold ${c.net > 0 ? "text-red-600" : "text-emerald-600"}`}>{c.net > 0 ? "+" : ""}{(c.net / 10000).toFixed(1)}万</div>
            </div>
          ))}
        </div>
        
        {/* 怎么看解读 */}
        <div className="mx-4 mb-4 p-3 bg-white/60 rounded-lg border border-gray-200">
          <div className="font-bold text-sm mb-2 flex items-center gap-1"><Info className="w-4 h-4 text-blue-500" /> 怎么看这个信号？</div>
          <div className="text-xs text-gray-600 space-y-1">
            <p><strong>红色信号灯</strong> = 净多单，机构在看多，后市可能上涨</p>
            <p><strong>绿色信号灯</strong> = 净空单，机构在看空，后市可能下跌</p>
            <p><strong>数字大小</strong> = 净持仓手数，绝对值越大信号越强烈</p>
            <p><strong>箭头方向</strong> = 较昨日变化，↑表示空头减仓/多头加仓，↓反之</p>
            <p><strong>多空比条</strong> = 红色是多、绿色是空，哪边长哪边力量大</p>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════
//  Types
// ═══════════════════════════════════════════════════════════
interface FuturesData {
  date: string;        // 日期 YYYY-MM-DD
  ifLong: number;      // IF沪深300 多单
  ifShort: number;     // IF沪深300 空单
  icLong: number;      // IC中证500 多单
  icShort: number;     // IC中证500 空单
  imLong: number;      // IM中证1000 多单
  imShort: number;     // IM中证1000 空单
  ihLong: number;      // IH上证50 多单
  ihShort: number;     // IH上证50 空单
}

const KEY = "citic_futures_data";

function loadData(): FuturesData[] {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return JSON.parse(s);
  } catch { /* ignore */ }
  return [];
}

function calcNet(d: FuturesData) {
  return {
    ifNet: d.ifLong - d.ifShort,
    icNet: d.icLong - d.icShort,
    imNet: d.imLong - d.imShort,
    ihNet: d.ihLong - d.ihShort,
    totalNet: (d.ifLong + d.icLong + d.imLong + d.ihLong) - (d.ifShort + d.icShort + d.imShort + d.ihShort),
    totalLong: d.ifLong + d.icLong + d.imLong + d.ihLong,
    totalShort: d.ifShort + d.icShort + d.imShort + d.ihShort,
  };
}

function getLastTradeDateLocal(): string {
  const d = new Date();
  for (let i = 0; i < 10; i++) {
    const dw = d.getDay();
    if (dw >= 1 && dw <= 5) return d.toISOString().slice(0, 10);
    d.setDate(d.getDate() - 1);
  }
  return d.toISOString().slice(0, 10);
}

function getPrediction(totalNet: number, prevNet: number | null): { text: string; color: string; icon: string } {
  // Direction is derived from real data; strength/operation advice is generated by AI.
  const direction = totalNet > 0 ? "看多" : totalNet < 0 ? "看空" : "中性";
  const color = totalNet > 0 ? "text-red-600" : totalNet < 0 ? "text-emerald-600" : "text-gray-500";
  const changeText = prevNet === null
    ? ""
    : totalNet > prevNet
      ? "，净持仓增加"
      : totalNet < prevNet
        ? "，净持仓减少"
        : "，净持仓不变";
  return { text: `${direction}${changeText} — 具体操作建议由 AI 根据真实数据生成`, color, icon: totalNet > 0 ? "up" : totalNet < 0 ? "down" : "neutral" };
}

export default function CITICFutures() {
  const [data, setData] = useState<FuturesData[]>(loadData);
  const [dataDate, setDataDate] = useState<string>("");
  const [editing, setEditing] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editIfL, setEditIfL] = useState(""); const [editIfS, setEditIfS] = useState("");
  const [editIcL, setEditIcL] = useState(""); const [editIcS, setEditIcS] = useState("");
  const [editImL, setEditImL] = useState(""); const [editImS, setEditImS] = useState("");
  const [editIhL, setEditIhL] = useState(""); const [editIhS, setEditIhS] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");

  const compositeQuery = trpc.marketComposite.getComposite.useQuery(undefined, {
    staleTime: 5 * 60 * 1000,
  });

  const citicQuery = trpc.stock.getCITICFutures.useQuery(
    { tradeDate: dataDate || undefined },
    { enabled: dataDate !== "" }
  );

  // 当后端返回新数据时，合并到本地
  useEffect(() => {
    if (citicQuery.data && citicQuery.data.items.length > 0) {
      setData(prev => {
        const merged = mergeData(prev, citicQuery.data.items);
        localStorage.setItem(KEY, JSON.stringify(merged));
        return merged;
      });
      setRefreshing(false);
    } else if (citicQuery.isFetched && !citicQuery.isFetching && dataDate && citicQuery.data?.items.length === 0) {
      setRefreshError(`未获取到 ${dataDate} 的中信期货持仓数据，请检查是否为交易日或网络连接`);
      setRefreshing(false);
    }
  }, [citicQuery.data, citicQuery.isFetched, citicQuery.isFetching, dataDate]);

  // ═══ 刷新数据：更新日期并触发 useQuery ═══
  const handleRefresh = useCallback((targetDate?: string) => {
    setRefreshing(true);
    setRefreshError("");
    const today = targetDate || getLastTradeDateLocal();
    setDataDate(today);
    void compositeQuery.refetch();
  }, [compositeQuery]);

  // 首次加载：尝试获取最新数据（不显示假数据）
  useEffect(() => {
    if (data.length === 0 && !dataDate) {
      handleRefresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function mergeData(existing: FuturesData[], incoming: FuturesData[]): FuturesData[] {
    const map = new Map(existing.map(d => [d.date, d]));
    for (const d of incoming) {
      map.set(d.date, d);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  const latest = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const latestNet = latest ? calcNet(latest) : null;
  const prevNet = prev ? calcNet(prev) : null;
  const prediction = latestNet
    ? getPrediction(latestNet.totalNet, prevNet?.totalNet ?? null)
    : { text: "暂无数据", color: "text-gray-500", icon: "neutral" };

  const aiFuturesInput = latestNet
    ? {
        latest: {
          totalNet: latestNet.totalNet,
          totalLong: latestNet.totalLong,
          totalShort: latestNet.totalShort,
          ifNet: latestNet.ifNet,
          icNet: latestNet.icNet,
          imNet: latestNet.imNet,
          ihNet: latestNet.ihNet,
        },
        prev: prevNet ? { totalNet: prevNet.totalNet } : null,
        history: data.map((d) => ({ date: d.date, totalNet: calcNet(d).totalNet })),
      }
    : null;

  const { data: aiAdvice } = trpc.ai.generateFuturesAdvice.useQuery(aiFuturesInput!, {
    enabled: !!aiFuturesInput,
  });

  // Net history for each contract
  const ifHistory = data.map(d => ({ date: d.date.slice(5), net: calcNet(d).ifNet }));
  const icHistory = data.map(d => ({ date: d.date.slice(5), net: calcNet(d).icNet }));
  const imHistory = data.map(d => ({ date: d.date.slice(5), net: calcNet(d).imNet }));
  const ihHistory = data.map(d => ({ date: d.date.slice(5), net: calcNet(d).ihNet }));
  const totalHistory = data.map(d => ({ date: d.date.slice(5), net: calcNet(d).totalNet }));

  // Min/max for chart scaling
  const allNets = [...ifHistory, ...icHistory, ...imHistory, ...ihHistory].map(h => h.net);
  const chartMin = Math.min(...allNets) * 1.1;
  const chartMax = Math.max(...allNets) * 1.1;
  const chartRange = chartMax - chartMin || 1;

  function netToY(net: number, height: number) {
    return height - ((net - chartMin) / chartRange) * height;
  }

  function MiniChart({ history, color, height = 60 }: { history: { date: string; net: number }[]; color: string; height?: number }) {
    const w = 100 / (history.length - 1 || 1);
    const points = history.map((h, i) => `${i * w},${netToY(h.net, height)}`).join(" ");
    const zeroY = netToY(0, height);
    return (
      <svg viewBox={`0 0 100 ${height}`} className="w-full h-16" preserveAspectRatio="none">
        <line x1="0" y1={zeroY} x2="100" y2={zeroY} stroke="#ccc" strokeWidth="0.5" strokeDasharray="2,2" />
        <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" />
        {history.map((h, i) => (
          <circle key={i} cx={i * w} cy={netToY(h.net, height)} r="1.5" fill={color} />
        ))}
      </svg>
    );
  }

  function addOrUpdate() {
    if (!editDate) return;
    const newEntry: FuturesData = {
      date: editDate,
      ifLong: Number(editIfL) || 0, ifShort: Number(editIfS) || 0,
      icLong: Number(editIcL) || 0, icShort: Number(editIcS) || 0,
      imLong: Number(editImL) || 0, imShort: Number(editImS) || 0,
      ihLong: Number(editIhL) || 0, ihShort: Number(editIhS) || 0,
    };
    const existing = data.findIndex(d => d.date === editDate);
    let newData: FuturesData[];
    if (existing >= 0) {
      newData = data.map((d, i) => i === existing ? newEntry : d);
    } else {
      newData = [...data, newEntry].sort((a, b) => a.date.localeCompare(b.date));
    }
    setData(newData);
    localStorage.setItem(KEY, JSON.stringify(newData));
    setEditing(false);
  }

  function startEdit(d?: FuturesData) {
    if (d) {
      setEditDate(d.date);
      setEditIfL(String(d.ifLong)); setEditIfS(String(d.ifShort));
      setEditIcL(String(d.icLong)); setEditIcS(String(d.icShort));
      setEditImL(String(d.imLong)); setEditImS(String(d.imShort));
      setEditIhL(String(d.ihLong)); setEditIhS(String(d.ihShort));
    } else {
      setEditDate(new Date().toISOString().slice(0, 10));
      setEditIfL(""); setEditIfS(""); setEditIcL(""); setEditIcS("");
      setEditImL(""); setEditImS(""); setEditIhL(""); setEditIhS("");
    }
    setEditing(true);
  }

  const hasData = data.length > 0;
  const displayDate = dataDate || latest?.date || "未同步";
  const currentNet = latestNet ?? { ifNet: 0, icNet: 0, imNet: 0, ihNet: 0, totalNet: 0, totalLong: 0, totalShort: 0 };

  const contracts = hasData ? [
    { code: "IF", name: "沪深300", long: latest.ifLong, short: latest.ifShort, net: currentNet.ifNet, prevNet: prevNet?.ifNet ?? null, history: ifHistory, color: "#2563eb" },
    { code: "IC", name: "中证500", long: latest.icLong, short: latest.icShort, net: currentNet.icNet, prevNet: prevNet?.icNet ?? null, history: icHistory, color: "#7c3aed" },
    { code: "IM", name: "中证1000", long: latest.imLong, short: latest.imShort, net: currentNet.imNet, prevNet: prevNet?.imNet ?? null, history: imHistory, color: "#db2777" },
    { code: "IH", name: "上证50", long: latest.ihLong, short: latest.ihShort, net: currentNet.ihNet, prevNet: prevNet?.ihNet ?? null, history: ihHistory, color: "#059669" },
  ] : [];

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-slate-900 text-white sticky top-0 z-50">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-white hover:text-gray-300"><ArrowLeft className="w-5 h-5" /></Link>
            <BarChart3 className="w-5 h-5 text-amber-400" />
            <h1 className="text-base font-bold">大盘研判</h1>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-white border-white/30">数据日期: {displayDate}</Badge>
            <button onClick={() => handleRefresh()} disabled={refreshing || citicQuery.isFetching} className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:bg-gray-500 text-white rounded text-xs font-bold flex items-center gap-1">
              <RefreshCw className={`w-3 h-3 ${refreshing || citicQuery.isFetching ? "animate-spin" : ""}`} /> {refreshing || citicQuery.isFetching ? "获取中..." : "刷新数据"}
            </button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">

        {/* ═══════ REFRESH ERROR ═══════ */}
        {refreshError && (
          <div className="rounded-lg border-2 border-red-300 bg-red-50 p-3 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0" />
            <span className="text-sm text-red-700">{refreshError}</span>
          </div>
        )}

        {/* ═══════ MARKET COMPOSITE ═══════ */}
        {compositeQuery.isFetching && (
          <div className="rounded-lg border-2 border-blue-100 bg-blue-50 p-4 flex items-center gap-2 text-sm text-blue-700">
            <RefreshCw className="w-4 h-4 animate-spin" /> 正在计算大盘研判综合信号…
          </div>
        )}
        {compositeQuery.error && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
            <span className="text-sm text-amber-700">大盘研判综合信号加载失败，将仅展示中信期指原始数据</span>
          </div>
        )}
        {compositeQuery.data && <CompositePanel data={compositeQuery.data} />}

        {/* ═══════ NO DATA ═══════ */}
        {!hasData && !refreshing && !citicQuery.isFetching && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-6 text-center">
            <Info className="w-8 h-8 text-amber-600 mx-auto mb-2" />
            <div className="text-sm font-bold text-amber-700">暂无中信期货持仓数据（大盘研判维度之一）</div>
            <div className="text-xs text-amber-600 mt-1">点击右上角"刷新数据"获取最新数据</div>
          </div>
        )}

        {/* ═══════ SIGNAL LIGHT ═══════ */}
        {hasData && <SignalLight data={data} latestNet={currentNet} prevNet={prevNet} prediction={prediction} aiAdvice={aiAdvice} />}

        {/* ═══════ CONTRACT CARDS ═══════ */}
        {hasData && <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {contracts.map(c => {
            const netChange = c.prevNet !== null ? c.net - c.prevNet : 0;
            const isLong = c.net > 0;
            return (
              <Card key={c.code} className={`border-2 ${isLong ? "border-red-200" : "border-emerald-200"}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold">{c.code}</CardTitle>
                      <div className="text-xs text-muted-foreground">{c.name}</div>
                    </div>
                    <Badge className={isLong ? "bg-red-500" : "bg-emerald-500"}>{isLong ? "净多" : "净空"}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0 space-y-2">
                  <div className="text-2xl font-black text-center" style={{ color: c.color }}>
                    {c.net > 0 ? "+" : ""}{c.net.toLocaleString()}
                  </div>
                  {c.prevNet !== null && (
                    <div className="text-center text-xs">
                      <span className={netChange > 0 ? "text-red-500" : "text-emerald-500"}>
                        {netChange > 0 ? "↑" : "↓"} {Math.abs(netChange).toLocaleString()}
                      </span>
                    </div>
                  )}
                  <MiniChart history={c.history} color={c.color} />
                  <div className="flex justify-between text-xs text-muted-foreground px-1">
                    <span>多: {(c.long / 10000).toFixed(1)}万</span>
                    <span>空: {(c.short / 10000).toFixed(1)}万</span>
                  </div>
                  <button onClick={() => startEdit(latest)} className="w-full text-xs text-blue-600 underline hover:text-blue-800">编辑</button>
                </CardContent>
              </Card>
            );
          })}
        </div>}

        {/* ═══════ TABS: History / HowTo ═══════ */}
        <Tabs defaultValue="history">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="history"><Activity className="w-4 h-4 mr-1" /> 历史数据</TabsTrigger>
            <TabsTrigger value="howto"><Info className="w-4 h-4 mr-1" /> 使用说明</TabsTrigger>
          </TabsList>

          <TabsContent value="history" className="mt-4 space-y-4">
            {!hasData ? (
              <div className="rounded-lg border-2 border-gray-200 bg-gray-50 p-6 text-center text-sm text-muted-foreground">
                暂无历史数据，请先点击"刷新数据"
              </div>
            ) : (<>
            {/* Total Net Trend */}
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">合计净持仓趋势</CardTitle></CardHeader>
              <CardContent>
                <div className="flex items-end gap-1 h-40">
                  {totalHistory.map((h, i) => {
                    const isUp = h.net > 0;
                    const maxAbs = Math.max(...totalHistory.map(t => Math.abs(t.net)));
                    const barH = Math.abs(h.net) / maxAbs * 100;
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center gap-1">
                        <div className="text-[10px] font-bold" style={{ color: isUp ? "#dc2626" : "#059669" }}>{h.net > 0 ? "+" : ""}{(h.net / 10000).toFixed(1)}万</div>
                        <div className={`w-full rounded-t ${isUp ? "bg-red-400" : "bg-emerald-400"}`} style={{ height: `${barH * 0.8}px` }} />
                        <div className="text-[10px] text-muted-foreground">{h.date}</div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Detail Table */}
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">每日持仓明细</CardTitle></CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="p-2 text-left">日期</th>
                        <th className="p-2 text-right">IF净持仓</th>
                        <th className="p-2 text-right">IC净持仓</th>
                        <th className="p-2 text-right">IM净持仓</th>
                        <th className="p-2 text-right">IH净持仓</th>
                        <th className="p-2 text-right font-bold">合计净持仓</th>
                        <th className="p-2 text-center">判断</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...data].reverse().map((d, i) => {
                        const n = calcNet(d);
                        const isLong = n.totalNet > 0;
                        return (
                          <tr key={i} className={`border-b ${i === 0 ? "bg-amber-50" : ""}`}>
                            <td className="p-2 font-mono">{d.date}</td>
                            <td className={`p-2 text-right ${n.ifNet > 0 ? "text-red-600" : "text-emerald-600"}`}>{n.ifNet > 0 ? "+" : ""}{n.ifNet.toLocaleString()}</td>
                            <td className={`p-2 text-right ${n.icNet > 0 ? "text-red-600" : "text-emerald-600"}`}>{n.icNet > 0 ? "+" : ""}{n.icNet.toLocaleString()}</td>
                            <td className={`p-2 text-right ${n.imNet > 0 ? "text-red-600" : "text-emerald-600"}`}>{n.imNet > 0 ? "+" : ""}{n.imNet.toLocaleString()}</td>
                            <td className={`p-2 text-right ${n.ihNet > 0 ? "text-red-600" : "text-emerald-600"}`}>{n.ihNet > 0 ? "+" : ""}{n.ihNet.toLocaleString()}</td>
                            <td className={`p-2 text-right font-bold ${isLong ? "text-red-700" : "text-emerald-700"}`}>{isLong ? "+" : ""}{n.totalNet.toLocaleString()}</td>
                            <td className="p-2 text-center">
                              <Badge className={`text-[10px] ${isLong ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{isLong ? "看多" : "看空"}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </>)}
          </TabsContent>

          <TabsContent value="howto" className="mt-4 space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-sm">中信期货持仓怎么看？</CardTitle></CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                  <div className="font-bold text-blue-700 mb-1 flex items-center gap-1"><Target className="w-4 h-4" /> 核心逻辑</div>
                  <p className="text-blue-600">中信期货是股指期货市场最大的参与者之一，被视为"聪明钱"。通过跟踪其净持仓（多单-空单）变化，可以判断机构对后市的真实看法。</p>
                </div>

                <div className="p-3 border rounded-lg">
                  <div className="font-bold mb-2">字段释义</div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50">
                          <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold text-slate-700">字段</th>
                          <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold text-slate-700">含义</th>
                        </tr>
                      </thead>
                      <tbody className="text-muted-foreground">
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">IF</td>
                          <td className="border border-slate-200 px-2 py-1.5">沪深300股指期货</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">IC</td>
                          <td className="border border-slate-200 px-2 py-1.5">中证500股指期货</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">IM</td>
                          <td className="border border-slate-200 px-2 py-1.5">中证1000股指期货</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">IH</td>
                          <td className="border border-slate-200 px-2 py-1.5">上证50股指期货</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">合计净持仓</td>
                          <td className="border border-slate-200 px-2 py-1.5">四个品种加总的净持仓（多单 - 空单）</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-slate-700">判断</td>
                          <td className="border border-slate-200 px-2 py-1.5">总持仓为负 = 看空，为正 = 看多</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                  <div className="font-bold text-amber-700 mb-1">数据来源</div>
                  <p className="text-amber-600 text-xs">每日收盘后（约17:00），中国金融期货交易所（中金所）公布各席位持仓数据。可以通过以下渠道查看：</p>
                  <div className="mt-2 space-y-1 text-xs text-amber-700">
                    <div>1. 东方财富APP → 首页 → 数据中心 → 期货龙虎榜 → 搜索"中信期货"</div>
                    <div>2. 东方财富网 → 数据中心 → 龙虎榜单 → 股指期货持仓</div>
                    <div>3. 同花顺 → 期货 → 持仓分析</div>
                  </div>
                </div>

                <div className="p-3 border rounded-lg">
                  <div className="font-bold mb-1 flex items-center gap-1"><RefreshCw className="w-4 h-4" /> 如何更新本页面数据</div>
                  <p className="text-xs text-muted-foreground">点击右上角"刷新数据"按钮，系统会自动从东方财富/Tushare 获取中信期货最新持仓数据，并更新日期到当前日期。</p>
                </div>

                <div className="p-3 bg-purple-50 rounded-lg border border-purple-200">
                  <div className="font-bold text-purple-700 mb-2 flex items-center gap-1"><Info className="w-4 h-4" /> 国家队监控指南</div>
                  <div className="text-xs text-purple-600 space-y-2">
                    <p><strong>问题：能否通过这种方法监控国家队进出股市？</strong></p>
                    <p><strong>回答：可以，但需要间接跟踪。</strong> 国家队（中央汇金、证金公司、社保基金等）通常不直接在股指期货上操作，而是通过以下方式入市：</p>
                    <div className="pl-2 border-l-2 border-purple-300 space-y-1">
                      <p><strong>1. ETF申购赎回（最高频）</strong></p>
                      <p>国家队大量通过ETF（如沪深300ETF、上证50ETF）入市。监控方法：</p>
                      <p>• 东方财富APP → 基金 → ETF → 查看沪深300ETF(510300)、上证50ETF(510050)等规模变化</p>
                      <p>• 如果ETF份额单日暴增（如+10亿份以上），大概率是国家队在买入</p>
                      <p>• 历史案例：2023年10月、2024年1月，沪深300ETF均出现百亿级份额增长</p>
                    </div>
                    <div className="pl-2 border-l-2 border-purple-300 space-y-1">
                      <p><strong>2. 上市公司十大股东（低频但精确）</strong></p>
                      <p>• 每季度从上市公司季报中查看"中央汇金"、"证金公司"、"社保基金"是否出现在十大股东</p>
                      <p>• 东方财富APP → 个股 → F10 → 股东研究 → 十大流通股东</p>
                    </div>
                    <div className="pl-2 border-l-2 border-purple-300 space-y-1">
                      <p><strong>3. 北向资金（外资，非国家队但可参考）</strong></p>
                      <p>• 东方财富APP → 行情 → 港美股 → 沪深港通 → 北向资金</p>
                      <p>• 北向资金大幅净流入时，通常与国家队方向一致</p>
                    </div>
                    <div className="pl-2 border-l-2 border-purple-300 space-y-1">
                      <p><strong>4. 股指期货持仓（本页面功能）</strong></p>
                      <p>• 虽然国家队不直接操作中信期货，但可以通过"前20席位净持仓"判断机构整体情绪</p>
                      <p>• 如果所有席位合计净多单大幅增加，说明机构在集体做多，国家队可能也在其中</p>
                    </div>
                    <p className="text-purple-700 font-bold">总结：最实用的国家队监控方法是跟踪ETF份额变化 + 查看十大股东 + 关注本页面的机构多空判断。</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* ═══════ EDIT MODAL ═══════ */}
        {editing && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{data.find(d => d.date === editDate) ? "编辑" : "新增"}持仓数据</h3>
                <button onClick={() => setEditing(false)} className="text-gray-500 hover:text-gray-700 text-xl">&times;</button>
              </div>

              <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 text-xs text-blue-700">
                <div className="font-bold mb-1">数据获取指引</div>
                <p>1. 东方财富APP → 首页 → 数据中心 → 期货龙虎榜 → 股指期货</p>
                <p>2. 或电脑访问: data.eastmoney.com/IF/Data/Contract.html</p>
                <p>3. 找到"中信期货(代客)"的多单量和空单量，填入下方</p>
              </div>

              <div>
                <label className="text-sm font-bold block mb-1">日期</label>
                <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>

              {[
                { label: "IF 沪深300", lVal: editIfL, sVal: editIfS, setL: setEditIfL, setS: setEditIfS },
                { label: "IC 中证500", lVal: editIcL, sVal: editIcS, setL: setEditIcL, setS: setEditIcS },
                { label: "IM 中证1000", lVal: editImL, sVal: editImS, setL: setEditImL, setS: setEditImS },
                { label: "IH 上证50", lVal: editIhL, sVal: editIhS, setL: setEditIhL, setS: setEditIhS },
              ].map(c => (
                <div key={c.label} className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-red-600 block mb-1">{c.label} 多单</label>
                    <input type="number" value={c.lVal} onChange={e => c.setL(e.target.value)} placeholder="手数" className="w-full px-3 py-2 border rounded-lg text-sm" />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-emerald-600 block mb-1">{c.label} 空单</label>
                    <input type="number" value={c.sVal} onChange={e => c.setS(e.target.value)} placeholder="手数" className="w-full px-3 py-2 border rounded-lg text-sm" />
                  </div>
                </div>
              ))}

              <div className="flex gap-3 pt-2">
                <button onClick={addOrUpdate} className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-sm flex items-center justify-center gap-2">
                  <Save className="w-4 h-4" /> 保存
                </button>
                <button onClick={() => setEditing(false)} className="px-4 py-2.5 border rounded-lg text-sm font-bold text-gray-600 hover:bg-gray-50">
                  取消
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
