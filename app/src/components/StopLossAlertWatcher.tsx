import { useStopLossAlert } from "@/hooks/useStopLossAlert";
import type { Stock } from "@/types/stock";

function AlertItem({ stock }: { stock: Stock }) {
  useStopLossAlert(stock);
  return null;
}

export function StopLossAlertWatcher({ stocks }: { stocks: Stock[] }) {
  return (
    <>
      {stocks.map((s) => (
        <AlertItem key={s.ticker} stock={s} />
      ))}
    </>
  );
}
