import { trpc } from "@/providers/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { DecisionPanel } from "@/components/decision-engine/DecisionPanel";
import { TrendingUp, TrendingDown, Minus, AlertCircle, RefreshCw, Calculator, History, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { DecisionOutput } from "@/types/decision";

interface TrendResearchPanelProps {
  ticker: string;
  decision?: DecisionOutput | null;
  decisionLoading?: boolean;
  decisionError?: { message: string } | null;
  currentPositionPct?: number;
  onInterpret?: () => void;
  isLoadingInterpretation?: boolean;
  interpretation?: { summary: string; dataEvidence: string[]; unavailable?: boolean } | null;
}

function scoreColor(score: number): string {
  if (score >= 70) return "text-emerald-600";
  if (score >= 55) return "text-amber-600";
  if (score >= 45) return "text-slate-600";
  if (score >= 30) return "text-orange-600";
  return "text-red-600";
}

function scoreBg(score: number): string {
  if (score >= 70) return "bg-emerald-500";
  if (score >= 55) return "bg-amber-500";
  if (score >= 45) return "bg-slate-500";
  if (score >= 30) return "bg-orange-500";
  return "bg-red-500";
}

function trendLabel(trend: string) {
  if (trend === "up") return { text: "上升趋势", icon: <TrendingUp className="w-4 h-4" />, color: "bg-emerald-100 text-emerald-700" };
  if (trend === "down") return { text: "下降趋势", icon: <TrendingDown className="w-4 h-4" />, color: "bg-red-100 text-red-700" };
  return { text: "震荡", icon: <Minus className="w-4 h-4" />, color: "bg-slate-100 text-slate-700" };
}

interface HistoryItem {
  id: string;
  ticker: string;
  date: string;
  compositeScore: number;
  techScore: number;
  sentimentScore: number;
  fundamentalScore: number;
  trend: "up" | "down" | "sideways";
  suggestionLabel?: string;
  suggestionAction?: string;
}

function historyKey(ticker: string) {
  return `trend_research_history_${ticker}`;
}

function loadHistory(ticker: string): HistoryItem[] {
  try {
    const s = localStorage.getItem(historyKey(ticker));
    if (s) {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return [];
}

function saveHistory(ticker: string, items: HistoryItem[]) {
  try {
    localStorage.setItem(historyKey(ticker), JSON.stringify(items.slice(0, 50)));
  } catch { /* ignore */ }
}

export function TrendResearchPanel({
  ticker,
  decision,
  decisionLoading,
  decisionError,
  currentPositionPct,
  onInterpret,
  isLoadingInterpretation,
  interpretation,
}: TrendResearchPanelProps) {
  const { data, error, isLoading, refetch } = trpc.stock.getTrendResearchScore.useQuery(
    { ticker },
    { enabled: !!ticker, retry: false },
  );
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory(ticker));

  useEffect(() => {
    setHistory(loadHistory(ticker));
  }, [ticker]);

  useEffect(() => {
    if (!data || !ticker) return;
    const item: HistoryItem = {
      id: `${ticker}_${Date.now()}`,
      ticker,
      date: new Date().toISOString(),
      compositeScore: data.compositeScore,
      techScore: data.techScore,
      sentimentScore: data.sentimentScore,
      fundamentalScore: data.fundamentalScore,
      trend: data.trend,
      suggestionLabel: data.suggestion?.label,
      suggestionAction: data.suggestion?.action,
    };
    setHistory(prev => {
      const next = [item, ...prev.filter((h) => h.id !== item.id)];
      saveHistory(ticker, next);
      return next;
    });
  }, [data, ticker]);

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-40" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>趋势研究数据获取失败</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <span>{error.message}</span>
          <Button variant="outline" size="sm" onClick={() => refetch()} className="w-fit">
            <RefreshCw className="w-4 h-4 mr-1" /> 重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!data) return null;

  const trend = trendLabel(data.trend);
  const d = data.details;

  return (
    <div className="space-y-6">
      {/* AI 投资决策引擎：统一操作建议 */}
      {decisionLoading ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <Skeleton className="h-6 w-32 mx-auto mb-2" />
            <Skeleton className="h-4 w-48 mx-auto" />
          </CardContent>
        </Card>
      ) : decision ? (
        <DecisionPanel
          decision={decision}
          currentPositionPct={currentPositionPct}
          onInterpret={onInterpret}
          isLoadingInterpretation={isLoadingInterpretation}
          interpretation={interpretation}
        />
      ) : (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>暂无投资决策</AlertTitle>
          <AlertDescription className="text-xs">
            {decisionError ? `决策生成失败：${decisionError.message}` : "需要至少 30 个交易日历史数据才能生成决策"}
          </AlertDescription>
        </Alert>
      )}

      {/* 综合评分 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground">趋势研究综合评分（参考）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-end gap-4">
            <div className={`text-5xl font-bold ${scoreColor(data.compositeScore)}`}>
              {data.compositeScore}
            </div>
            <div className="pb-2">
              <Badge className={trend.color}>{trend.icon} <span className="ml-1">{trend.text}</span></Badge>
            </div>
          </div>
          <div className="h-3 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full ${scoreBg(data.compositeScore)}`}
              style={{ width: `${Math.max(0, Math.min(100, data.compositeScore))}%` }}
            />
          </div>
          {data.suggestion && (
            <div className={`p-3 rounded-lg border ${data.compositeScore >= 65 ? "bg-red-50 border-red-200" : data.compositeScore >= 45 ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"}`}>
              <div className="text-xs text-muted-foreground mb-1">趋势模型补充参考（{data.suggestion.label}）</div>
              <div className={`text-sm font-medium ${data.compositeScore >= 65 ? "text-red-700" : data.compositeScore >= 45 ? "text-amber-700" : "text-emerald-700"}`}>
                {data.suggestion.action}
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            技术 {data.techScore} × 45% + 情绪 {data.sentimentScore} × 25% + 基本面 {data.fundamentalScore} × 30%
          </p>
        </CardContent>
      </Card>

      {/* 三维度 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground">三维度得分</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ScoreBar label="技术面趋势" score={data.techScore} />
          <ScoreBar label="情绪面" score={data.sentimentScore} />
          <ScoreBar label="基本面" score={data.fundamentalScore} />
        </CardContent>
      </Card>

      {/* 计算过程 */}
      {data.calculation && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
              <Calculator className="w-4 h-4" /> 得分计算过程
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-2">
              <div className="font-medium">1. 综合分（加权求和后四舍五入）</div>
              <div className="pl-3 text-muted-foreground space-y-1">
                <div>
                  技术 {data.techScore} × 45% = {data.calculation.composite.techWeighted}
                </div>
                <div>
                  情绪 {data.sentimentScore} × 25% = {data.calculation.composite.sentimentWeighted}
                </div>
                <div>
                  基本面 {data.fundamentalScore} × 30% = {data.calculation.composite.fundamentalWeighted}
                </div>
                <div>
                  加权总和 = {data.calculation.composite.sum.toFixed(2)} → 四舍五入 ={" "}
                  <span className="font-bold text-foreground">{data.compositeScore}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-medium">2. 技术面趋势分（MA / ZigZag / 周期 / 量能）</div>
              <div className="pl-3 text-muted-foreground space-y-1">
                <div>
                  MA结构 {d.maScore} × 40% = {data.calculation.technical.maWeighted}
                </div>
                <div>
                  ZigZag波段 {d.zigzagScore} × 30% = {data.calculation.technical.zigzagWeighted}
                </div>
                <div>
                  周期疲劳 {d.cycleScore} × 20% = {data.calculation.technical.cycleWeighted}
                </div>
                <div>
                  量能确认 {d.volumeScore} × 10% = {data.calculation.technical.volumeWeighted}
                </div>
                <div>
                  加权总和 = {data.calculation.technical.sum.toFixed(2)} → 四舍五入 ={" "}
                  <span className="font-bold text-foreground">{data.techScore}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-medium">3. 基本面分（成长 × 40% + 盈利 × 35% + 财务安全 × 25%）</div>
              <div className="pl-3 text-muted-foreground space-y-1">
                <div>成长 {data.calculation.fundamental.growthScore}</div>
                <div>盈利 {data.calculation.fundamental.qualityScore}</div>
                <div>财务安全 {data.calculation.fundamental.valueScore}</div>
                <div>
                  综合 ={" "}
                  <span className="font-bold text-foreground">{data.fundamentalScore}</span>
                </div>
              </div>
            </div>

            {data.calculation.sentimentEvidence.length > 0 && (
              <div className="space-y-2">
                <div className="font-medium">4. 情绪面主要依据</div>
                <ul className="pl-3 text-muted-foreground list-disc list-inside space-y-1">
                  {data.calculation.sentimentEvidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 趋势细节 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground">当前趋势细节</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <Metric label="当前波段" value={d.currentTrend === "up" ? "上涨" : "下跌"} />
            <Metric label="持续交易日" value={`${d.currentTrendDays} 天`} />
            <Metric label="当前波段幅度" value={`${d.currentTrendReturnPct > 0 ? "+" : ""}${d.currentTrendReturnPct}%`} />
            <Metric label="MA60" value={d.maValues[60]?.toFixed(2) ?? "-"} />
            <Metric label="MA120" value={d.maValues[120]?.toFixed(2) ?? "-"} />
            <Metric label="ATR(14)" value={d.atr14.toFixed(2)} />
            <Metric label="高点结构" value={d.hhhl.highStructure} />
            <Metric label="低点结构" value={d.hhhl.lowStructure} />
            <Metric label="数据延迟" value={`${d.dataFreshnessDays} 天`} />
            {d.relativeStrengthPct !== null && (
              <Metric
                label="相对板块强弱（1日）"
                value={`${d.relativeStrengthPct > 0 ? "+" : ""}${d.relativeStrengthPct}%`}
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* 历史结论 */}
      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
            <History className="w-4 h-4" /> 历史结论
          </CardTitle>
          {history.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-red-600"
              onClick={() => {
                if (confirm("确定清空该股票的趋势研究历史记录？")) {
                  saveHistory(ticker, []);
                  setHistory([]);
                }
              }}
            >
              <Trash2 className="w-3 h-3 mr-1" /> 清空
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <div className="text-xs text-muted-foreground">暂无历史记录，每次查询后会自动保存。</div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {history.map((h) => {
                const hTrend = trendLabel(h.trend);
                return (
                  <div key={h.id} className="p-2 rounded border bg-muted/30 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-muted-foreground">{new Date(h.date).toLocaleString("zh-CN")}</span>
                      <Badge className={`text-[10px] ${hTrend.color}`}>{hTrend.icon} <span className="ml-1">{hTrend.text}</span></Badge>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`font-bold text-base ${scoreColor(h.compositeScore)}`}>{h.compositeScore}</span>
                      <span className="text-muted-foreground">技术 {h.techScore}</span>
                      <span className="text-muted-foreground">情绪 {h.sentimentScore}</span>
                      <span className="text-muted-foreground">基本面 {h.fundamentalScore}</span>
                    </div>
                    {h.suggestionLabel && (
                      <div className="mt-1 text-amber-700">{h.suggestionLabel}：{h.suggestionAction}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ScoreBar({ label, score }: { label: string; score: number }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-medium">{score}</span>
      </div>
      <Progress value={Math.max(0, Math.min(100, score))} className="h-2" />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="p-3 rounded-lg bg-muted/50">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}
