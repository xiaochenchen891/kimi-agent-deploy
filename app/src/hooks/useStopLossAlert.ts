import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Stock } from "@/types/stock";

interface UseStopLossAlertOptions {
  /** 触发后多久再次提醒（毫秒），默认 30 分钟 */
  cooldownMs?: number;
}

const notified = new Map<string, number>();

export function useStopLossAlert(stock: Stock | undefined, options: UseStopLossAlertOptions = {}) {
  const { cooldownMs = 30 * 60 * 1000 } = options;
  const lastPriceRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!stock) return;
    const price = stock.close;
    const stopLoss = stock.stopLoss ?? (stock.support ? stock.support * 0.97 : undefined);
    if (!stopLoss || stopLoss <= 0) return;

    const key = stock.ticker;
    const now = Date.now();
    const lastNotified = notified.get(key);
    const lastPrice = lastPriceRef.current;

    // 只有当当前价格跌破止损线，且上一次通知已超过冷却时间，且不是首次渲染时触发
    if (
      price <= stopLoss &&
      lastPrice !== undefined &&
      lastPrice > stopLoss &&
      (!lastNotified || now - lastNotified > cooldownMs)
    ) {
      notified.set(key, now);
      toast.error(`🚨 ${stock.name} 跌破止损线！`, {
        description: `当前 ${price.toFixed(2)} 元，止损位 ${stopLoss.toFixed(2)} 元，建议立即处理`,
        duration: 10000,
        action: {
          label: "查看",
          onClick: () => {
            // 页面滚动到顶部股票卡片区域，由用户自行操作
            window.scrollTo({ top: 0, behavior: "smooth" });
          },
        },
      });

      // 浏览器桌面通知（需用户授权）
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(`🚨 ${stock.name} 跌破止损线`, {
            body: `当前 ${price.toFixed(2)} 元，止损位 ${stopLoss.toFixed(2)} 元`,
            requireInteraction: true,
          });
        } catch { /* ignore */ }
      }
    }

    lastPriceRef.current = price;
  }, [stock, cooldownMs]);
}
