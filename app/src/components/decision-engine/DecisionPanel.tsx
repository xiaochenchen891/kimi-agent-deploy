import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { TrendingUp, TrendingDown, Minus, AlertTriangle, Target, Zap, BarChart3, Newspaper, Building2, Sparkles, Clock, ShieldAlert, Database, Activity, ChevronDown } from "lucide-react";
import type { DecisionOutput, DecisionFactor } from "@/types/decision";
import { decisionPanelConfig, getScoreBgClass, getScoreColorClass } from "@/lib/config/ui-panels-config";
import { buildConditionalAdvice } from "@/lib/advice";

const ACTION_ICONS: Record<string, React.ReactNode> = {
  strong_buy: <TrendingUp className="w-4 h-4" />,
  buy: <TrendingUp className="w-4 h-4" />,
  hold: <Minus className="w-4 h-4" />,
  reduce: <TrendingDown className="w-4 h-4" />,
  sell: <AlertTriangle className="w-4 h-4" />,
};

function ScoreBar({ label, score, icon, missing }: { label: string; score?: number; icon: React.ReactNode; missing?: boolean }) {
  const color = score === undefined ? "bg-slate-300" : getScoreBgClass(score);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5 text-slate-600">
          {icon}
          <span>{label}</span>
        </div>
        <span className={`font-bold ${missing || score === undefined ? "text-amber-600" : "text-slate-700"}`}>
          {missing || score === undefined ? "未获取" : score}
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full ${color} transition-all`} style={{ width: score === undefined ? "0%" : `${score}%` }} />
      </div>
    </div>
  );
}

function PriceTag({ label, price, type }: { label: string; price: number; type: "buy" | "sell" | "neutral" }) {
  const color = type === "buy" ? "text-emerald-700 bg-emerald-50 border-emerald-200" : type === "sell" ? "text-rose-700 bg-rose-50 border-rose-200" : "text-slate-700 bg-slate-50 border-slate-200";
  return (
    <div className={`flex flex-col rounded border p-2 ${color}`}>
      <span className="text-[10px] opacity-80">{label}</span>
      <span className="text-sm font-bold">{price.toFixed(2)}</span>
    </div>
  );
}

function FactorTag({ factor }: { factor: DecisionFactor }) {
  const color =
    factor.direction === "bullish"
      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
      : factor.direction === "bearish"
      ? "bg-rose-50 border-rose-200 text-rose-700"
      : "bg-slate-50 border-slate-200 text-slate-700";
  return (
    <div className={`text-[11px] rounded border p-1.5 ${color}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          {decisionPanelConfig.dimensionLabels[factor.dimension] ?? factor.dimension}
        </span>
        <span className="font-bold">{factor.score}</span>
      </div>
      <div className="mt-0.5 opacity-90">{factor.text}</div>
      <div className={`mt-0.5 font-bold ${factor.contribution > 0 ? "text-emerald-600" : factor.contribution < 0 ? "text-rose-600" : "text-slate-500"}`}>
        {factor.contribution > 0 ? `+${factor.contribution}` : factor.contribution} 分
      </div>
    </div>
  );
}

function formatDataTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function secondsAgo(iso: string): number {
  return Math.round((Date.now() - new Date(iso).getTime()) / 1000);
}

export interface EmergencyAdvice {
  action: "EMERGENCY_REDUCE" | "STRONG_REDUCE";
  label: string;
  color: string;
  bg: string;
  schemes: Array<{ name: string; desc: string; color: "red" | "orange" | "green" | "yellow" }>;
}

export function getEmergencyAdvice(dailyChange: number | undefined, support?: number): EmergencyAdvice | null {
  if (dailyChange === undefined || dailyChange === null) return null;

  // 科创板/创业板 涨跌停 20%，-7% 以上为严重异常
  if (dailyChange <= -7) {
    return {
      action: "EMERGENCY_REDUCE",
      label: "🔴 紧急减仓",
      color: "#dc2626",
      bg: "#fef2f2",
      schemes: [
        { name: "A-止损", desc: `立即清仓，亏损锁定约 ${dailyChange}%`, color: "red" },
        { name: "B-分批减仓（推荐）", desc: "先减 50%，反弹再减 30%，跌破支撑清仓", color: "orange" },
        { name: "C-持仓观望", desc: `设移动止损 ${support ? support.toFixed(2) : ""} 元，跌破执行`, color: "green" },
      ],
    };
  }

  // 单日跌 5-7%：预警级别
  if (dailyChange <= -5) {
    return {
      action: "STRONG_REDUCE",
      label: "🟠 强烈减仓",
      color: "#ea580c",
      bg: "#fff7ed",
      schemes: [
        { name: "A-减仓一半", desc: "减仓 50% 避险", color: "orange" },
        { name: "B-减仓三分之一", desc: "减仓 30%，观察后续", color: "yellow" },
        { name: "C-持有", desc: "设止损位，密切观察", color: "green" },
      ],
    };
  }

  return null;
}

