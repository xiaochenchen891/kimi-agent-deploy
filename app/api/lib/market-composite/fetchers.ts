import { callTushare } from "../tushare";
import { getRecentTradeDates } from "../trade-calendar";
import { getLimitUpDownCounts } from "../market-data-cache";
import { fetchEastmoneyCITICHoldings, fetchTushareCITICHoldings } from "../../routers/stock";
import type { RawDimension } from "./types";

export { getRecentTradeDates };

export async function fetchCITICFutures(date: string): Promise<RawDimension> {
  const tradeDate = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  try {
    let data = await fetchEastmoneyCITICHoldings(tradeDate);
    if (!data) {
      data = await fetchTushareCITICHoldings(date);
    }
    if (!data) {
      return { value: 0, unit: "手", status: "error", evidence: "无法获取中信期指持仓" };
    }
    const net =
      data.ifLong -
      data.ifShort +
      data.icLong -
      data.icShort +
      data.imLong -
      data.imShort +
      data.ihLong -
      data.ihShort;
    return {
      value: net,
      unit: "手",
      status: "ok",
      evidence: `中信期指净持仓 ${net > 0 ? "+" : ""}${(net / 10000).toFixed(1)} 万手`,
    };
  } catch (e: any) {
    console.warn("[market-composite] 中信期指失败:", e.message);
    return { value: 0, unit: "手", status: "error", evidence: "中信期指数据获取失败" };
  }
}

export async function fetchNorthbound(date: string): Promise<RawDimension> {
  try {
    const res = await callTushare("moneyflow_hsgt", { trade_date: date }, "trade_date,north_money");
    const items = res.data?.items || [];
    if (items.length === 0) {
      return { value: 0, unit: "百万元", status: "error", evidence: "北向资金数据为空" };
    }
    const net = Number(items[0][1]) || 0;
    return {
      value: net,
      unit: "百万元",
      status: "ok",
      evidence: `北向资金净流入 ${net > 0 ? "+" : ""}${(net / 10000).toFixed(1)} 亿元`,
    };
  } catch (e: any) {
    console.warn("[market-composite] 北向资金失败:", e.message);
    return { value: 0, unit: "百万元", status: "error", evidence: "北向资金数据获取失败" };
  }
}

export async function fetchMargin(date: string): Promise<RawDimension> {
  try {
    const res = await callTushare("margin", { trade_date: date }, "trade_date,exchange_id,rzye");
    const items: any[] = res.data?.items || [];
    const total = items
      .filter((it) => ["SSE", "SZSE"].includes(String(it[1]).toUpperCase()))
      .reduce((sum, it) => sum + (Number(it[2]) || 0), 0);
    if (total === 0) {
      return { value: 0, unit: "元", status: "error", evidence: "融资余额数据为空" };
    }
    return {
      value: total,
      unit: "元",
      status: "ok",
      evidence: `两市融资余额 ${(total / 1e8).toFixed(0)} 亿元`,
    };
  } catch (e: any) {
    console.warn("[market-composite] 融资融券失败:", e.message);
    return { value: 0, unit: "元", status: "error", evidence: "融资融券数据获取失败" };
  }
}

export async function fetchFuturesBasis(date: string): Promise<RawDimension> {
  try {
    const [ifRes, icRes, hs300Res, zz500Res] = await Promise.all([
      callTushare("fut_daily", { ts_code: "IF.CFX", trade_date: date }, "trade_date,close"),
      callTushare("fut_daily", { ts_code: "IC.CFX", trade_date: date }, "trade_date,close"),
      callTushare("index_daily", { ts_code: "399300.SZ", trade_date: date }, "trade_date,close"),
      callTushare("index_daily", { ts_code: "399905.SZ", trade_date: date }, "trade_date,close"),
    ]);
    const ifClose = Number(ifRes.data?.items?.[0]?.[1]);
    const icClose = Number(icRes.data?.items?.[0]?.[1]);
    const hs300 = Number(hs300Res.data?.items?.[0]?.[1]);
    const zz500 = Number(zz500Res.data?.items?.[0]?.[1]);
    if (!ifClose || !icClose || !hs300 || !zz500) {
      return { value: 0, unit: "%", status: "error", evidence: "期指或指数收盘价缺失" };
    }
    const ifBasis = ((ifClose - hs300) / hs300) * 100;
    const icBasis = ((icClose - zz500) / zz500) * 100;
    const avgBasis = (ifBasis + icBasis) / 2;
    return {
      value: avgBasis,
      unit: "%",
      status: "ok",
      evidence: `IF 基差 ${ifBasis.toFixed(2)}%，IC 基差 ${icBasis.toFixed(2)}%`,
    };
  } catch (e: any) {
    console.warn("[market-composite] 期指基差失败:", e.message);
    return { value: 0, unit: "%", status: "error", evidence: "期指基差数据获取失败" };
  }
}

export async function fetchMarketBreadth(date: string): Promise<RawDimension> {
  try {
    const { up, down } = await getLimitUpDownCounts(date);
    if (up === 0 && down === 0) {
      return { value: 0, unit: "ratio", status: "error", evidence: "市场涨跌家数为空" };
    }
    const ratio = down === 0 ? (up > 0 ? 999 : 0) : up / down;
    return {
      value: ratio,
      unit: "ratio",
      status: "ok",
      evidence: `涨停/上涨强势 ${up} 家，跌停/下跌强势 ${down} 家，涨跌比 ${ratio > 100 ? ">100" : ratio.toFixed(2)}`,
    };
  } catch (e: any) {
    console.warn("[market-composite] 市场广度失败:", e.message);
    return { value: 0, unit: "ratio", status: "error", evidence: "市场广度数据获取失败" };
  }
}
