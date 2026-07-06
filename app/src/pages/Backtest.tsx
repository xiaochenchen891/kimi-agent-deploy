import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, LineChart, Search, TrendingUp, Activity, BarChart3, PieChart, Loader2, FlaskConical, Lightbulb, Zap, AlertCircle, Bell } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";

interface SegmentStats {
  count: number;
  winRateOpen: number;
  winRateClose: number;
  avgOpenReturn: number;
  avgCloseReturn: number;
  maxDrawdownOpen: number;
}

interface WalkForwardSignal {
  date: string;
  exitDate: string;
  ticker: string;
  name: string;
  industry: string;
  close: number;
  open: number;
  high: number;
  amount: number;
  prevClose: number;
  entryPrice: number;
  nextOpen: number;
  nextClose: number;
  return10d: number;
  scores: { trend: number; breakout: number; volume: number; sector: number };
  totalScore: number;
  distanceToHigh: number;
  volumeExpansion: number;
  openReturn: number;
  closeReturn: number;
}

interface WalkForwardResult {
  params: object;
  totalSignals: number;
  overall: SegmentStats;
  byScoreRange: { range: string; stats: SegmentStats }[];
  byTrendScore: { range: string; stats: SegmentStats }[];
  byBreakoutScore: { range: string; stats: SegmentStats }[];
  byDistanceToHigh: { range: string; stats: SegmentStats }[];
  byReturn10d: { range: string; stats: SegmentStats }[];
  signals: WalkForwardSignal[];
}

const DEFAULT_WEIGHTS = { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 };

const formatPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

function todayOperability(c: { fromYesterdaySetup?: boolean }, todayMode: "breakout" | "gapUp" | "close"): string {
  if (c.fromYesterdaySetup) return "预埋命中·优先";
  if (todayMode === "gapUp") return "跳空买入";
  if (todayMode === "close") return "收盘买入";
  return "突破买入";
}

