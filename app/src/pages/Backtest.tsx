import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, LineChart, Search, TrendingUp, Activity, BarChart3, PieChart, Loader2, FlaskConical, Lightbulb } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";

interface Candidate {
  ticker: string;
  name: string;
  industry: string;
  close: number;
  ma5: number;
  ma10: number;
  ma20: number;
  return10d: number;
  distanceToMa10: number;
  bodySize: number;
  upperShadow: number;
  pattern: { type: string; label: string };
  scores: { trend: number; pullback: number; volume: number; sector: number };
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
  exitDate2: string;
  ticker: string;
  name: string;
  industry: string;
  close: number;
  nextOpen: number;
  nextClose: number;
  nextNextOpen: number;
  nextNextClose: number;
  pattern: { type: string; label: string };
  scores: { trend: number; pullback: number; volume: number; sector: number };
  totalScore: number;
  distanceToMa10: number;
  openReturn: number;
  closeReturn: number;
  delayedOpenReturn: number;
  delayedCloseReturn: number;
}

interface WalkForwardResult {
  params: any;
  totalSignals: number;
  overall: SegmentStats;
  delayedOverall: SegmentStats;
  byPattern: Record<string, SegmentStats>;
  byScoreRange: { range: string; stats: SegmentStats }[];
  byTrendScore: { range: string; stats: SegmentStats }[];
  byPullbackScore: { range: string; stats: SegmentStats }[];
  byDistanceToMa10: { range: string; stats: SegmentStats }[];
  byReturn10d: { range: string; stats: SegmentStats }[];
  signals: WalkForwardSignal[];
}

const DEFAULT_WEIGHTS = { trend: 0.4, pullback: 0.3, volume: 0.2, sector: 0.1 };

const formatPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

const PATTERN_OPTIONS = [
  { key: "doji", label: "十字星" },
  { key: "small_bull", label: "小阳线" },
  { key: "fake_bear", label: "假阴线" },
];

