import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, LineChart, Search, TrendingUp, Activity, BarChart3, PieChart, Loader2, FlaskConical, Lightbulb, Zap, AlertCircle, CalendarDays } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";

interface Candidate {
  ticker: string;
  name: string;
  industry: string;
  close: number;
  entryPrice: number;
  ma5: number;
  ma10: number;
  ma20: number;
  return10d: number;
  distanceToHigh: number;
  bodySize: number;
  volumeExpansion: number;
  scores: { trend: number; breakout: number; volume: number; sector: number };
  totalScore: number;
  backtest: {
    totalSignals: number;
    winRateOpen: number;
    avgReturnOpen: number;
    maxDrawdownOpen: number;
    profitLossRatio: number;
  };
}

interface ScreenResult {
  tradeDate: string;
  totalScreened: number;
  avgScore: number;
  candidates: Candidate[];
}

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

export default function Backtest() {
  const [result, setResult] = useState<ScreenResult | null>(null);
  const [wfResult, setWfResult] = useState<WalkForwardResult | null>(null);

  const [tradeDate, setTradeDate] = useState("");
  const [universeSize, setUniverseSize] = useState(300);
  const [topCount, setTopCount] = useState(10);
  const [lookbackDays, setLookbackDays] = useState(20);
  const [minSlopeAngle, setMinSlopeAngle] = useState(40);
  const [minVolumeExpansion, setMinVolumeExpansion] = useState(1.2);
  const [minBodySize, setMinBodySize] = useState(2);
  const [min10DayReturn, setMin10DayReturn] = useState(18);
  const [max10DayReturn, setMax10DayReturn] = useState(80);
  const [minTrendScore, setMinTrendScore] = useState(60);
  const [stopLossPct, setStopLossPct] = useState(-3);
  const [takeProfitPct, setTakeProfitPct] = useState(0);
  const [entryMode, setEntryMode] = useState<"close" | "breakout" | "gapUp">("close");
  const [todayMode, setTodayMode] = useState<"breakout" | "gapUp" | "close">("breakout");
  const [entryLookbackDays, setEntryLookbackDays] = useState(20);
  const [entryBreakoutMult, setEntryBreakoutMult] = useState(1.001);
  const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
  const [maxAdvancers, setMaxAdvancers] = useState(10000);
  const [maxLimitUp, setMaxLimitUp] = useState(1000);

  const [wfStartDate, setWfStartDate] = useState("20260401");
  const [wfEndDate, setWfEndDate] = useState("20260630");
  const [obDate, setObDate] = useState("");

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
    stopLossPct,
    takeProfitPct,
    entryMode,
    entryLookbackDays,
    entryBreakoutMult,
    weights: normalizedWeights,
    maxAdvancers: maxAdvancers < 10000 ? maxAdvancers : undefined,
    maxLimitUp: maxLimitUp < 1000 ? maxLimitUp : undefined,
  };

  const screenInput = {
    tradeDate: tradeDate || undefined,
    backtestDays: 240,
    ...baseInput,
  };

  const { refetch, isFetching } = trpc.momentumPullback.screen.useQuery(screenInput, {
    enabled: false,
    retry: false,
  });

  const walkForwardInput = {
    startDate: wfStartDate,
    endDate: wfEndDate,
    ...baseInput,
  };

  const { refetch: refetchWf, isFetching: isWfFetching } = trpc.momentumPullback.walkForward.useQuery(
    walkForwardInput,
    { enabled: false, retry: false },
  );

  // 历史日期开盘回测
  const openBacktestInput = {
    tradeDate: obDate || tradeDate || "20240102",
    ...baseInput,
  };

  const {
    data: obResult,
    isFetching: isObFetching,
    refetch: refetchOb,
  } = trpc.momentumPullback.openBacktest.useQuery(openBacktestInput, {
    enabled: false,
    retry: false,
  });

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

  const runScreen = async () => {
    try {
      const { data, error } = await refetch();
      if (error) throw error;
      if (data) setResult(data as ScreenResult);
    } catch (e: any) {
      toast.error(`筛选失败: ${e.message || String(e)}`);
    }
  };

  const runWalkForward = async () => {
    try {
      const { data, error } = await refetchWf();
      if (error) throw error;
      if (data) setWfResult(data as WalkForwardResult);
    } catch (e: any) {
      toast.error(`Walk-forward 失败: ${e.message || String(e)}`);
    }
  };

  const runOpenBacktest = async () => {
    const date = obDate || tradeDate;
    if (!date) {
      toast.error("请先输入回测日期");
      return;
    }
    try {
      const { data, error } = await refetchOb();
      if (error) throw error;
      if (data) setWfResult(data as WalkForwardResult);
    } catch (e: any) {
      toast.error(`开盘回测失败: ${e.message || String(e)}`);
    }
  };

  const applyPreset = () => {
    setUniverseSize(300);
    setTopCount(10);
    setLookbackDays(20);
    setMinSlopeAngle(40);
    setMinVolumeExpansion(1.2);
    setMinBodySize(2);
    setMin10DayReturn(18);
    setMax10DayReturn(80);
    setMinTrendScore(60);
    setStopLossPct(-3);
    setTakeProfitPct(0);
    setEntryMode("close");
    setEntryLookbackDays(20);
    setEntryBreakoutMult(1.001);
    setWeights(DEFAULT_WEIGHTS);
    setMaxAdvancers(10000);
    setMaxLimitUp(1000);
    toast.info("已加载突破新高默认参数");
  };

  const activeFilterDesc = [
    `lookback=${lookbackDays}`,
    `斜率角≥${minSlopeAngle}°`,
    `量能比≥${minVolumeExpansion}`,
    `实体≥${minBodySize}%`,
    `10日涨幅${min10DayReturn}-${max10DayReturn}%`,
    `趋势分≥${minTrendScore}`,
    `止损${stopLossPct}%`,
    takeProfitPct > 0 ? `止盈${takeProfitPct}%` : "",
    entryMode === "close" ? "收盘买入" : entryMode === "breakout" ? "突破买入" : "跳空买入",
    maxAdvancers < 10000 ? `上涨家数≤${maxAdvancers}` : "",
    maxLimitUp < 1000 ? `涨停≤${maxLimitUp}` : "",
  ].filter(Boolean).join(" + ") || "无额外过滤";

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <LineChart className="w-7 h-7 text-indigo-500" />
              <h1 className="text-xl font-bold">突破新高回测系统</h1>
              <Badge variant="outline" className="text-xs">T收盘买入 → T+1收盘卖出</Badge>
            </div>
            <Link to="/" className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium flex items-center gap-1 transition">
              <ArrowLeft className="w-4 h-4" /> 返回首页
            </Link>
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
              于 T 日收盘买入，T+1 日收盘卖出。系统会对候选股进行趋势 / 突破 / 量能 / 板块 四维评分，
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
                        <TableHead className="text-right">昨收</TableHead>
                        <TableHead className="text-right">买入参考价</TableHead>
                        <TableHead className="text-right">距新高%</TableHead>
                        <TableHead className="text-right">10日涨幅</TableHead>
                        <TableHead className="text-right">量能比</TableHead>
                        <TableHead className="text-right">趋势</TableHead>
                        <TableHead className="text-right">突破</TableHead>
                        <TableHead className="text-right">总分</TableHead>
                        <TableHead className="text-right">历史胜率</TableHead>
                        <TableHead className="text-right">历史均收益</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {todayResult.candidates.map((c, i) => (
                        <TableRow key={c.ticker}>
                          <TableCell className="font-medium">{i + 1}</TableCell>
                          <TableCell>
                            <div className="font-medium">{c.name || c.ticker}</div>
                            <div className="text-xs text-muted-foreground">{c.ticker}</div>
                          </TableCell>
                          <TableCell className="text-xs">{c.industry || "-"}</TableCell>
                          <TableCell className="text-right">{c.close.toFixed(2)}</TableCell>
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
                <Label className="text-xs">市场情绪：上涨家数 ≤ {maxAdvancers < 10000 ? maxAdvancers : "不限"}</Label>
                <Slider value={[maxAdvancers]} min={0} max={5000} step={100} onValueChange={([v]) => setMaxAdvancers(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">市场情绪：涨停家数 ≤ {maxLimitUp < 1000 ? maxLimitUp : "不限"}</Label>
                <Slider value={[maxLimitUp]} min={0} max={300} step={10} onValueChange={([v]) => setMaxLimitUp(v)} />
              </div>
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

            <Button onClick={runScreen} disabled={isFetching} className="w-full md:w-auto bg-indigo-600 hover:bg-indigo-700">
              {isFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
              {isFetching ? "筛选中（约 10–30 秒）" : "运行筛选"}
            </Button>
          </CardContent>
        </Card>

        {/* 历史日期开盘回测 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4" /> 历史日期开盘回测</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div className="space-y-2">
                <Label className="text-xs">选择交易日（留空使用上方「交易日」）</Label>
                <Input value={obDate} onChange={(e) => setObDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <Button onClick={runOpenBacktest} disabled={isObFetching} variant="secondary" className="w-full md:w-auto">
                {isObFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
                {isObFetching ? "回测中（约 10–30 秒）" : "运行单日开盘回测"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              选择任意历史交易日，系统会模拟当天开盘时的选股结果，并给出每只入选股票的买入参考价、T+1 开盘价、T+1 收盘价以及对应收益（已应用止损止盈）。
            </p>

            {obResult && (
              <div className="space-y-4 pt-2">
                <div className="rounded-lg border bg-slate-50/50 p-3">
                  <div className="text-xs font-medium text-slate-600 mb-2">
                    日期：{obResult.signals[0]?.date || obDate}，共 {obResult.totalSignals} 条信号
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard icon={<BarChart3 className="w-5 h-5 text-indigo-400" />} label="总信号数" value={`${obResult.totalSignals}`} />
                    <StatCard icon={<Activity className="w-5 h-5 text-emerald-400" />} label="T+1收盘胜率" value={`${obResult.overall.winRateClose.toFixed(1)}%`} />
                    <StatCard icon={<TrendingUp className="w-5 h-5 text-red-400" />} label="T+1收盘均收益" value={formatPct(obResult.overall.avgCloseReturn)} />
                    <StatCard icon={<PieChart className="w-5 h-5 text-amber-400" />} label="T+1最大开盘回撤" value={formatPct(obResult.overall.maxDrawdownOpen)} />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>排名</TableHead>
                        <TableHead>股票</TableHead>
                        <TableHead className="text-right">买入参考价</TableHead>
                        <TableHead className="text-right">T+1开盘价</TableHead>
                        <TableHead className="text-right">T+1收盘价</TableHead>
                        <TableHead className="text-right">开盘收益</TableHead>
                        <TableHead className="text-right">收盘收益</TableHead>
                        <TableHead className="text-right">总分</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {obResult.signals.map((s, i) => (
                        <TableRow key={`${s.date}-${s.ticker}`}>
                          <TableCell className="font-medium">{i + 1}</TableCell>
                          <TableCell>
                            <div className="font-medium text-xs">{s.name}</div>
                            <div className="text-[10px] text-muted-foreground">{s.ticker}</div>
                          </TableCell>
                          <TableCell className="text-right">{s.entryPrice.toFixed(2)}</TableCell>
                          <TableCell className="text-right">{s.nextOpen.toFixed(2)}</TableCell>
                          <TableCell className="text-right">{s.nextClose.toFixed(2)}</TableCell>
                          <TableCell className={`text-right ${s.openReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.openReturn)}</TableCell>
                          <TableCell className={`text-right ${s.closeReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.closeReturn)}</TableCell>
                          <TableCell className="text-right font-medium">{s.totalScore.toFixed(1)}</TableCell>
                        </TableRow>
                      ))}
                      {obResult.signals.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={8} className="text-center text-muted-foreground py-8">当日无入选股票。</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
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
                <Label className="text-xs">开始日期</Label>
                <Input value={wfStartDate} onChange={(e) => setWfStartDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">结束日期</Label>
                <Input value={wfEndDate} onChange={(e) => setWfEndDate(e.target.value)} placeholder="YYYYMMDD" />
              </div>
              <Button onClick={runWalkForward} disabled={isWfFetching} variant="secondary" className="w-full md:w-auto">
                {isWfFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FlaskConical className="w-4 h-4 mr-2" />}
                {isWfFetching ? "验证中（约 30–90 秒）" : "运行 Walk-forward"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              使用左侧参数在指定日期区间逐日选股，统计 T 日收盘买入、T+1 日收盘卖出的胜率与平均收益（已应用止损止盈）。会消耗较多 Tushare 配额，请控制区间长度。
            </p>

            {wfResult && (
              <div className="space-y-4 pt-2">
                <div className="rounded-lg border bg-slate-50/50 p-3">
                  <div className="text-xs font-medium text-slate-600 mb-2">节奏：T日收盘买入 → T+1日收盘卖出</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard icon={<BarChart3 className="w-5 h-5 text-indigo-400" />} label="总信号数" value={`${wfResult.totalSignals}`} />
                    <StatCard icon={<Activity className="w-5 h-5 text-emerald-400" />} label="T+1收盘胜率" value={`${wfResult.overall.winRateClose.toFixed(1)}%`} />
                    <StatCard icon={<TrendingUp className="w-5 h-5 text-red-400" />} label="T+1收盘均收益" value={formatPct(wfResult.overall.avgCloseReturn)} />
                    <StatCard icon={<PieChart className="w-5 h-5 text-amber-400" />} label="T+1最大开盘回撤" value={formatPct(wfResult.overall.maxDrawdownOpen)} />
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <BucketTable title="按突破分分布" rows={wfResult.byBreakoutScore.filter((r) => r.stats.count > 0).map((r) => ({ label: r.range, stats: r.stats }))} />
                  <BucketTable title="按距新高分布" rows={wfResult.byDistanceToHigh.filter((r) => r.stats.count > 0).map((r) => ({ label: r.range, stats: r.stats }))} />
                </div>

                <SignalTable signals={wfResult.signals} />
              </div>
            )}
          </CardContent>
        </Card>

        {/* 结果 */}
        {result && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card>
                <CardContent className="p-4 flex items-center gap-3">
                  <CalendarIcon className="w-5 h-5 text-slate-400" />
                  <div>
                    <div className="text-xs text-muted-foreground">交易日</div>
                    <div className="font-semibold">{result.tradeDate}</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 flex items-center gap-3">
                  <BarChart3 className="w-5 h-5 text-indigo-400" />
                  <div>
                    <div className="text-xs text-muted-foreground">初筛通过</div>
                    <div className="font-semibold">{result.totalScreened} 只</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 flex items-center gap-3">
                  <PieChart className="w-5 h-5 text-emerald-400" />
                  <div>
                    <div className="text-xs text-muted-foreground">平均评分</div>
                    <div className="font-semibold">{result.avgScore.toFixed(1)}</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 flex items-center gap-3">
                  <Activity className="w-5 h-5 text-amber-400" />
                  <div>
                    <div className="text-xs text-muted-foreground">Top1 次日开盘胜率</div>
                    <div className="font-semibold">{result.candidates[0]?.backtest.winRateOpen.toFixed(1) ?? "-"}%</div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">候选股票</CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">排名</TableHead>
                      <TableHead>股票</TableHead>
                      <TableHead>行业</TableHead>
                      <TableHead className="text-right">10日涨幅</TableHead>
                      <TableHead className="text-right">收盘</TableHead>
                      <TableHead className="text-right">距新高%</TableHead>
                      <TableHead className="text-right">实体%</TableHead>
                      <TableHead className="text-right">量能比</TableHead>
                      <TableHead className="text-right">趋势</TableHead>
                      <TableHead className="text-right">突破</TableHead>
                      <TableHead className="text-right">量能</TableHead>
                      <TableHead className="text-right">板块</TableHead>
                      <TableHead className="text-right">总分</TableHead>
                      <TableHead className="text-right">胜率</TableHead>
                      <TableHead className="text-right">均收益</TableHead>
                      <TableHead className="text-right">信号数</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.candidates.map((c, i) => (
                      <TableRow key={c.ticker}>
                        <TableCell className="font-medium">{i + 1}</TableCell>
                        <TableCell>
                          <div className="font-medium">{c.name || c.ticker}</div>
                          <div className="text-xs text-muted-foreground">{c.ticker}</div>
                        </TableCell>
                        <TableCell className="text-xs">{c.industry || "-"}</TableCell>
                        <TableCell className={`text-right font-medium ${c.return10d > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(c.return10d)}</TableCell>
                        <TableCell className="text-right">{c.entryPrice.toFixed(2)}</TableCell>
                        <TableCell className={`text-right ${Math.abs(c.distanceToHigh) <= 0.1 ? "text-indigo-600 font-medium" : ""}`}>{formatPct(c.distanceToHigh)}</TableCell>
                        <TableCell className="text-right">{c.bodySize.toFixed(2)}%</TableCell>
                        <TableCell className="text-right">{c.volumeExpansion.toFixed(2)}</TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.trend} /></TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.breakout} /></TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.volume} /></TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.sector} /></TableCell>
                        <TableCell className="text-right font-bold">{c.totalScore.toFixed(1)}</TableCell>
                        <TableCell className={`text-right font-medium ${c.backtest.winRateOpen >= 55 ? "text-red-500" : ""}`}>{c.backtest.winRateOpen.toFixed(1)}%</TableCell>
                        <TableCell className={`text-right ${c.backtest.avgReturnOpen > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(c.backtest.avgReturnOpen)}</TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">{c.backtest.totalSignals}</TableCell>
                      </TableRow>
                    ))}
                    {result.candidates.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={16} className="text-center text-muted-foreground py-8">暂无符合条件的股票，请放宽参数重试。</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}

function ScoreBadge({ v }: { v: number | null }) {
  if (v === null) return <span className="text-slate-300 font-medium">-</span>;
  const color = v >= 70 ? "text-red-500" : v >= 50 ? "text-amber-500" : "text-slate-400";
  return <span className={`${color} font-medium`}>{v}</span>;
}

function CalendarIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
      <line x1="16" x2="16" y1="2" y2="6" />
      <line x1="8" x2="8" y1="2" y2="6" />
      <line x1="3" x2="21" y1="10" y2="10" />
    </svg>
  );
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
              <TableHead className="text-right">收盘胜率</TableHead>
              <TableHead className="text-right">收盘均收益</TableHead>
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
  const headers = ["交易日", "T+1日", "代码", "名称", "行业", "买入价", "T+1开盘价", "T+1收盘价", "10日涨幅", "距新高%", "量能比", "趋势分", "突破分", "总分", "T+1开盘收益%", "T+1收盘收益%"];
  const rows = signals.map((s) => [
    s.date, s.exitDate, s.ticker, s.name, s.industry,
    (s.entryPrice ?? s.close).toFixed(2), s.nextOpen.toFixed(2), s.nextClose.toFixed(2),
    s.return10d.toFixed(2), s.distanceToHigh.toFixed(2), s.volumeExpansion.toFixed(2),
    s.scores.trend, s.scores.breakout, s.totalScore.toFixed(1),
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
                <TableCell className={`text-right ${s.openReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.openReturn)}</TableCell>
                <TableCell className={`text-right ${s.closeReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.closeReturn)}</TableCell>
              </TableRow>
            ))}
            {sorted.length === 0 && (
              <TableRow><TableCell colSpan={12} className="text-center text-muted-foreground py-4">无信号</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