export default function Backtest() {
  const [wfResult, setWfResult] = useState<WalkForwardResult | null>(null);

  const [tradeDate, setTradeDate] = useState("");
  const [universeSize, setUniverseSize] = useState(300);
  const [topCount, setTopCount] = useState(10);
  const [lookbackDays, setLookbackDays] = useState(20);
  const [minSlopeAngle, setMinSlopeAngle] = useState(40);
  const [minVolumeExpansion, setMinVolumeExpansion] = useState(1.2);
  const [minBodySize, setMinBodySize] = useState(2);
  const [min10DayReturn, setMin10DayReturn] = useState(20);
  const [max10DayReturn, setMax10DayReturn] = useState(80);
  const [minTrendScore, setMinTrendScore] = useState(60);
  const [minTotalScore, setMinTotalScore] = useState(65);
  const [minIndustryRankPct, setMinIndustryRankPct] = useState(20);
  const [minMarketAdvancerRatio, setMinMarketAdvancerRatio] = useState(0.25);
  const [stopLossPct, setStopLossPct] = useState(-3);
  const [takeProfitPct, setTakeProfitPct] = useState(0);
  const [entryMode, setEntryMode] = useState<"close" | "breakout" | "gapUp">("breakout");
  const [exitMode, setExitMode] = useState<"nextClose" | "nextOpen" | "sameDay">("nextClose");
  const [todayMode, setTodayMode] = useState<"breakout" | "gapUp" | "close">("breakout");
  const [entryLookbackDays, setEntryLookbackDays] = useState(20);
  const [entryBreakoutMult, setEntryBreakoutMult] = useState(1.001);
  const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
  const [maxAdvancers, setMaxAdvancers] = useState(10000);
  const [maxLimitUp, setMaxLimitUp] = useState(1000);
  const [excludeSt, setExcludeSt] = useState(true);
  const [minPrice, setMinPrice] = useState(5);
  const [excludeLimitUp, setExcludeLimitUp] = useState(false);
  const [minCloseToHighRatio, setMinCloseToHighRatio] = useState(0.999);
  const [minAmount, setMinAmount] = useState(100000000);
  const [maxEntryGapPct, setMaxEntryGapPct] = useState(5);
  const [desktopNotifyEnabled, setDesktopNotifyEnabled] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("signalDesktopNotify") === "true";
  });
  const notifiedRef = useRef(false);

  const [wfStartDate, setWfStartDate] = useState("20260401");
  const [wfEndDate, setWfEndDate] = useState("20260630");

  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  const normalizedWeights = {
    trend: weights.trend / totalWeight,
    breakout: weights.breakout / totalWeight,
    volume: weights.volume / totalWeight,
    sector: weights.sector / totalWeight,
  };

  const baseInput = {
    universeSize,
    topCount,
    lookbackDays,
    minSlopeAngle,
    minVolumeExpansion,
    minBodySize,
    min10DayReturn,
    max10DayReturn,
    minTrendScore,
    minTotalScore,
    minIndustryRankPct,
    minMarketAdvancerRatio,
    minAmount,
    maxEntryGapPct,
    stopLossPct,
    takeProfitPct,
    entryMode,
    exitMode,
    entryLookbackDays,
    entryBreakoutMult,
    weights: normalizedWeights,
    maxAdvancers: maxAdvancers < 10000 ? maxAdvancers : undefined,
    maxLimitUp: maxLimitUp < 1000 ? maxLimitUp : undefined,
    excludeSt,
    minPrice,
    excludeLimitUp,
    minCloseToHighRatio,
    stopLossLow: true,
    breakoutVolumeRatio: 1.0,
  };

  const walkForwardInput = {
    startDate: wfStartDate,
    endDate: wfEndDate,
    ...baseInput,
  };

  const { refetch: refetchWf, isFetching: isWfFetching } = trpc.momentumPullback.walkForward.useQuery(
    walkForwardInput,
    { enabled: false, retry: false },
  );

  // 今日突破候选：基于当前参数自动加载，但买入方式可独立切换
  const todayInput = {
    backtestDays: 240,
    ...baseInput,
    entryMode: todayMode,
  };

  const {
    data: todayResult,
    isFetching: isTodayFetching,
    refetch: refetchToday,
  } = trpc.momentumPullback.screen.useQuery(todayInput, {
    enabled: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    refetchToday().catch((e: any) => {
      toast.error(`今日候选加载失败: ${e?.message || String(e)}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refetchToday().catch((e: any) => {
      toast.error(`今日候选加载失败: ${e?.message || String(e)}`);
    });
  }, [todayMode]);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      setDesktopNotifyEnabled(true);
    }
  }, []);

  useEffect(() => {
    if (!todayResult) return;
    if (
      todayResult.candidates.length > 0 &&
      !notifiedRef.current &&
      desktopNotifyEnabled &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      notifiedRef.current = true;
      const top = todayResult.candidates[0];
      const body = `${todayResult.candidates.length} 只候选，首只 ${top.name} ${top.ticker} 买入参考价 ${top.entryPrice.toFixed(2)}`;
      new Notification("突破新高信号", { body, icon: "/favicon.ico" });
      document.title = `【${todayResult.candidates.length}只信号】突破新高回测`;
    } else if (todayResult.candidates.length === 0) {
      document.title = "突破新高回测";
    }
  }, [todayResult, desktopNotifyEnabled]);

  useEffect(() => {
    const id = setInterval(() => {
      refetchToday().catch(() => {});
    }, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [refetchToday]);

  const runWalkForward = async () => {
    try {
      const { data, error } = await refetchWf();
      if (error) throw error;
      if (data) setWfResult(data as WalkForwardResult);
    } catch (e: any) {
      toast.error(`Walk-forward 失败: ${e.message || String(e)}`);
    }
  };

  const applyPreset = () => {
    setUniverseSize(300);
    setTopCount(10);
    setLookbackDays(20);
    setMinSlopeAngle(40);
    setMinVolumeExpansion(1.2);
    setMinBodySize(2);
    setMin10DayReturn(20);
    setMax10DayReturn(80);
    setMinTrendScore(60);
    setMinTotalScore(65);
    setMinIndustryRankPct(20);
    setMinMarketAdvancerRatio(0.25);
    setMinAmount(100000000);
    setMaxEntryGapPct(5);
    setStopLossPct(-3);
    setTakeProfitPct(0);
    setEntryMode("breakout");
    setExitMode("nextClose");
    setEntryLookbackDays(20);
    setEntryBreakoutMult(1.001);
    setWeights(DEFAULT_WEIGHTS);
    setMaxAdvancers(10000);
    setMaxLimitUp(1000);
    setExcludeSt(true);
    setMinPrice(5);
    setExcludeLimitUp(false);
    setMinCloseToHighRatio(0.999);
    toast.info("已加载优化默认参数");
  };

  const activeFilterDesc = [
    `lookback=${lookbackDays}`,
    `斜率角≥${minSlopeAngle}°`,
    `量能比≥${minVolumeExpansion}`,
    `实体≥${minBodySize}%`,
    `10日涨幅${min10DayReturn}-${max10DayReturn}%`,
    `趋势分≥${minTrendScore}`,
    `总分≥${minTotalScore}`,
    `行业前${minIndustryRankPct}%`,
    `涨跌比≥${(minMarketAdvancerRatio * 100).toFixed(0)}%`,
    `成交额≥${(minAmount / 1e8).toFixed(1)}亿`,
    `跳空≤${maxEntryGapPct}%`,
    `止损${stopLossPct}%`,
    takeProfitPct > 0 ? `止盈${takeProfitPct}%` : "",
    entryMode === "close" ? "收盘买入" : entryMode === "breakout" ? "突破买入" : "跳空买入",
    exitMode === "nextOpen" ? "T+1开盘卖" : exitMode === "nextClose" ? "T+1收盘卖" : "T日盘中卖",
    maxAdvancers < 10000 ? `上涨家数≤${maxAdvancers}` : "",
    maxLimitUp < 1000 ? `涨停≤${maxLimitUp}` : "",
    excludeSt ? "排除ST" : "",
    minPrice > 0 ? `股价≥${minPrice}` : "",
    excludeLimitUp ? "排除涨停" : "",
  ].filter(Boolean).join(" + ") || "无额外过滤";

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <LineChart className="w-7 h-7 text-indigo-500" />
              <h1 className="text-xl font-bold">突破新高回测系统</h1>
              <Badge variant="outline" className="text-xs">T日触发价买入 → T+1收盘卖出</Badge>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/tomorrow" className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded-lg text-sm font-medium flex items-center gap-1 transition">
                <Bell className="w-4 h-4" /> 明日预埋单
              </Link>
              <Link to="/" className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium flex items-center gap-1 transition">
                <ArrowLeft className="w-4 h-4" /> 返回首页
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">
        {/* 说明 */}
        <Card className="border-indigo-100 bg-gradient-to-br from-indigo-50/50 to-white">
          <CardContent className="p-5 space-y-3">
            <h2 className="font-semibold text-indigo-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4" /> 策略思路
            </h2>
            <p className="text-sm text-indigo-800/80 leading-relaxed">
              在 10 日涨幅靠前的强势股中，寻找收盘价创近 N 日新高、量能显著放大、收出阳线且实体较大的标的；
              于 T 日突破触发价买入，T+1 日收盘卖出。系统会对候选股进行趋势 / 突破 / 量能 / 板块 四维评分，
              并统计历史上相同条件的次日表现。
            </p>
            <div className="rounded-lg bg-white/70 border border-indigo-100 p-3 text-sm text-indigo-900/80 leading-relaxed">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium">如何获取高概率信号：</span>
                  默认 Top10 综合评分已过滤最强势标的。若希望提高胜率，可适当收紧
                  <span className="font-semibold text-indigo-700">「突破 lookback」「量能扩张」「趋势分」</span>，
                  或启用止损止盈控制单笔风险。
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 今日突破候选 */}
        <Card className="border-amber-100 bg-gradient-to-br from-amber-50/50 to-white">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" /> 今日突破候选
              </CardTitle>
              <div className="flex items-center gap-2">
                <select
                  value={todayMode}
                  onChange={(e) => setTodayMode(e.target.value as "breakout" | "gapUp" | "close")}
                  className="h-9 rounded-md border border-input bg-transparent px-2 text-xs"
                >
                  <option value="breakout">突破前高买入</option>
                  <option value="gapUp">仅跳空高开买入</option>
                  <option value="close">收盘买入</option>
                </select>
                <Button onClick={() => refetchToday()} disabled={isTodayFetching} variant="secondary" size="sm" className="gap-1">
                  {isTodayFetching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                  刷新
                </Button>
                <Button
                  onClick={async () => {
                    if (desktopNotifyEnabled) {
                      setDesktopNotifyEnabled(false);
                      localStorage.removeItem("signalDesktopNotify");
                      toast.info("已关闭桌面弹窗提醒");
                      return;
                    }
                    if (typeof window === "undefined" || !("Notification" in window)) {
                      toast.error("当前浏览器不支持桌面通知");
                      return;
                    }
                    const permission = await Notification.requestPermission();
                    if (permission === "granted") {
                      setDesktopNotifyEnabled(true);
                      localStorage.setItem("signalDesktopNotify", "true");
                      toast.success("已开启桌面弹窗提醒");
                    } else {
                      toast.error("未获得通知权限，请在浏览器设置中允许");
                    }
                  }}
                  variant={desktopNotifyEnabled ? "default" : "outline"}
                  size="sm"
                >
                  {desktopNotifyEnabled ? "桌面弹窗提醒：开" : "开启桌面弹窗提醒"}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-white/70 border border-amber-100 p-3 text-sm text-amber-900/80 leading-relaxed flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium">
                  {todayMode === "breakout" && "突破前高买入："}
                  {todayMode === "gapUp" && "仅跳空高开买入："}
                  {todayMode === "close" && "收盘买入："}
                </span>
                {todayMode === "breakout" &&
                  "今日若开盘价已高于前高，按开盘价成交；否则盘中挂条件单，当股价突破前高 × 1.001 时买入。次日收盘卖出。"}
                {todayMode === "gapUp" &&
                  "仅当今日开盘价高于前高时，按开盘价买入；非跳空则放弃。次日收盘卖出。"}
                {todayMode === "close" &&
                  "今日收盘时若仍满足新高条件，按收盘价买入。次日收盘卖出。"}
              </div>
            </div>

            {todayResult && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>交易日 {todayResult.tradeDate}，共 {todayResult.totalScreened} 只通过初筛</span>
                  <span>平均评分 {todayResult.avgScore.toFixed(1)}</span>
                </div>
                <div className="overflow-x-auto rounded-lg border bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">排名</TableHead>
                        <TableHead>股票</TableHead>
                        <TableHead>行业</TableHead>
                        <TableHead className="text-right">买入参考价</TableHead>
                        <TableHead className="text-right">距新高%</TableHead>
                        <TableHead className="text-right">10日涨幅</TableHead>
                        <TableHead className="text-right">量能比</TableHead>
                        <TableHead className="text-right">趋势</TableHead>
                        <TableHead className="text-right">突破</TableHead>
                        <TableHead className="text-right">总分</TableHead>
                        <TableHead className="text-right">操作建议</TableHead>
                        <TableHead className="text-right">历史胜率</TableHead>
                        <TableHead className="text-right">历史均收益</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {todayResult.candidates.map((c, i) => (
                        <TableRow key={c.ticker}>
                          <TableCell className="font-medium">{i + 1}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium">{c.name || c.ticker}</span>
                              {c.fromYesterdaySetup && (
                                <Badge variant="outline" className="text-amber-600 border-amber-300 bg-amber-50 text-[10px] px-1 py-0">
                                  预埋
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">{c.ticker}</div>
                          </TableCell>
                          <TableCell className="text-xs">{c.industry || "-"}</TableCell>
                          <TableCell className="text-right font-bold text-indigo-600">{c.entryPrice.toFixed(2)}</TableCell>
                          <TableCell className={`text-right ${Math.abs(c.distanceToHigh) <= 0.1 ? "text-indigo-600 font-medium" : ""}`}>
                            {formatPct(c.distanceToHigh)}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${c.return10d > 0 ? "text-red-500" : "text-emerald-500"}`}>
                            {formatPct(c.return10d)}
                          </TableCell>
                          <TableCell className="text-right">{c.volumeExpansion.toFixed(2)}</TableCell>
                          <TableCell className="text-right"><ScoreBadge v={c.scores.trend} /></TableCell>
                          <TableCell className="text-right"><ScoreBadge v={c.scores.breakout} /></TableCell>
                          <TableCell className="text-right font-bold">{c.totalScore.toFixed(1)}</TableCell>
                          <TableCell className="text-right">
                            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${c.fromYesterdaySetup ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                              {todayOperability(c, todayMode)}
                            </span>
                          </TableCell>
                          <TableCell className={`text-right font-medium ${c.backtest.winRateOpen >= 55 ? "text-red-500" : ""}`}>
                            {c.backtest.winRateOpen.toFixed(1)}%
                          </TableCell>
                          <TableCell className={`text-right ${c.backtest.avgReturnOpen > 0 ? "text-red-500" : "text-emerald-500"}`}>
                            {formatPct(c.backtest.avgReturnOpen)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {todayResult.candidates.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={13} className="text-center text-muted-foreground py-8">
                            今日无符合条件的突破候选。
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            {todayResult && todayResult.candidates.length > 0 && (
              <div className="rounded-lg border border-indigo-100 bg-indigo-50/30 p-3 text-sm text-indigo-900/80 space-y-1">
                <div className="font-medium">开盘操作建议</div>
                <ul className="list-disc list-inside space-y-0.5">
                  <li>9:15–9:25 观察集合竞价，确认候选股开盘价是否已高于「买入参考价」。</li>
                  <li>
                    若开盘价已破买入参考价，可尝试以开盘价或略微追高挂单买入；否则在券商 App 挂
                    <strong>条件单：价格 ≥ 买入参考价</strong>时买入。
                  </li>
                  <li>买入后次日（T+1）收盘前卖出，或提前设置 -3% 止损 / 20% 止盈。</li>
                  <li>若当日收盘未触发买入条件，则放弃，不要追高。</li>
                  <li><strong>带「预埋」标识</strong>的股票是昨日预埋单命中，可优先关注。</li>
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 参数面板 */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <CardTitle className="text-base flex items-center gap-2"><Search className="w-4 h-4" /> 筛选参数</CardTitle>
              <div className="flex gap-2 flex-wrap">
                <Button variant="outline" size="sm" className="border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => applyPreset()}>默认参数</Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">交易日（留空为最近有数据日期）</Label>
                <Input value={tradeDate} onChange={(e) => setTradeDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">股票池大小：近 {universeSize} 只 10 日涨幅靠前</Label>
                <Slider value={[universeSize]} min={50} max={1000} step={50} onValueChange={([v]) => setUniverseSize(v)} />
                <div className="text-xs text-muted-foreground text-right">{universeSize}</div>
              </div>
              <div className="space-y-2">
                <Label className="text-xs">结果数量 Top {topCount}</Label>
                <Slider value={[topCount]} min={1} max={30} step={1} onValueChange={([v]) => setTopCount(v)} />
                <div className="text-xs text-muted-foreground text-right">{topCount}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">突破 lookback {lookbackDays} 日</Label>
                <Slider value={[lookbackDays]} min={5} max={120} step={5} onValueChange={([v]) => setLookbackDays(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">MA5 最小斜率角 {minSlopeAngle}°</Label>
                <Slider value={[minSlopeAngle]} min={20} max={80} step={5} onValueChange={([v]) => setMinSlopeAngle(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最小量能扩张 {minVolumeExpansion}</Label>
                <Slider value={[minVolumeExpansion]} min={1} max={5} step={0.1} onValueChange={([v]) => setMinVolumeExpansion(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最小阳线实体 {minBodySize}%</Label>
                <Slider value={[minBodySize]} min={0} max={10} step={0.5} onValueChange={([v]) => setMinBodySize(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最小趋势分 {minTrendScore > 0 ? minTrendScore : "不限"}</Label>
                <Slider value={[minTrendScore]} min={0} max={100} step={5} onValueChange={([v]) => setMinTrendScore(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">10 日涨幅区间 [{min10DayReturn}%, {max10DayReturn}%]</Label>
                <Slider
                  value={[min10DayReturn, max10DayReturn]}
                  min={5}
                  max={150}
                  step={5}
                  onValueChange={([a, b]) => { setMin10DayReturn(a); setMax10DayReturn(b); }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">止损 {stopLossPct}%</Label>
                <Slider value={[stopLossPct]} min={-20} max={0} step={0.5} onValueChange={([v]) => setStopLossPct(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">止盈 {takeProfitPct > 0 ? `${takeProfitPct}%` : "关闭"}</Label>
                <Slider value={[takeProfitPct]} min={0} max={50} step={1} onValueChange={([v]) => setTakeProfitPct(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">买入方式</Label>
                <select
                  value={entryMode}
                  onChange={(e) => setEntryMode(e.target.value as "close" | "breakout" | "gapUp")}
                  className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs"
                >
                  <option value="close">T 日收盘买入</option>
                  <option value="breakout">突破前高买入</option>
                  <option value="gapUp">仅跳空开盘买入</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs">卖出方式</Label>
                <select
                  value={exitMode}
                  onChange={(e) => setExitMode(e.target.value as "nextClose" | "nextOpen" | "sameDay")}
                  className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs"
                >
                  <option value="nextOpen">T+1 开盘即卖</option>
                  <option value="nextClose">T+1 收盘卖出</option>
                  <option value="sameDay">T 日盘中止盈止损（实验）</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs">市场情绪：上涨家数 ≤ {maxAdvancers < 10000 ? maxAdvancers : "不限"}</Label>
                <Slider value={[maxAdvancers]} min={0} max={5000} step={100} onValueChange={([v]) => setMaxAdvancers(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">市场情绪：涨停家数 ≤ {maxLimitUp < 1000 ? maxLimitUp : "不限"}</Label>
                <Slider value={[maxLimitUp]} min={0} max={300} step={10} onValueChange={([v]) => setMaxLimitUp(v)} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">最小总分 {minTotalScore}</Label>
                <Slider value={[minTotalScore]} min={0} max={100} step={1} onValueChange={([v]) => setMinTotalScore(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">行业动量过滤 前 {minIndustryRankPct}%</Label>
                <Slider value={[minIndustryRankPct]} min={0} max={100} step={5} onValueChange={([v]) => setMinIndustryRankPct(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">市场广度过滤 涨跌比 ≥ {(minMarketAdvancerRatio * 100).toFixed(0)}%</Label>
                <Slider value={[minMarketAdvancerRatio]} min={0} max={1} step={0.05} onValueChange={([v]) => setMinMarketAdvancerRatio(Number(v.toFixed(2)))} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">最小成交额 {(minAmount / 1e8).toFixed(1)} 亿</Label>
                <Slider value={[minAmount / 1e8]} min={0} max={10} step={0.1} onValueChange={([v]) => setMinAmount(Number((v * 1e8).toFixed(0)))} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最大买入跳空 {maxEntryGapPct}%</Label>
                <Slider value={[maxEntryGapPct]} min={0} max={10} step={0.5} onValueChange={([v]) => setMaxEntryGapPct(v)} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div className="flex items-center gap-2 h-9">
                <input
                  id="excludeSt"
                  type="checkbox"
                  checked={excludeSt}
                  onChange={(e) => setExcludeSt(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300"
                />
                <Label htmlFor="excludeSt" className="text-xs">排除 ST/*ST/退市股</Label>
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最小股价 {minPrice > 0 ? `${minPrice} 元` : "不限"}</Label>
                <Slider value={[minPrice]} min={0} max={20} step={1} onValueChange={([v]) => setMinPrice(v)} />
              </div>
              <div className="flex items-center gap-2 h-9">
                <input
                  id="excludeLimitUp"
                  type="checkbox"
                  checked={excludeLimitUp}
                  onChange={(e) => setExcludeLimitUp(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300"
                />
                <Label htmlFor="excludeLimitUp" className="text-xs">排除涨停/买不到</Label>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">收盘需达到前高比例 {(minCloseToHighRatio * 100).toFixed(1)}%（默认 99.9%）</Label>
              <Slider value={[minCloseToHighRatio]} min={0.95} max={1} step={0.001} onValueChange={([v]) => setMinCloseToHighRatio(Number(v.toFixed(3)))} />
            </div>

            {entryMode !== "close" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-xs">买入参考前高 {entryLookbackDays} 日</Label>
                  <Slider value={[entryLookbackDays]} min={5} max={120} step={5} onValueChange={([v]) => setEntryLookbackDays(v)} />
                </div>
                {entryMode === "breakout" && (
                  <div className="space-y-2">
                    <Label className="text-xs">突破触发倍数 {entryBreakoutMult.toFixed(3)}</Label>
                    <Slider value={[entryBreakoutMult]} min={1} max={1.05} step={0.001} onValueChange={([v]) => setEntryBreakoutMult(Number(v.toFixed(3)))} />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">评分权重（趋势 / 突破 / 量能 / 板块）</Label>
                <Slider
                  value={[weights.trend * 100, (weights.trend + weights.breakout) * 100, (weights.trend + weights.breakout + weights.volume) * 100]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={([a, b, c]) => {
                    const t = a / 100;
                    const p = (b - a) / 100;
                    const v = (c - b) / 100;
                    const s = Math.max(0, 1 - t - p - v);
                    setWeights({ trend: t, breakout: p, volume: v, sector: s });
                  }}
                />
                <div className="text-xs text-muted-foreground text-right">
                  {(normalizedWeights.trend * 100).toFixed(0)} / {(normalizedWeights.breakout * 100).toFixed(0)} / {(normalizedWeights.volume * 100).toFixed(0)} / {(normalizedWeights.sector * 100).toFixed(0)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary">当前过滤</Badge>
              {activeFilterDesc}
            </div>

            <div className="text-xs text-muted-foreground">
              参数调整会同步影响上方「今日突破候选」和「历史日期开盘回测」。
            </div>
          </CardContent>
        </Card>

        {/* Walk-forward 验证 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2"><FlaskConical className="w-4 h-4" /> Walk-forward 验证</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div className="space-y-2">
                <Label className="text-xs">开始日期（单日验证时填该日）</Label>
                <Input value={wfStartDate} onChange={(e) => setWfStartDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">结束日期（与开始相同则验证单日）</Label>
                <Input value={wfEndDate} onChange={(e) => setWfEndDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <Button onClick={runWalkForward} disabled={isWfFetching} variant="secondary" className="w-full md:w-auto">
                {isWfFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FlaskConical className="w-4 h-4 mr-2" />}
                {isWfFetching ? "验证中（约 30–90 秒）" : "运行 Walk-forward"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              使用左侧参数在指定日期区间逐日选股，统计 T 日买入、T+1 日收盘卖出的胜率与平均收益。止盈按 T+1 收盘价执行。
              若「结束日期」与「开始日期」相同，则只验证这一天的开盘入选股票及次日表现。会消耗 Tushare 配额，请控制区间长度。
            </p>

            {wfResult && (
              <div className="space-y-4 pt-2">
                <div className="rounded-lg border bg-slate-50/50 p-3">
                  <div className="text-xs font-medium text-slate-600 mb-2">节奏：T日买入 → T+1日收盘卖出</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard icon={<BarChart3 className="w-5 h-5 text-indigo-400" />} label="总信号数" value={`${wfResult.totalSignals}`} />
                    <StatCard icon={<Activity className="w-5 h-5 text-emerald-400" />} label="T+1退出胜率" value={`${wfResult.overall.winRateClose.toFixed(1)}%`} />
                    <StatCard icon={<TrendingUp className="w-5 h-5 text-red-400" />} label="T+1退出均收益" value={formatPct(wfResult.overall.avgCloseReturn)} />
                    <StatCard icon={<PieChart className="w-5 h-5 text-amber-400" />} label="T+1最大开盘回撤" value={formatPct(wfResult.overall.maxDrawdownOpen)} />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <BucketTable title="按距新高分布" rows={wfResult.byDistanceToHigh.filter((r) => r.stats.count > 0).map((r) => ({ label: r.range, stats: r.stats }))} />
                </div>

                <SignalTable signals={wfResult.signals} />
              </div>
            )}
          </CardContent>
        </Card>


      </main>
    </div>
  );
}

function ScoreBadge({ v }: { v: number | null }) {
  if (v === null) return <span className="text-slate-300 font-medium">-</span>;
  const color = v >= 70 ? "text-red-500" : v >= 50 ? "text-amber-500" : "text-slate-400";
  return <span className={`${color} font-medium`}>{v}</span>;
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        {icon}
        <div>
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="font-semibold">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function BucketTable({ title, rows }: { title: string; rows: { label: string; stats: SegmentStats }[] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>区间</TableHead>
              <TableHead className="text-right">信号数</TableHead>
              <TableHead className="text-right">开盘胜率</TableHead>
              <TableHead className="text-right">退出胜率</TableHead>
              <TableHead className="text-right">退出均收益</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.label}>
                <TableCell className="text-xs">{r.label}</TableCell>
                <TableCell className="text-right">{r.stats.count}</TableCell>
                <TableCell className="text-right">{r.stats.winRateOpen.toFixed(1)}%</TableCell>
                <TableCell className={`text-right font-medium ${r.stats.winRateClose >= 60 ? "text-red-500" : ""}`}>{r.stats.winRateClose.toFixed(1)}%</TableCell>
                <TableCell className={`text-right ${r.stats.avgCloseReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>
                  {`${r.stats.avgCloseReturn > 0 ? "+" : ""}${r.stats.avgCloseReturn.toFixed(2)}%`}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-4">无数据</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function exportSignalsCsv(signals: WalkForwardSignal[]) {
  const headers = ["交易日", "T+1日", "代码", "名称", "行业", "买入价", "T日开盘价", "T日最高价", "T日成交额", "T日昨收", "T+1开盘价", "T+1收盘价", "10日涨幅", "距新高%", "量能比", "趋势分", "突破分", "总分", "买入跳空%", "涨停开盘", "可操作性", "T+1开盘收益%", "T+1收盘收益%"];
  const rows = signals.map((s) => [
    s.date, s.exitDate, s.ticker, s.name, s.industry,
    (s.entryPrice ?? s.close).toFixed(2), s.open.toFixed(2), s.high.toFixed(2), s.amount.toFixed(0), s.prevClose.toFixed(2), s.nextOpen.toFixed(2), s.nextClose.toFixed(2),
    s.return10d.toFixed(2), s.distanceToHigh.toFixed(2), s.volumeExpansion.toFixed(2),
    s.scores.trend, s.scores.breakout, s.totalScore.toFixed(1),
    entryGapPct(s).toFixed(2), isLimitUpOpen(s) ? "是" : "否", operabilityLabel(s).label,
    s.openReturn.toFixed(2), s.closeReturn.toFixed(2),
  ]);
  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `walk-forward-signals-${signals[0]?.date || ""}-${signals[signals.length - 1]?.date || ""}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success("已导出 CSV");
}

function isLimitUpOpen(s: WalkForwardSignal): boolean {
  return s.open >= s.prevClose * 1.098 && s.open >= s.high * 0.999;
}

function entryGapPct(s: WalkForwardSignal): number {
  return ((s.entryPrice - s.open) / s.open) * 100;
}

function formatAmount(yuan: number): string {
  if (yuan >= 1e8) return `${(yuan / 1e8).toFixed(1)}亿`;
  if (yuan >= 1e4) return `${(yuan / 1e4).toFixed(0)}万`;
  return `${yuan.toFixed(0)}`;
}

function operabilityLabel(s: WalkForwardSignal): { label: string; className: string } {
  const gap = entryGapPct(s);
  const limitUp = isLimitUpOpen(s);
  if (limitUp) return { label: "涨停开盘", className: "text-rose-600 font-medium" };
  if (gap > 5) return { label: "高开追涨", className: "text-orange-500" };
  if (s.amount < 5e7) return { label: "流动性差", className: "text-slate-400" };
  if (gap <= 3) return { label: "条件单可买", className: "text-emerald-600" };
  return { label: "谨慎追买", className: "text-amber-500" };
}

function SignalTable({ signals }: { signals: WalkForwardSignal[] }) {
  const [sortKey, setSortKey] = useState<"date" | "closeReturn" | "openReturn" | "totalScore">("date");
  const sorted = [...signals].sort((a, b) => {
    if (sortKey === "date") return b.date.localeCompare(a.date);
    return b[sortKey] - a[sortKey];
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-sm">逐笔交易明细</CardTitle>
          <div className="flex gap-2">
            <select
              className="text-xs border rounded px-2 py-1 bg-background"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
            >
              <option value="date">按日期</option>
              <option value="totalScore">按总分</option>
              <option value="openReturn">按T+1开盘收益</option>
              <option value="closeReturn">按T+1收盘收益</option>
            </select>
            <Button variant="outline" size="sm" onClick={() => exportSignalsCsv(signals)}>导出 CSV</Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto max-h-[500px] overflow-y-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-background">
            <TableRow>
              <TableHead>交易日</TableHead>
              <TableHead>T+1</TableHead>
              <TableHead>股票</TableHead>
              <TableHead className="text-right">买入价</TableHead>
              <TableHead className="text-right">T+1收盘</TableHead>
              <TableHead className="text-right">距新高%</TableHead>
              <TableHead className="text-right">量能比</TableHead>
              <TableHead className="text-right">趋势</TableHead>
              <TableHead className="text-right">突破</TableHead>
              <TableHead className="text-right">总分</TableHead>
              <TableHead className="text-right">买入跳空</TableHead>
              <TableHead className="text-right">涨停开盘</TableHead>
              <TableHead className="text-right">T日成交额</TableHead>
              <TableHead className="text-right">可操作性</TableHead>
              <TableHead className="text-right">T+1开盘收益</TableHead>
              <TableHead className="text-right">T+1收盘收益</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((s) => (
              <TableRow key={`${s.date}-${s.ticker}`}>
                <TableCell className="text-xs">{s.date}</TableCell>
                <TableCell className="text-xs">{s.exitDate}</TableCell>
                <TableCell>
                  <div className="font-medium text-xs">{s.name}</div>
                  <div className="text-[10px] text-muted-foreground">{s.ticker}</div>
                </TableCell>
                <TableCell className="text-right">{s.entryPrice.toFixed(2)}</TableCell>
                <TableCell className="text-right">{s.nextClose.toFixed(2)}</TableCell>
                <TableCell className={`text-right ${Math.abs(s.distanceToHigh) <= 0.1 ? "text-indigo-600 font-medium" : ""}`}>{formatPct(s.distanceToHigh)}</TableCell>
                <TableCell className="text-right">{s.volumeExpansion.toFixed(2)}</TableCell>
                <TableCell className="text-right"><ScoreBadge v={s.scores.trend} /></TableCell>
                <TableCell className="text-right"><ScoreBadge v={s.scores.breakout} /></TableCell>
                <TableCell className="text-right font-medium">{s.totalScore.toFixed(1)}</TableCell>
                <TableCell className={`text-right ${entryGapPct(s) > 5 ? "text-orange-500" : entryGapPct(s) <= 3 ? "text-emerald-600" : ""}`}>{formatPct(entryGapPct(s))}</TableCell>
                <TableCell className="text-right">{isLimitUpOpen(s) ? "是" : "否"}</TableCell>
                <TableCell className="text-right">{formatAmount(s.amount)}</TableCell>
                {(() => {
                  const op = operabilityLabel(s);
                  return <TableCell className={`text-right ${op.className}`}>{op.label}</TableCell>;
                })()}
                <TableCell className={`text-right ${s.openReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.openReturn)}</TableCell>
                <TableCell className={`text-right ${s.closeReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.closeReturn)}</TableCell>
              </TableRow>
            ))}
            {sorted.length === 0 && (
              <TableRow><TableCell colSpan={16} className="text-center text-muted-foreground py-4">无信号</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
