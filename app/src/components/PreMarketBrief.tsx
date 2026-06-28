import { useEffect, useState, useCallback, useRef } from "react";
import { toast } from "sonner";
import type { Stock } from "@/types/stock";

interface PreMarketAlert {
  stock: string;
  code: string;
  riskLevel: "high" | "medium" | "low";
  reason: string;
  suggestion: string;
}

interface RiskCheck {
  riskLevel: "high" | "medium" | "low";
  reason: string;
  suggestion: string;
}

interface PreMarketBriefProps {
  holdings: Stock[];
  positions?: number[]; // 与 holdings 一一对应的仓位百分比
}

function checkSectorPerformance(stock: Stock, holdings: Stock[]): RiskCheck {
  const sector = stock.sector || "其他";
  const sectorStocks = holdings.filter((s) => (s.sector || "其他") === sector);
  if (sectorStocks.length === 0) return { riskLevel: "low", reason: "", suggestion: "" };
  const avgChange = sectorStocks.reduce((sum, s) => sum + s.ret1d, 0) / sectorStocks.length;
  if (avgChange <= -3) {
    return {
      riskLevel: "high",
      reason: `所属${sector}板块昨日平均大跌 ${avgChange.toFixed(2)}%`,
      suggestion: "板块整体走弱，开盘密切关注个股承接力",
    };
  }
  if (avgChange <= -1.5) {
    return {
      riskLevel: "medium",
      reason: `所属${sector}板块昨日回调 ${avgChange.toFixed(2)}%`,
      suggestion: "关注板块龙头是否企稳",
    };
  }
  return { riskLevel: "low", reason: "", suggestion: "" };
}

function checkTechnicalLevels(stock: Stock): RiskCheck {
  const price = stock.close;
  const ma20 = stock.ma20;
  if (price < ma20 * 0.95) {
    return {
      riskLevel: "medium",
      reason: `股价跌破20日均线 ${((1 - price / ma20) * 100).toFixed(1)}%`,
      suggestion: "趋势可能转弱， consider 减仓",
    };
  }
  if (stock.stopLoss && price <= stock.stopLoss * 1.02) {
    return {
      riskLevel: "high",
      reason: `股价接近止损线 ${stock.stopLoss.toFixed(2)} 元`,
      suggestion: "开盘若跌破止损位，建议果断执行风控",
    };
  }
  return { riskLevel: "low", reason: "", suggestion: "" };
}

function checkPositionSize(_stock: Stock, positionPct?: number): RiskCheck {
  if (positionPct === undefined || positionPct === null) return { riskLevel: "low", reason: "", suggestion: "" };
  if (positionPct > 50) {
    return {
      riskLevel: "high",
      reason: `单票仓位 ${positionPct}% 过高`,
      suggestion: "建议分散持仓，单票不超过30%",
    };
  }
  if (positionPct > 30) {
    return {
      riskLevel: "medium",
      reason: `单票仓位 ${positionPct}% 偏高`,
      suggestion: "注意控制风险集中度",
    };
  }
  return { riskLevel: "low", reason: "", suggestion: "" };
}

function checkCrashRisk(stock: Stock): RiskCheck {
  if (stock.ret1d <= -7) {
    return {
      riskLevel: "high",
      reason: `昨日暴跌 ${stock.ret1d.toFixed(2)}%，趋势急转`,
      suggestion: "开盘优先执行应急减仓方案",
    };
  }
  if (stock.ret1d <= -5) {
    return {
      riskLevel: "medium",
      reason: `昨日大跌 ${stock.ret1d.toFixed(2)}%，短期转弱`,
      suggestion: "关注开盘反抽力度，视情况减仓",
    };
  }
  return { riskLevel: "low", reason: "", suggestion: "" };
}

