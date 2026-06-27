import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChevronDown } from "lucide-react";
import { backtestSignal, type PriceData } from "@/lib/backtest";

interface SignalBacktestProps {
  dates: string[];
  closes: number[];
  highs?: number[];
  lows?: number[];
  volumes?: number[];
}

export function SignalBacktest({ dates, closes, highs, lows, volumes }: SignalBacktestProps) {
  const data: PriceData[] = useMemo(() => {
    const len = Math.min(dates.length, closes.length);
    return Array.from({ length: len }, (_, i) => ({
      date: dates[i],
      close: closes[i],
      high: highs?.[i] ?? closes[i] * 1.01,
      low: lows?.[i] ?? closes[i] * 0.99,
      volume: volumes?.[i] ?? 1,
    }));
  }, [dates, closes, highs, lows, volumes]);

  const topResult = useMemo(() => backtestSignal("见顶观察", data, 365), [data]);
  const bottomResult = useMemo(() => backtestSignal("企稳观察", data, 365), [data]);

  const hasEnoughData = data.length >= 30;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm text-muted-foreground">信号历史回测（近一年）</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!hasEnoughData ? (
          <div className="text-xs text-muted-foreground">历史数据不足，无法生成有效回测。</div>
        ) : (
          <>
            <ResultRow title="见顶观察" result={topResult} />
            <ResultRow title="企稳观察" result={bottomResult} />
            <p className="text-[10px] text-slate-400 pt-1">
              * 回测统计信号触发后 5 个交易日的收益表现，样本量越大越具参考价值。
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function formatTriggerDate(dateStr: string): string {
  const clean = dateStr.replace(/-/g, "");
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return dateStr;
}

function ResultRow({ title, result }: { title: string; result: ReturnType<typeof backtestSignal> }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-3 text-xs">
      <div className="flex items-center justify-between mb-1">
        <span className="font-medium text-slate-700">{title}</span>
        <span className="text-[10px] text-slate-400">触发 {result.totalTriggers} 次</span>
      </div>
      <div className="grid grid-cols-2 gap-2 mb-1">
        <div>
          <span className="text-slate-400">胜率</span>
          <div className={`font-bold ${parseFloat(result.winRate) > 50 ? "text-red-600" : "text-emerald-600"}`}>
            {result.totalTriggers > 0 ? `${result.winRate}%` : "-"}
          </div>
        </div>
        <div>
          <span className="text-slate-400">平均收益</span>
          <div className={`font-bold ${parseFloat(result.avgReturn) > 0 ? "text-red-600" : "text-emerald-600"}`}>
            {result.totalTriggers > 0 ? `${result.avgReturn}%` : "-"}
          </div>
        </div>
      </div>
      <div className="text-[11px] text-slate-500">{result.conclusion}</div>

      {result.triggers.length > 0 && (
        <div className="mt-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-700 transition"
          >
            <ChevronDown className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`} />
            {open ? "收起明细" : `查看 ${result.triggers.length} 次触发时间点`}
          </button>

          {open && (
            <div className="mt-2 space-y-1 max-h-40 overflow-y-auto">
              {result.triggers.map((trigger, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between px-2 py-1 rounded bg-white text-[11px]"
                >
                  <span className="text-slate-600">{formatTriggerDate(trigger.date)}</span>
                  <span
                    className={`font-medium ${
                      trigger.returnPct > 0 ? "text-red-600" : trigger.returnPct < 0 ? "text-emerald-600" : "text-slate-500"
                    }`}
                  >
                    {trigger.returnPct > 0 ? "+" : ""}
                    {trigger.returnPct.toFixed(2)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
