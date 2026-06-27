import { useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ReferenceDot, ReferenceArea, ResponsiveContainer, Legend } from "recharts";
import { Card, CardContent } from "@/components/ui/card";

interface PriceData {
  date: string;
  close: number;
  ma5: number | null;
  ma10: number | null;
}

interface PriceChartProps {
  ticker: string;
  name: string;
  ma10: number;
  ma5: number;
  close: number;
  support: number;
  resistance: number;
  stopLoss: number;
  addLow: number;
  addHigh: number;
  hasAddZone: boolean;
  realtimePrice?: number;
  realtimeChangePct?: number;
  history?: { dates: string[]; closes: number[] };
}

function fmtDate(dateStr: string): string {
  // Accept YYYY-MM-DD or YYYYMMDD and return M/D
  const clean = dateStr.replace(/-/g, "");
  if (clean.length !== 8) return dateStr;
  return `${Number(clean.slice(4, 6))}/${Number(clean.slice(6, 8))}`;
}

const C_CLOSE = "#2563eb";
const C_MA5 = "#8b5cf6";
const C_MA10 = "#06b6d4";
const C_SUPPORT = "#16a34a";
const C_RESIST = "#dc2626";
const C_STOP = "#f97316";

export default function PriceChart({ ticker: _ticker, name, ma10: _ma10, ma5: _ma5, close, support, resistance, stopLoss, addLow, addHigh, hasAddZone, realtimePrice, realtimeChangePct, history }: PriceChartProps) {
  const displayPrice = realtimePrice || close;
  const isUp = (realtimeChangePct || 0) > 0;
  const isDown = (realtimeChangePct || 0) < 0;
  const [period, setPeriod] = useState<"1M" | "3M">("3M");

  // 关键价位由父组件统一传入（来自 calcKeyLevels），避免和决策面板/卡片不一致
  const levels = useMemo(
    () => ({ support, resistance, stopLoss, addLow, addHigh, hasAddZone }),
    [support, resistance, stopLoss, addLow, addHigh, hasAddZone]
  );

  // Build real historical data from the passed history.
  // If history is not available, fall back to a minimal placeholder series.
  const fullData: PriceData[] = useMemo(() => {
    if (history && history.dates.length > 0 && history.closes.length > 0) {
      const len = Math.min(history.dates.length, history.closes.length);
      const series: PriceData[] = [];
      for (let i = 0; i < len; i++) {
        const closes = history.closes.slice(Math.max(0, i - 4), i + 1);
        const closes10 = history.closes.slice(Math.max(0, i - 9), i + 1);
        series.push({
          date: fmtDate(history.dates[i]),
          close: history.closes[i],
          ma5: closes.length >= 5 ? closes.reduce((a, b) => a + b, 0) / closes.length : null,
          ma10: closes10.length >= 10 ? closes10.reduce((a, b) => a + b, 0) / closes10.length : null,
        });
      }
      // 有实时行情时，把最后一条收盘价线连到实时价，让走势图「跑」起来
      if (realtimePrice !== undefined && series.length > 0) {
        series[series.length - 1].close = realtimePrice;
      }
      return series;
    }

    // No real history: render a single current-price point rather than fabricating days.
    return [{
      date: fmtDate(new Date().toISOString().slice(0, 10)),
      close: displayPrice,
      ma5: null,
      ma10: null,
    }];
  }, [history, displayPrice, realtimePrice]);

  // 按周期切换：1M≈22个交易日，3M≈66个交易日
  const data = useMemo(() => {
    const limit = period === "1M" ? 22 : 66;
    if (fullData.length <= limit) return fullData;
    return fullData.slice(fullData.length - limit);
  }, [fullData, period]);

  if (data.length === 0) return null;

  const lastPt = data[data.length - 1];
  const allPrices = data.flatMap(d => [d.close, d.ma5 ?? Infinity, d.ma10 ?? Infinity]).filter(v => v !== Infinity);
  const minP = Math.min(...allPrices, levels.support, levels.stopLoss, levels.addLow);
  const maxP = Math.max(...allPrices, levels.resistance, levels.addHigh);
  const pad = (maxP - minP) * 0.15 || 1;

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-3">
        {/* ─── Header with Name + Realtime Price + Period Toggle + S/R Levels ─── */}
        <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <div>
              <div className="font-bold text-sm">{name}</div>
              {realtimePrice ? (
                <div className={`text-xs font-bold ${isUp ? "text-red-600" : isDown ? "text-emerald-600" : ""}`}>
                  实时 {realtimePrice.toFixed(2)}
                  {realtimeChangePct !== undefined && ` (${realtimeChangePct > 0 ? "+" : ""}${realtimeChangePct.toFixed(2)}%)`}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">昨收 {close.toFixed(2)}</div>
              )}
            </div>
            <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
              {(["1M", "3M"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition ${
                    period === p
                      ? "bg-white text-slate-800 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {p === "1M" ? "1个月" : "3个月"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 text-xs flex-wrap">
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />支撑 {levels.support.toFixed(2)}
            </span>
            {levels.hasAddZone && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-50 border border-cyan-200">
                <span className="w-2 h-2 rounded-full bg-cyan-500" />补仓 {levels.addLow.toFixed(2)}-{levels.addHigh.toFixed(2)}
              </span>
            )}
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200">
              <span className="w-2 h-2 rounded-full bg-orange-500" />止损 {levels.stopLoss.toFixed(2)}
            </span>
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-50 border border-red-200">
              <span className="w-2 h-2 rounded-full bg-red-500" />压力 {levels.resistance.toFixed(2)}
            </span>
          </div>
        </div>

        {/* ─── Chart ─── */}
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
            <YAxis
              tick={{ fontSize: 11 }}
              domain={[minP - pad, maxP + pad]}
              tickFormatter={(v: number) => v.toFixed(1)}
              width={45}
            />
            <Tooltip
              formatter={(value: number, name: string) => {
                if (name === "close") return [value.toFixed(2), "收盘价"];
                if (name === "ma5") return [value?.toFixed(2) ?? "-", "MA5"];
                if (name === "ma10") return [value?.toFixed(2) ?? "-", "MA10"];
                return [value, name];
              }}
              contentStyle={{ fontSize: 12, borderRadius: 8 }}
            />

            {/* Zone fills */}
            <ReferenceArea y1={levels.stopLoss} y2={levels.support} fill="#16a34a" fillOpacity={0.06} strokeOpacity={0} />
            <ReferenceArea y1={minP - pad} y2={levels.stopLoss} fill="#dc2626" fillOpacity={0.06} strokeOpacity={0} />
            <ReferenceArea y1={levels.resistance} y2={maxP + pad} fill="#f97316" fillOpacity={0.05} strokeOpacity={0} />
            {levels.hasAddZone && (
              <ReferenceArea y1={levels.addLow} y2={levels.addHigh} fill="#06b6d4" fillOpacity={0.12} stroke="#06b6d4" strokeOpacity={0.4} strokeDasharray="4 2" />
            )}

            {/* Reference Lines */}
            <ReferenceLine y={levels.support} stroke={C_SUPPORT} strokeDasharray="12 4 2 4" strokeWidth={2.5}
              label={{ value: `↗ 支撑 ${levels.support.toFixed(2)}`, position: "insideTopRight", fontSize: 10, fill: C_SUPPORT, fontWeight: "bold" }} />
            <ReferenceLine y={levels.resistance} stroke={C_RESIST} strokeDasharray="12 4 2 4" strokeWidth={2.5}
              label={{ value: `↘ 压力 ${levels.resistance.toFixed(2)}`, position: "insideBottomRight", fontSize: 10, fill: C_RESIST, fontWeight: "bold" }} />
            <ReferenceLine y={levels.stopLoss} stroke={C_STOP} strokeDasharray="6 3 3 3 3 3" strokeWidth={2}
              label={{ value: `✕ 止损 ${levels.stopLoss.toFixed(2)}`, position: "insideTopRight", fontSize: 10, fill: C_STOP, fontWeight: "bold" }} />

            {/* Current price dot - DYNAMIC */}
            <ReferenceDot x={lastPt.date} y={displayPrice} r={6} fill={C_CLOSE} stroke="white" strokeWidth={2}
              label={{ value: `现价 ${displayPrice.toFixed(2)}`, position: "top", fontSize: 10, fill: C_CLOSE, fontWeight: "bold" }} />

            {/* Price lines */}
            <Line type="monotone" dataKey="close" name="close" stroke={C_CLOSE} strokeWidth={2.5}
              dot={{ r: 2.5, fill: C_CLOSE, strokeWidth: 0 }} activeDot={{ r: 5, fill: C_CLOSE, stroke: "white", strokeWidth: 2 }} />
            <Line type="monotone" dataKey="ma5" name="ma5" stroke={C_MA5} strokeWidth={1.5} strokeDasharray="4 2" dot={false} connectNulls />
            <Line type="monotone" dataKey="ma10" name="ma10" stroke={C_MA10} strokeWidth={1.5} strokeDasharray="2 2" dot={false} connectNulls />

            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
              formatter={(value: string) => {
                if (value === "close") return `收盘价 (现价 ${displayPrice.toFixed(2)})`;
                if (value === "ma5") return "MA5";
                if (value === "ma10") return "MA10";
                return value;
              }} />
          </LineChart>
        </ResponsiveContainer>

        {/* Zone legend */}
        <div className="mt-2 pt-2 border-t grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
          <div className="flex items-center gap-1 text-emerald-700">
            <div className="w-3 h-3 rounded-sm bg-emerald-100 border border-emerald-300" />绿色区：支撑-止损
          </div>
          {levels.hasAddZone && (
            <div className="flex items-center gap-1 text-cyan-700">
              <div className="w-3 h-3 rounded-sm bg-cyan-100 border border-cyan-300" />蓝色区：适合补仓
            </div>
          )}
          <div className="flex items-center gap-1 text-red-700">
            <div className="w-3 h-3 rounded-sm bg-red-100 border border-red-300" />红色区：跌破止损
          </div>
          <div className="flex items-center gap-1 text-orange-700">
            <div className="w-3 h-3 rounded-sm bg-orange-50 border border-orange-300" />橙色区：突破压力
          </div>
          <div className="flex items-center gap-1 text-gray-600">
            <div className="w-3 h-3 rounded-sm bg-gray-100 border border-gray-300" />中间区：持仓观望
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