function buildEvidenceConclusion(decision: DecisionOutput, currentPositionPct?: number): string {
  const current = currentPositionPct ?? 0;
  const target = decision.finalTargetPositionPct;
  const delta = target - current;
  const actionLabel = decisionPanelConfig.actionMeta[decision.finalAction].label;
  const deltaText = delta > 0 ? `建议加仓 ${delta}%` : delta < 0 ? `建议减仓 ${Math.abs(delta)}%` : "建议维持当前仓位";

  const reasons: string[] = [];
  if (decision.arbitration.consistencyScore < decisionPanelConfig.consistency.low) {
    reasons.push(`多维信号严重分歧（一致性仅 ${decision.arbitration.consistencyScore}%）`);
  } else if (decision.arbitration.consistencyScore < decisionPanelConfig.consistency.medium) {
    reasons.push(`多维信号分歧（一致性 ${decision.arbitration.consistencyScore}%）`);
  }
  if (decision.marketStress.level !== "normal") {
    reasons.push(decisionPanelConfig.stressMeta[decision.marketStress.level].label);
  }
  if (decision.riskLevel === "high") {
    reasons.push("个股风险偏高");
  } else if (decision.riskLevel === "medium") {
    reasons.push("个股风险中等");
  }

  const reasonText = reasons.length > 0 ? `。${reasons.join("，")}` : "";
  return `结论：${actionLabel}，当前 ${current}% → 目标 ${target}%（${deltaText}${reasonText}）`;
}

interface DecisionPanelProps {
  decision: DecisionOutput;
  currentPositionPct?: number;
  interpretation?: { summary: string; dataEvidence: string[]; unavailable?: boolean } | null;
  isLoadingInterpretation?: boolean;
  onInterpret?: () => void;
}