export function PreMarketBrief({ holdings, positions }: PreMarketBriefProps) {
  const [alerts, setAlerts] = useState<PreMarketAlert[]>([]);
  const [show, setShow] = useState(false);
  const hasGeneratedTodayRef = useRef(false);

  const generateBrief = useCallback(() => {
    const realHoldings = holdings.filter((s) => !s.isPlaceholder);
    const list: PreMarketAlert[] = [];

    realHoldings.forEach((stock, idx) => {
      const checks = [
        checkCrashRisk(stock),
        checkSectorPerformance(stock, realHoldings),
        checkTechnicalLevels(stock),
        checkPositionSize(stock, positions?.[idx]),
      ];

      checks.forEach((check) => {
        if (check.riskLevel !== "low") {
          list.push({
            stock: stock.name,
            code: stock.ticker,
            riskLevel: check.riskLevel,
            reason: check.reason,
            suggestion: check.suggestion,
          });
        }
      });
    });

    // 去重：同一只股票同一风险等级只保留一条
    const seen = new Set<string>();
    const deduped = list.filter((a) => {
      const key = `${a.code}-${a.reason}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    setAlerts(deduped);
    setShow(deduped.length > 0);

    if (deduped.length > 0) {
      toast.info("盘前风险简报已生成", {
        description: `发现 ${deduped.filter((a) => a.riskLevel === "high").length} 个高风险、${deduped.filter((a) => a.riskLevel === "medium").length} 个中风险预警`,
        duration: 8000,
      });
    }
  }, [holdings, positions]);

  useEffect(() => {
    // 每天早上 8:00 生成简报
    const scheduleNext = () => {
      const now = new Date();
      const target = new Date();
      target.setHours(8, 0, 0, 0);
      if (now > target) target.setDate(target.getDate() + 1);
      return target.getTime() - now.getTime();
    };

    const timeout = setTimeout(() => {
      generateBrief();
      hasGeneratedTodayRef.current = true;
    }, scheduleNext());

    return () => clearTimeout(timeout);
  }, [generateBrief]);

  useEffect(() => {
    // 开发/测试：首次挂载且当前时间在 8:00-9:30 之间立即生成一次
    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();
    if ((hour === 8 || (hour === 9 && minute < 30)) && !hasGeneratedTodayRef.current) {
      const timeout = setTimeout(() => {
        generateBrief();
        hasGeneratedTodayRef.current = true;
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [generateBrief]);

  if (!show) return null;

  const hasHigh = alerts.some((a) => a.riskLevel === "high");
  const highCount = alerts.filter((a) => a.riskLevel === "high").length;
  const mediumCount = alerts.filter((a) => a.riskLevel === "medium").length;

  return (
    <div
      className="fixed top-20 right-4 z-50 w-[380px] max-h-[500px] overflow-y-auto rounded-2xl bg-white shadow-2xl"
      style={{
        border: hasHigh ? "2px solid #dc2626" : "1px solid #e5e7eb",
      }}
    >
      <div
        className="flex items-center justify-between px-5 py-4 border-b"
        style={{
          background: hasHigh ? "#fef2f2" : "#fff7ed",
          borderColor: "#f3f4f6",
        }}
      >
        <div className="flex items-center gap-2">
          <span className="text-xl">📢</span>
          <span className="font-bold text-sm">盘前风险简报</span>
        </div>
        <button
          type="button"
          onClick={() => setShow(false)}
          className="text-slate-400 hover:text-slate-600 text-lg leading-none"
        >
          ✕
        </button>
      </div>

      <div className="p-4 space-y-3">
        <div className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
          发现 <span className="font-bold text-rose-600">{highCount}</span> 个高风险、
          <span className="font-bold text-orange-600">{mediumCount}</span> 个中风险预警
        </div>
        {alerts.map((alert, idx) => (
          <div
            key={idx}
            className="rounded-lg p-3 text-xs"
            style={{
              background: alert.riskLevel === "high" ? "#fef2f2" : alert.riskLevel === "medium" ? "#fff7ed" : "#f0fdf4",
              borderLeft: `4px solid ${
                alert.riskLevel === "high" ? "#dc2626" : alert.riskLevel === "medium" ? "#ea580c" : "#16a34a"
              }`,
            }}
          >
            <div className="flex items-center justify-between mb-1">
              <strong className="text-slate-800">{alert.stock} ({alert.code})</strong>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] text-white"
                style={{
                  background: alert.riskLevel === "high" ? "#dc2626" : alert.riskLevel === "medium" ? "#ea580c" : "#16a34a",
                }}
              >
                {alert.riskLevel === "high" ? "高风险" : alert.riskLevel === "medium" ? "中风险" : "低风险"}
              </span>
            </div>
            <div className="text-slate-700 mb-1">{alert.reason}</div>
            <div className="text-slate-500">💡 {alert.suggestion}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
