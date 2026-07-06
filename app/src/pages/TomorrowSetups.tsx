import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, Calendar, Loader2, RefreshCw, Bell, AlertCircle } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";

interface TomorrowSetup {
  setupDate: string;
  baseDate: string;
  ticker: string;
  name: string;
  industry: string;
  baseClose: number;
  baseOpen: number;
  triggerPrice: number;
  triggerGapPct: number;
  openTriggerGapPct: number;
  return10d: number;
  volumeExpansion: number;
  scores: { trend: number; breakout: number; volume: number; sector: number | null };
  totalScore: number;
  operability: "条件单可买" | "高开慎追" | "已涨停/放弃";
}

const DEFAULT_PARAMS = {
  backtestDays: 240,
  universeSize: 300,
  topCount: 20,
  lookbackDays: 20,
  minSlopeAngle: 40,
  minVolumeExpansion: 1.2,
  minBodySize: 2,
  min10DayReturn: 20,
  max10DayReturn: 80,
  minTrendScore: 60,
  minTotalScore: 65,
  minIndustryRankPct: 20,
  minMarketAdvancerRatio: 0, // 明日预埋单不过滤市场广度，尽量多给信号供人工判断
  minSetupGapPct: 0.5, // 突破预埋：T-1 收盘距离前高至少 0.5% 才纳入
  maxSetupGapPct: 5,   // 突破预埋：T-1 收盘距离前高不超过 5%
  stopLossLow: true,   // T 日若跌破 T-1 低点则放弃
  breakoutVolumeRatio: 1.0, // T 日触发时必须放量（相对 T-1）
  stopLossPct: -3,
  takeProfitPct: 0,
  entryMode: "breakoutSetup" as const,
  exitMode: "nextOpen" as const,
  entryLookbackDays: 20,
  entryBreakoutMult: 1.001,
  excludeSt: true,
  minPrice: 5,
  excludeLimitUp: false,
  minAmount: 100000000,
  maxEntryGapPct: 5,
  weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
};