export default function Backtest() {
  const [result, setResult] = useState<ScreenResult | null>(null);
  const [wfResult, setWfResult] = useState<WalkForwardResult | null>(null);

  const [tradeDate, setTradeDate] = useState("");
  const [universeSize, setUniverseSize] = useState(300);
  const [topCount, setTopCount] = useState(10);
  const [minSlopeAngle, setMinSlopeAngle] = useState(40);
  const [maxDistanceToMa10, setMaxDistanceToMa10] = useState(8);
  const [maxUpperShadow, setMaxUpperShadow] = useState(10);
  const [min10DayReturn, setMin10DayReturn] = useState(18);
  const [max10DayReturn, setMax10DayReturn] = useState(80);
  const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
  const [minPullbackScore, setMinPullbackScore] = useState(45);
  const [allowedPatterns, setAllowedPatterns] = useState<string[]>(["doji", "small_bull", "fake_bear"]);
  const [minVolumeScore, setMinVolumeScore] = useState(50);
  const [maxVolumeScore, setMaxVolumeScore] = useState(70);
  const [minDistanceToMa10, setMinDistanceToMa10] = useState(6);
  const [minTrendScore, setMinTrendScore] = useState(60);
  const [minBodySize, setMinBodySize] = useState(0);
  const [maxBodySize, setMaxBodySize] = useState(10);
  const [maxAdvancers, setMaxAdvancers] = useState(10000);
  const [maxLimitUp, setMaxLimitUp] = useState(1000);
  const [maxT1OpenDropPct, setMaxT1OpenDropPct] = useState(2);
  const [maxT1CloseReturnPct, setMaxT1CloseReturnPct] = useState(12);
  const [minT1CloseReturnPct, setMinT1CloseReturnPct] = useState(-4);

  const [wfStartDate, setWfStartDate] = useState("20260401");
  const [wfEndDate, setWfEndDate] = useState("20260630");

  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  const normalizedWeights = {
    trend: weights.trend / totalWeight,
    pullback: weights.pullback / totalWeight,
    volume: weights.volume / totalWeight,
    sector: weights.sector / totalWeight,
  };

  const screenInput = {
    tradeDate: tradeDate || undefined,
    universeSize,
    topCount,
    minSlopeAngle,
    maxDistanceToMa10,
    maxUpperShadow,
    min10DayReturn,
    max10DayReturn,
    weights: normalizedWeights,
    minPullbackScore: minPullbackScore > 0 ? minPullbackScore : undefined,
    allowedPatterns: allowedPatterns.length > 0 ? (allowedPatterns as any) : undefined,
    minVolumeScore: minVolumeScore > 0 ? minVolumeScore : undefined,
    maxVolumeScore: maxVolumeScore < 100 ? maxVolumeScore : undefined,
    minDistanceToMa10: minDistanceToMa10 > 0 ? minDistanceToMa10 : undefined,
    minTrendScore: minTrendScore > 0 ? minTrendScore : undefined,
    minBodySize: minBodySize > 0 ? minBodySize : undefined,
    maxBodySize: maxBodySize < 20 ? maxBodySize : undefined,
    maxAdvancers: maxAdvancers < 10000 ? maxAdvancers : undefined,
    maxLimitUp: maxLimitUp < 1000 ? maxLimitUp : undefined,
    maxT1OpenDropPct: maxT1OpenDropPct > 0 ? maxT1OpenDropPct : undefined,
    maxT1CloseReturnPct: maxT1CloseReturnPct < 100 ? maxT1CloseReturnPct : undefined,
    minT1CloseReturnPct: minT1CloseReturnPct > -100 ? minT1CloseReturnPct : undefined,
  };

  const { refetch, isFetching } = trpc.momentumPullback.screen.useQuery(screenInput, {
    enabled: false,
    retry: false,
  });

  const walkForwardInput = {
    startDate: wfStartDate,
    endDate: wfEndDate,
    universeSize,
    topCount,
    minSlopeAngle,
    maxDistanceToMa10,
    maxUpperShadow,
    min10DayReturn,
    max10DayReturn,
    weights: normalizedWeights,
    minPullbackScore: minPullbackScore > 0 ? minPullbackScore : undefined,
    allowedPatterns: allowedPatterns.length > 0 ? (allowedPatterns as any) : undefined,
    minVolumeScore: minVolumeScore > 0 ? minVolumeScore : undefined,
    maxVolumeScore: maxVolumeScore < 100 ? maxVolumeScore : undefined,
    minDistanceToMa10: minDistanceToMa10 > 0 ? minDistanceToMa10 : undefined,
    minTrendScore: minTrendScore > 0 ? minTrendScore : undefined,
    minBodySize: minBodySize > 0 ? minBodySize : undefined,
    maxBodySize: maxBodySize < 20 ? maxBodySize : undefined,
    maxAdvancers: maxAdvancers < 10000 ? maxAdvancers : undefined,
    maxLimitUp: maxLimitUp < 1000 ? maxLimitUp : undefined,
    maxT1OpenDropPct: maxT1OpenDropPct > 0 ? maxT1OpenDropPct : undefined,
    maxT1CloseReturnPct: maxT1CloseReturnPct < 100 ? maxT1CloseReturnPct : undefined,
    minT1CloseReturnPct: minT1CloseReturnPct > -100 ? minT1CloseReturnPct : undefined,
  };

  const { refetch: refetchWf, isFetching: isWfFetching } = trpc.momentumPullback.walkForward.useQuery(
    walkForwardInput,
    { enabled: false, retry: false },
  );

  const runScreen = async () => {
    try {
      const { data, error } = await refetch();
      if (error) throw error;
      if (data) setResult(data as ScreenResult);
    } catch (e: any) {
      toast.error(`筛选失败: ${e.message || String(e)}`);
    }
  };

  const formatPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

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
    setMinSlopeAngle(40);
    setMaxUpperShadow(10);
    setMin10DayReturn(18);
    setMax10DayReturn(80);
    setWeights(DEFAULT_WEIGHTS);
    setMinPullbackScore(45);
    setAllowedPatterns(["doji", "small_bull", "fake_bear"]);
    setMinVolumeScore(50);
    setMaxVolumeScore(70);
    setMinDistanceToMa10(6);
    setMaxDistanceToMa10(8);
    setMinTrendScore(60);
    setMaxUpperShadow(10);
    setMinBodySize(0);
    setMaxBodySize(10);
    setMaxAdvancers(10000);
    setMaxLimitUp(1000);
    setMaxT1OpenDropPct(2);
    setMaxT1CloseReturnPct(12);
    setMinT1CloseReturnPct(-4);
    setTopCount(10);
    toast.info("已加载稳健执行模式");
  };

  const togglePattern = (key: string, checked: boolean) => {
    if (checked) setAllowedPatterns([...allowedPatterns, key]);
    else setAllowedPatterns(allowedPatterns.filter((x) => x !== key));
  };

  const activeFilterDesc = [
    minPullbackScore > 0 ? `回踩分≥${minPullbackScore}` : "",
    allowedPatterns.length > 0 ? `形态=${allowedPatterns.map((k) => PATTERN_OPTIONS.find((p) => p.key === k)?.label || k).join(",")}` : "",
    minVolumeScore > 0 || maxVolumeScore < 100 ? `量能分${minVolumeScore}-${maxVolumeScore}` : "",
    minDistanceToMa10 > 0 ? `距MA10≥${minDistanceToMa10}%` : "",
    minTrendScore > 0 ? `趋势分≥${minTrendScore}` : "",
    minBodySize > 0 || maxBodySize < 20 ? `实体${minBodySize}-${maxBodySize}%` : "",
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
              <h1 className="text-xl font-bold">动量回踩回测系统</h1>
              <Badge variant="outline" className="text-xs">45°均线低吸</Badge>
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
              在 10 日涨幅靠前的强势股中，寻找沿 5 日均线以较大斜率上涨、但近期未出现连续涨停的个股；
              当股价回踩 10 日均线并出现小阳线或假阴线等缩量企稳形态时，下午低吸，次日 10 点前卖出。
              系统会对候选股进行趋势 / 回踩 / 量能 / 板块 四维评分，并统计历史上相同形态次日开盘上涨的概率。
            </p>
            <div className="rounded-lg bg-white/70 border border-indigo-100 p-3 text-sm text-indigo-900/80 leading-relaxed">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium">如何获取高概率信号：</span>
                  默认 Top4 综合评分 already 过滤了最强势标的。若只想看历史表现最好的细分组合，可勾选
                  <span className="font-semibold text-indigo-700">「最小回踩分 80」+「十字星」</span>，
                  系统会返回全市场中同时满足这两个条件的最高分个股。由于该过滤在排序前生效，信号数量会明显增加；
                  若希望复刻“默认 Top4 中再挑十字星+高回踩分”的更高胜率，建议先用默认参数运行，再在结果表中手动挑选
                  <span className="font-semibold">形态=十字星且回踩分≥80</span> 的个股。
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 参数面板 */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <CardTitle className="text-base flex items-center gap-2"><Search className="w-4 h-4" /> 筛选参数</CardTitle>
              <div className="flex gap-2 flex-wrap">
                <Button variant="outline" size="sm" className="border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => applyPreset()}>稳健执行</Button>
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

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">最小 MA5 斜率角度 {minSlopeAngle}°</Label>
                <Slider value={[minSlopeAngle]} min={20} max={80} step={1} onValueChange={([v]) => setMinSlopeAngle(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">MA10 距离区间 [{minDistanceToMa10}%, {maxDistanceToMa10}%]</Label>
                <Slider value={[minDistanceToMa10, maxDistanceToMa10]} min={0} max={20} step={0.5} onValueChange={([a, b]) => { setMinDistanceToMa10(a); setMaxDistanceToMa10(b); }} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最小趋势分 {minTrendScore > 0 ? minTrendScore : "不限"}</Label>
                <Slider value={[minTrendScore]} min={0} max={100} step={5} onValueChange={([v]) => setMinTrendScore(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">K线实体区间 [{minBodySize}%, {maxBodySize}%]</Label>
                <Slider value={[minBodySize, maxBodySize]} min={0} max={20} step={0.5} onValueChange={([a, b]) => { setMinBodySize(a); setMaxBodySize(b); }} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">最大上影线 {maxUpperShadow}%</Label>
                <Slider value={[maxUpperShadow]} min={0.5} max={10} step={0.5} onValueChange={([v]) => setMaxUpperShadow(v)} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">市场情绪：上涨家数 ≤ {maxAdvancers < 10000 ? maxAdvancers : "不限"}</Label>
                <Slider value={[maxAdvancers]} min={0} max={5000} step={100} onValueChange={([v]) => setMaxAdvancers(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">市场情绪：涨停家数 ≤ {maxLimitUp < 1000 ? maxLimitUp : "不限"}</Label>
                <Slider value={[maxLimitUp]} min={0} max={300} step={10} onValueChange={([v]) => setMaxLimitUp(v)} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">执行过滤：T+1 开盘跌幅 ≤ {maxT1OpenDropPct > 0 ? `${maxT1OpenDropPct}%` : "不限"}</Label>
                <Slider value={[maxT1OpenDropPct]} min={0} max={10} step={0.5} onValueChange={([v]) => setMaxT1OpenDropPct(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">执行过滤：T+1 收盘涨幅 ≤ {maxT1CloseReturnPct < 100 ? `${maxT1CloseReturnPct}%` : "不限"}</Label>
                <Slider value={[maxT1CloseReturnPct]} min={0} max={20} step={1} onValueChange={([v]) => setMaxT1CloseReturnPct(v)} />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">执行过滤：T+1 收盘跌幅 ≥ {minT1CloseReturnPct > -100 ? `${minT1CloseReturnPct}%` : "不限"}</Label>
                <Slider value={[minT1CloseReturnPct]} min={-10} max={0} step={0.5} onValueChange={([v]) => setMinT1CloseReturnPct(v)} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">最小回踩分 {minPullbackScore > 0 ? minPullbackScore : "不限"}</Label>
                <Slider value={[minPullbackScore]} min={0} max={100} step={5} onValueChange={([v]) => setMinPullbackScore(v)} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">量能分区间 [{minVolumeScore}, {maxVolumeScore}]</Label>
                <Slider value={[minVolumeScore, maxVolumeScore]} min={0} max={100} step={5} onValueChange={([a, b]) => { setMinVolumeScore(a); setMaxVolumeScore(b); }} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs">限定形态（不选=全部）</Label>
                <div className="flex gap-3 flex-wrap">
                  {PATTERN_OPTIONS.map((p) => (
                    <label key={p.key} className="flex items-center gap-1.5 text-sm text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        checked={allowedPatterns.includes(p.key)}
                        onChange={(e) => togglePattern(p.key, e.target.checked)}
                      />
                      {p.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
              <div className="space-y-2">
                <Label className="text-xs">评分权重（趋势 / 回踩 / 量能 / 板块）</Label>
                <Slider
                  value={[weights.trend * 100, (weights.trend + weights.pullback) * 100, (weights.trend + weights.pullback + weights.volume) * 100]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={([a, b, c]) => {
                    const t = a / 100;
                    const p = (b - a) / 100;
                    const v = (c - b) / 100;
                    const s = Math.max(0, 1 - t - p - v);
                    setWeights({ trend: t, pullback: p, volume: v, sector: s });
                  }}
                />
                <div className="text-xs text-muted-foreground text-right">
                  {(normalizedWeights.trend * 100).toFixed(0)} / {(normalizedWeights.pullback * 100).toFixed(0)} / {(normalizedWeights.volume * 100).toFixed(0)} / {(normalizedWeights.sector * 100).toFixed(0)}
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
              使用左侧参数在指定日期区间逐日选股，统计次日开盘/收盘胜率与平均收益。会消耗较多 Tushare 配额，请控制区间长度。
            </p>

            {wfResult && (
              <div className="space-y-4 pt-2">
                <div className="rounded-lg border bg-slate-50/50 p-3">
                  <div className="text-xs font-medium text-slate-600 mb-2">节奏 A：T日收盘买入 → T+1日卖出</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard icon={<BarChart3 className="w-5 h-5 text-indigo-400" />} label="总信号数" value={`${wfResult.totalSignals}`} />
                    <StatCard icon={<Activity className="w-5 h-5 text-emerald-400" />} label="T+1收盘胜率" value={`${wfResult.overall.winRateClose.toFixed(1)}%`} />
                    <StatCard icon={<TrendingUp className="w-5 h-5 text-red-400" />} label="T+1收盘均收益" value={formatPct(wfResult.overall.avgCloseReturn)} />
                    <StatCard icon={<PieChart className="w-5 h-5 text-amber-400" />} label="T+1最大开盘回撤" value={formatPct(wfResult.overall.maxDrawdownOpen)} />
                  </div>
                </div>

                <div className="rounded-lg border bg-indigo-50/50 p-3">
                  <div className="text-xs font-medium text-indigo-700 mb-2">节奏 B：T+1尾盘买入 → T+2日卖出（你问的尾盘节奏）</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard icon={<BarChart3 className="w-5 h-5 text-indigo-400" />} label="总信号数" value={`${wfResult.delayedOverall.count}`} />
                    <StatCard icon={<Activity className="w-5 h-5 text-emerald-400" />} label="T+2收盘胜率" value={`${wfResult.delayedOverall.winRateClose.toFixed(1)}%`} />
                    <StatCard icon={<TrendingUp className="w-5 h-5 text-red-400" />} label="T+2收盘均收益" value={formatPct(wfResult.delayedOverall.avgCloseReturn)} />
                    <StatCard icon={<PieChart className="w-5 h-5 text-amber-400" />} label="T+2最大开盘回撤" value={formatPct(wfResult.delayedOverall.maxDrawdownOpen)} />
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <BucketTable title="按形态分布" rows={[
                    { label: "十字星", stats: wfResult.byPattern.doji },
                    { label: "小阳线", stats: wfResult.byPattern.small_bull },
                    { label: "假阴线", stats: wfResult.byPattern.fake_bear },
                    { label: "无形态", stats: wfResult.byPattern.none },
                  ].filter((r) => r.stats.count > 0)} />
                  <BucketTable title="按回踩分分布" rows={wfResult.byPullbackScore.filter((r) => r.stats.count > 0).map((r) => ({ label: r.range, stats: r.stats }))} />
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
                      <TableHead className="text-right">距MA10</TableHead>
                      <TableHead>形态</TableHead>
                      <TableHead className="text-right">趋势</TableHead>
                      <TableHead className="text-right">回踩</TableHead>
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
                      <TableRow key={c.ticker} className={c.scores.pullback >= 80 && c.pattern.type === "doji" ? "bg-indigo-50/50" : ""}>
                        <TableCell className="font-medium">{i + 1}</TableCell>
                        <TableCell>
                          <div className="font-medium">{c.name || c.ticker}</div>
                          <div className="text-xs text-muted-foreground">{c.ticker}</div>
                        </TableCell>
                        <TableCell className="text-xs">{c.industry || "-"}</TableCell>
                        <TableCell className={`text-right font-medium ${c.return10d > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(c.return10d)}</TableCell>
                        <TableCell className="text-right">{c.close.toFixed(2)}</TableCell>
                        <TableCell className={`text-right ${Math.abs(c.distanceToMa10) <= 2 ? "text-indigo-600 font-medium" : ""}`}>{formatPct(c.distanceToMa10)}</TableCell>
                        <TableCell><Badge variant="outline" className="text-xs">{c.pattern.label}</Badge></TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.trend} /></TableCell>
                        <TableCell className="text-right"><ScoreBadge v={c.scores.pullback} /></TableCell>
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
                        <TableCell colSpan={15} className="text-center text-muted-foreground py-8">暂无符合条件的股票，请放宽参数重试。</TableCell>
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
  const headers = ["交易日", "T+1日", "T+2日", "代码", "名称", "行业", "T买入价", "T+1开盘价", "T+1收盘价", "T+2开盘价", "T+2收盘价", "形态", "回踩分", "总分", "距MA10%", "T+1开盘收益%", "T+1收盘收益%", "T+2开盘收益%", "T+2收盘收益%"];
  const rows = signals.map((s) => [
    s.date, s.exitDate, s.exitDate2, s.ticker, s.name, s.industry,
    s.close.toFixed(2), s.nextOpen.toFixed(2), s.nextClose.toFixed(2), s.nextNextOpen.toFixed(2), s.nextNextClose.toFixed(2),
    s.pattern.label, s.scores.pullback, s.totalScore.toFixed(1),
    s.distanceToMa10.toFixed(2), s.openReturn.toFixed(2), s.closeReturn.toFixed(2),
    s.delayedOpenReturn.toFixed(2), s.delayedCloseReturn.toFixed(2),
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
  const [sortKey, setSortKey] = useState<"date" | "closeReturn" | "openReturn" | "delayedCloseReturn" | "delayedOpenReturn" | "totalScore">("date");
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
              onChange={(e) => setSortKey(e.target.value as any)}
            >
              <option value="date">按日期</option>
              <option value="totalScore">按总分</option>
              <option value="openReturn">按T+1开盘收益</option>
              <option value="closeReturn">按T+1收盘收益</option>
              <option value="delayedOpenReturn">按T+2开盘收益</option>
              <option value="delayedCloseReturn">按T+2收盘收益</option>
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
              <TableHead>T+2</TableHead>
              <TableHead>股票</TableHead>
              <TableHead>形态</TableHead>
              <TableHead className="text-right">T买入价</TableHead>
              <TableHead className="text-right">T+1收盘</TableHead>
              <TableHead className="text-right">T+2开盘</TableHead>
              <TableHead className="text-right">T+2收盘</TableHead>
              <TableHead className="text-right">趋势</TableHead>
              <TableHead className="text-right">回踩</TableHead>
              <TableHead className="text-right">总分</TableHead>
              <TableHead className="text-right">距MA10</TableHead>
              <TableHead className="text-right">T+2开盘收益</TableHead>
              <TableHead className="text-right">T+2收盘收益</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((s) => (
              <TableRow key={`${s.date}-${s.ticker}`} className={s.scores.pullback >= 80 && s.pattern.type === "doji" ? "bg-indigo-50/50" : ""}>
                <TableCell className="text-xs">{s.date}</TableCell>
                <TableCell className="text-xs">{s.exitDate}</TableCell>
                <TableCell className="text-xs">{s.exitDate2}</TableCell>
                <TableCell>
                  <div className="font-medium text-xs">{s.name}</div>
                  <div className="text-[10px] text-muted-foreground">{s.ticker}</div>
                </TableCell>
                <TableCell><Badge variant="outline" className="text-xs">{s.pattern.label}</Badge></TableCell>
                <TableCell className="text-right">{s.close.toFixed(2)}</TableCell>
                <TableCell className="text-right">{s.nextClose.toFixed(2)}</TableCell>
                <TableCell className="text-right">{s.nextNextOpen.toFixed(2)}</TableCell>
                <TableCell className="text-right">{s.nextNextClose.toFixed(2)}</TableCell>
                <TableCell className="text-right"><ScoreBadge v={s.scores.trend} /></TableCell>
                <TableCell className="text-right"><ScoreBadge v={s.scores.pullback} /></TableCell>
                <TableCell className="text-right font-medium">{s.totalScore.toFixed(1)}</TableCell>
                <TableCell className={`text-right ${Math.abs(s.distanceToMa10) <= 2 ? "text-indigo-600 font-medium" : ""}`}>{formatPct(s.distanceToMa10)}</TableCell>
                <TableCell className={`text-right ${s.delayedOpenReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.delayedOpenReturn)}</TableCell>
                <TableCell className={`text-right ${s.delayedCloseReturn > 0 ? "text-red-500" : "text-emerald-500"}`}>{formatPct(s.delayedCloseReturn)}</TableCell>
              </TableRow>
            ))}
            {sorted.length === 0 && (
              <TableRow><TableCell colSpan={15} className="text-center text-muted-foreground py-4">无信号</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