export function DecisionPanel({ decision, currentPositionPct, interpretation, isLoadingInterpretation, onInterpret }: DecisionPanelProps) {
  const [open, setOpen] = useState(true);
  const meta = { ...decisionPanelConfig.actionMeta[decision.finalAction], icon: ACTION_ICONS[decision.finalAction] };
  const originalMeta = { ...decisionPanelConfig.actionMeta[decision.action], icon: ACTION_ICONS[decision.action] };
  const stale = secondsAgo(decision.dataAt) > decisionPanelConfig.staleSeconds;
  const riskDiffers = decision.riskCheck.suggestedAction !== decision.action || decision.riskCheck.suggestedTargetPct !== decision.targetPositionPct;
  const finalDiffers = decision.finalAction !== decision.action || decision.finalTargetPositionPct !== decision.targetPositionPct;
  const riskMeta = { ...decisionPanelConfig.actionMeta[decision.riskCheck.suggestedAction], icon: ACTION_ICONS[decision.riskCheck.suggestedAction] };
  const stressMeta = decisionPanelConfig.stressMeta[decision.marketStress.level];

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-white overflow-hidden">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="w-full flex items-center justify-between p-3 text-left hover:bg-indigo-100/50 transition-colors"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <Zap className="w-4 h-4 text-indigo-600 flex-shrink-0" />
            <span className="text-sm font-bold text-indigo-700">投资决策引擎</span>
            <Badge variant="outline" className={`text-xs ${meta.bg} ${meta.color} border-current`}>
              {meta.icon}
              <span className="ml-1">{meta.label}</span>
            </Badge>
            <Badge variant="outline" className="text-xs border-indigo-400 text-indigo-600">
              置信度 {decision.confidence}%
            </Badge>
            <Badge variant="outline" className={`text-xs ${stale ? "border-amber-400 text-amber-600" : "border-slate-300 text-slate-600"}`}>
              <Clock className="w-3 h-3 mr-1" />
              {stale ? "数据可能滞后" : "刚刚更新"} · {formatDataTime(decision.dataAt)}
            </Badge>
          </div>
          <ChevronDown className={`w-5 h-5 text-indigo-400 transition-transform flex-shrink-0 ${open ? "rotate-180" : ""}`} />
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <CardContent className="pt-0 pb-3 px-3 space-y-3">
        {/* 市场状态横幅 */}
        {decision.marketStress.level !== "normal" && (
          <div className={`rounded-lg border p-2 flex items-start gap-2 ${stressMeta.bg} ${stressMeta.color}`}>
            <Activity className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold">{stressMeta.label}</div>
              <div>{decision.marketStress.reasons.join("；")}</div>
            </div>
          </div>
        )}

        {/* 操作建议概览 -- 数据质量提示已根据用户反馈移除 -- */}
        <div className={`rounded-lg border p-3 ${meta.bg}`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`font-bold ${meta.color}`}>{decision.finalActionLabel}</span>
              <Badge variant="outline" className="text-[10px]">当前仓位 {currentPositionPct ?? 0}%</Badge>
              <Badge variant="secondary" className="text-[10px]">个股目标仓位 {decision.finalTargetPositionPct}%</Badge>
            </div>
            <Badge variant="outline" className="text-[10px]">
              风险等级：{decision.riskLevel === "low" ? "低" : decision.riskLevel === "medium" ? "中" : "高"}
            </Badge>
          </div>
          <div className="mt-2 text-xs font-medium">📍 触发条件：{decision.trigger}</div>
          {(() => {
            const hasConflict = decision.arbitration.consistencyScore < decisionPanelConfig.consistency.medium;
            return (
              <div className="mt-2 text-xs font-medium">
                💡 交易计划：{buildConditionalAdvice(decision.finalAction, decision.levels, currentPositionPct ?? 0, hasConflict)}
              </div>
            );
          })()}
          {finalDiffers && (
            <div className="mt-2 text-[10px] text-slate-500">
              模型原始信号：{originalMeta.label}（目标 {decision.targetPositionPct}%），已按风控/市场压力调整为当前建议。
            </div>
          )}
        </div>

        {/* 风控软提示 */}
        {decision.riskCheck.messages.length > 0 && (
          <div className={`rounded-lg border p-3 ${riskDiffers ? "bg-rose-50 border-rose-200" : "bg-amber-50 border-amber-200"}`}>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 mb-1">
              <ShieldAlert className={`w-4 h-4 ${riskDiffers ? "text-rose-600" : "text-amber-600"}`} />
              <span>风控提示</span>
              {riskDiffers && (
                <Badge variant="outline" className={`text-[10px] ${riskMeta.bg} ${riskMeta.color} border-current`}>
                  风控建议：{riskMeta.label} 至 {decision.riskCheck.suggestedTargetPct}%
                </Badge>
              )}
              {finalDiffers && (
                <span className="text-[10px] text-rose-600 font-normal">已据此调整主建议</span>
              )}
            </div>
            <ul className="list-disc list-inside text-xs text-slate-700 space-y-0.5">
              {decision.riskCheck.messages.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 关键价位 */}
        <div>
          <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
            <Target className="w-3.5 h-3.5" />
            关键价位
          </div>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            <PriceTag label="加仓点" price={decision.levels.addPrice} type="buy" />
            <PriceTag label="减仓点" price={decision.levels.reducePrice} type="sell" />
            <PriceTag label="清仓点" price={decision.levels.exitPrice} type="sell" />
            <PriceTag label="支撑" price={decision.levels.support} type="neutral" />
            <PriceTag label="压力" price={decision.levels.resistance} type="neutral" />
            <PriceTag label="止损线" price={decision.levels.stopLoss} type="sell" />
          </div>
        </div>

        {/* 因子拆解 */}
        {decision.factors.length > 0 && (
          <div>
            <div className="text-xs font-bold text-slate-700 mb-2">决策因子拆解</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {decision.factors.map((f, i) => (
                <FactorTag key={i} factor={f} />
              ))}
            </div>
            {decision.arbitration.consistencyScore < decisionPanelConfig.consistency.medium && (
              <div className="mt-2 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-1.5">
                信号一致性 {decision.arbitration.consistencyScore}% · {decision.arbitration.reasons.join("；")}
              </div>
            )}
          </div>
        )}

        {/* 数据依据 - 可折叠方案 C */}
        {decision.evidence.length > 0 && (
          <DecisionEvidenceCollapsible decision={decision} currentPositionPct={currentPositionPct} meta={meta} />
        )}

        {/* AI 解读 */}
        {onInterpret && (
          <div className="border-t border-indigo-100 pt-3">
            <button
              type="button"
              onClick={onInterpret}
              disabled={isLoadingInterpretation}
              className="text-xs flex items-center gap-1 text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isLoadingInterpretation ? "AI 解读生成中..." : "生成 AI 自然语言解读"}
            </button>
            {interpretation && (
              <div className={`mt-2 text-xs rounded p-2 ${interpretation.unavailable ? "text-amber-900 bg-amber-50 border border-amber-200" : "text-indigo-900 bg-indigo-50"}`}>
                {interpretation.unavailable && (
                  <div className="flex items-center gap-1 font-bold text-amber-700 mb-1">
                    <AlertTriangle className="w-3 h-3" />
                    AI 解读不可用
                  </div>
                )}
                <div className="font-medium">{interpretation.summary}</div>
                {interpretation.dataEvidence.length > 0 && (
                  <div className={`mt-1 ${interpretation.unavailable ? "text-amber-700" : "text-indigo-700"}`}>
                    {interpretation.dataEvidence.join("；")}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
      </CollapsibleContent>
    </Collapsible>
  );
}



function DecisionEvidenceCollapsible({
  decision,
  currentPositionPct,
  meta,
}: {
  decision: DecisionOutput;
  currentPositionPct?: number;
  meta: { label: string; color: string; bg: string; icon: React.ReactNode };
}) {
  const [open, setOpen] = useState(false);

  // 从技术预警维度 evidence 中提取预警标签，用于关键信号摘要
  const warningDimension = decision.technicalBreakdown?.dimensions.find((d) => d.name === "技术预警");

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="w-full flex items-center justify-between p-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Database className="w-3.5 h-3.5" />
            <span>数据依据 / 得分拆解</span>
          </div>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="px-3 pb-3 space-y-3">
          {/* 结论 */}
          <div className={`text-sm font-bold ${meta.color} bg-white border border-current rounded p-2`}>
            {buildEvidenceConclusion(decision, currentPositionPct)}
          </div>

          {/* 三维度得分 */}
          <div className="space-y-2">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">三维度得分</div>
            <ScoreBar label="技术面" score={decision.dimension.technical} icon={<BarChart3 className="w-3 h-3" />} />
            <ScoreBar label="市场情绪面" score={decision.dimension.sentiment} icon={<Newspaper className="w-3 h-3" />} />
            <ScoreBar
              label="基本面"
              score={decision.dimension.fundamental}
              missing={decision.dimension.fundamental === undefined}
              icon={<Building2 className="w-3 h-3" />}
            />
          </div>

          {/* 综合得分公式 */}
          <div className="rounded bg-indigo-50 border border-indigo-100 p-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-indigo-700">综合得分</span>
              <span className="font-black text-indigo-700">{decision.compositeScore}</span>
            </div>
            <div className="text-[10px] text-indigo-600 mt-1 leading-relaxed">
              {decision.dimension.fundamental !== undefined
                ? `${decision.dimension.technical}×${Math.round((decision.weights?.technical ?? 0.45) * 100)}% + ${decision.dimension.sentiment}×${Math.round((decision.weights?.sentiment ?? 0.25) * 100)}% + ${decision.dimension.fundamental}×${Math.round((decision.weights?.fundamental ?? 0.30) * 100)}% ≈ ${decision.compositeScore}`
                : `${decision.dimension.technical}×${Math.round((decision.weights?.technical ?? 0.45) * 100)}% + ${decision.dimension.sentiment}×${Math.round((decision.weights?.sentiment ?? 0.25) * 100)}% ≈ ${decision.compositeScore}`}
            </div>
          </div>

          {/* 技术面拆解 */}
          {decision.technicalBreakdown && (
            <div className="space-y-2">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">技术面拆解</div>
              {decision.technicalBreakdown.dimensions.map((d, i) => (
                <div key={i} className="text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">{d.name}（{Math.round(d.weight * 100)}%）</span>
                    <span className="font-bold text-slate-700">{d.score === null ? "N/A" : d.score}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mt-0.5">
                    <div
                      className={`h-full ${d.score === null ? "bg-slate-300" : getScoreBgClass(d.score)}`}
                      style={{ width: `${d.score === null ? 0 : d.score}%` }}
                    />
                  </div>
                  {d.evidence && <div className="text-[10px] text-slate-500 mt-0.5">{d.evidence}</div>}
                </div>
              ))}
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 border-t border-slate-100 pt-1.5">
                <span>技术面综合</span>
                <span className={getScoreColorClass(decision.technicalBreakdown.total)}>
                  {decision.technicalBreakdown.total}
                </span>
              </div>
              {decision.dataIntegrity && decision.dataIntegrity.unavailable.length > 0 && (
                <div className="text-[10px] text-amber-700 bg-amber-50 border border-amber-100 rounded p-1.5 mt-1.5">
                  以下维度数据未获取，未参与综合分：{decision.dataIntegrity.unavailable.join("、")}
                </div>
              )}
            </div>
          )}

          {/* 关键信号摘要 */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">关键信号</div>
            {warningDimension && warningDimension.evidence && warningDimension.score !== null && warningDimension.score < 50 && (
              <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-100 rounded p-1.5">
                技术预警：{warningDimension.evidence}
              </div>
            )}
            {decision.riskCheck.messages.length > 0 && (
              <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded p-1.5">
                风控：{decision.riskCheck.messages.slice(0, 2).join("；")}
              </div>
            )}
            {decision.evidence
              .filter((e) =>
                decisionPanelConfig.evidenceKeywords.some((k) => e.includes(k)) &&
                decisionPanelConfig.evidenceExcludes.every((k) => !e.includes(k))
              )
              .slice(0, 3)
              .map((e, i) => (
                <div key={i} className="text-[11px] text-slate-600">• {e}</div>
              ))}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