function formatDate(d: string) {
  if (!d || d.length !== 8) return d;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

function operabilityColor(op: TomorrowSetup["operability"]) {
  switch (op) {
    case "条件单可买":
      return "bg-green-100 text-green-800 hover:bg-green-100 border-green-300";
    case "高开慎追":
      return "bg-yellow-100 text-yellow-800 hover:bg-yellow-100 border-yellow-300";
    case "已涨停/放弃":
      return "bg-red-100 text-red-800 hover:bg-red-100 border-red-300";
    default:
      return "bg-gray-100 text-gray-800";
  }
}

function toApiDate(v: string): string | undefined {
  if (!v) return undefined;
  return v.replace(/-/g, "");
}

export default function TomorrowSetups() {
  const [setups, setSetups] = useState<TomorrowSetup[]>([]);
  const [baseDate, setBaseDate] = useState<string>("");
  const [setupDate, setSetupDate] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>("");

  const queryParams = {
    ...DEFAULT_PARAMS,
    tradeDate: toApiDate(selectedDate),
  };

  const {
    data,
    isFetching,
    refetch,
  } = trpc.momentumPullback.tomorrowSetups.useQuery(queryParams, {
    enabled: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!data) return;
    setSetups(data);
    if (data.length > 0) {
      setBaseDate(data[0].baseDate);
      setSetupDate(data[0].setupDate);
    } else {
      // 无信号时也更新日期显示
      setBaseDate(queryParams.tradeDate || "");
      setSetupDate("");
    }
  }, [data, queryParams.tradeDate]);

  useEffect(() => {
    refetch().catch((e: any) => {
      toast.error(`明日预埋单加载失败: ${e?.message || String(e)}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoadDate = () => {
    refetch().catch((e: any) => {
      toast.error(`明日预埋单加载失败: ${e?.message || String(e)}`);
    });
  };

  const handleResetToday = () => {
    setSelectedDate("");
    setTimeout(() => {
      refetch().catch((e: any) => {
        toast.error(`明日预埋单加载失败: ${e?.message || String(e)}`);
      });
    }, 0);
  };

  const buyableCount = setups.filter((s) => s.operability === "条件单可买").length;
  const cautiousCount = setups.filter((s) => s.operability === "高开慎追").length;
  const skipCount = setups.filter((s) => s.operability === "已涨停/放弃").length;

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        {/* 顶部导航 */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <Link to="/backtest">
              <Button variant="outline" size="icon" className="h-10 w-10">
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">明日预埋单</h1>
              <p className="text-sm text-slate-500">收盘后生成，次日手动挂单，不自动交易</p>
            </div>
          </div>
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-11 w-44 text-base"
              />
              <Button
                onClick={handleLoadDate}
                disabled={isFetching}
                variant="secondary"
                className="h-11 px-3 text-base"
              >
                加载该日
              </Button>
            </div>
            <Button
              onClick={handleResetToday}
              disabled={isFetching}
              variant="outline"
              className="h-11 px-3 text-base"
            >
              恢复今日
            </Button>
            <Button
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-11 px-5 text-base"
            >
              {isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              刷新
            </Button>
          </div>
        </div>

        {/* 汇总卡片 */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-slate-500">数据基准日</div>
              <div className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900">
                <Calendar className="h-6 w-6 text-blue-600" />
                {baseDate ? formatDate(baseDate) : "--"}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-slate-500">预埋交易日</div>
              <div className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900">
                <Bell className="h-6 w-6 text-amber-600" />
                {setupDate ? formatDate(setupDate) : "--"}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-slate-500">可条件单买入 / 慎追 / 放弃</div>
              <div className="mt-1 flex items-center gap-2 text-2xl font-bold text-green-700">
                {buyableCount}
                <span className="text-base font-normal text-slate-500">/ {cautiousCount} / {skipCount}</span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 使用说明 */}
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="text-sm text-amber-900">
              <strong>操作提示：</strong>今晚收盘后看这张表，在券商 APP 里对「条件单可买」的股票设置条件单：当股价达到「买入触发价」时自动买入。
              次日开盘即卖出。不会自动交易，下单仍需您手动确认。
            </div>
          </CardContent>
        </Card>

        {/* 信号表格 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">预埋单列表</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {isFetching && setups.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-slate-500">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                正在计算明日预埋单…
              </div>
            ) : setups.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-slate-500">
                暂无明日预埋单（可能市场广度不足或没有符合条件的股票）
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-100">
                      <TableHead className="text-base font-semibold">代码</TableHead>
                      <TableHead className="text-base font-semibold">名称</TableHead>
                      <TableHead className="text-base font-semibold">行业</TableHead>
                      <TableHead className="text-right text-base font-semibold">昨日收盘</TableHead>
                      <TableHead className="text-right text-base font-semibold">买入触发价</TableHead>
                      <TableHead className="text-right text-base font-semibold">需涨%</TableHead>
                      <TableHead className="text-right text-base font-semibold">10日涨幅</TableHead>
                      <TableHead className="text-right text-base font-semibold">量能比</TableHead>
                      <TableHead className="text-right text-base font-semibold">总分</TableHead>
                      <TableHead className="text-center text-base font-semibold">操作建议</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {setups.map((s) => (
                      <TableRow key={s.ticker} className="text-base">
                        <TableCell className="font-mono font-medium">{s.ticker}</TableCell>
                        <TableCell className="font-bold">{s.name}</TableCell>
                        <TableCell>{s.industry}</TableCell>
                        <TableCell className="text-right">{s.baseClose.toFixed(2)}</TableCell>
                        <TableCell className="text-right font-bold text-blue-700">{s.triggerPrice.toFixed(2)}</TableCell>
                        <TableCell className={`text-right font-medium ${s.triggerGapPct > 0 ? "text-red-600" : "text-green-600"}`}>
                          {s.triggerGapPct > 0 ? "+" : ""}{s.triggerGapPct.toFixed(2)}%
                        </TableCell>
                        <TableCell className="text-right">{s.return10d.toFixed(1)}%</TableCell>
                        <TableCell className="text-right">{s.volumeExpansion.toFixed(2)}</TableCell>
                        <TableCell className="text-right font-bold">{s.totalScore.toFixed(1)}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant="outline" className={`text-sm ${operabilityColor(s.operability)}`}>
                            {s.operability}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
