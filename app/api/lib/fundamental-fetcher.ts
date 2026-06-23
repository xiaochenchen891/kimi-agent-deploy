/**
 * 基本面数据获取
 * 封装 Tushare 财务指标、业绩预告、业绩快报接口。
 */

import type { FundamentalData } from "./analyzers/fundamental";
import { getDataSourceConfig } from "./config/data-source-config";

const { baseUrl: TUSHARE_API_URL, timeoutMs: TUSHARE_TIMEOUT_MS } = getDataSourceConfig().tushare;

interface TushareResponse {
  code: number;
  msg?: string;
  data?: { fields: string[]; items: unknown[][] };
}

export async function callTushare(
  apiName: string,
  params: Record<string, unknown>,
  fields?: string,
): Promise<TushareResponse> {
  const token = process.env.TUSHARE_TOKEN;
  if (!token) throw new Error("TUSHARE_TOKEN 未配置");

  const body: Record<string, unknown> = { api_name: apiName, token, params };
  if (fields) body.fields = fields;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TUSHARE_TIMEOUT_MS);
  const res = await fetch(TUSHARE_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: ctrl.signal,
  });
  clearTimeout(timer);

  if (!res.ok) throw new Error(`Tushare HTTP ${res.status}`);
  const json = (await res.json()) as TushareResponse;
  if (json.code !== 0) throw new Error(`Tushare [${apiName}]: ${json.msg || "错误"}`);
  return json;
}

function parseRows<T>(resp: TushareResponse, mapper: (row: Record<string, unknown>) => T): T[] {
  const fields = resp.data?.fields ?? [];
  const items = resp.data?.items ?? [];
  return items.map((row) => {
    const record: Record<string, unknown> = {};
    fields.forEach((f, i) => {
      record[f] = row[i];
    });
    return mapper(record);
  });
}

function toNum(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export interface FetchFundamentalOptions {
  /** 严格模式：取不到最新财务指标时直接抛错，而不是返回中性分 */
  strict?: boolean;
}

export async function fetchFundamentalData(
  tsCode: string,
  options: FetchFundamentalOptions = {},
): Promise<FundamentalData> {
  const endDate = fmtDate(new Date());
  const startDate = fmtDate(new Date(Date.now() - 365 * 86400000));

  let latestIndicator: FundamentalData["latestIndicator"] = null;
  let forecast: FundamentalData["forecast"] = null;
  let express: FundamentalData["express"] = null;

  try {
    const indResp = await callTushare(
      "fina_indicator",
      { ts_code: tsCode, start_date: startDate, end_date: endDate },
      "ts_code,ann_date,end_date,q_sales_yoy,q_profit_yoy,q_opprofit_yoy,roe,grossprofit_margin,netprofit_margin,debt_to_assets,ocfps,eps",
    );
    const indicators = parseRows(indResp, (row) => ({
      ticker: String(row.ts_code ?? ""),
      annDate: String(row.ann_date ?? ""),
      endDate: String(row.end_date ?? ""),
      qSalesYoy: toNum(row.q_sales_yoy),
      qProfitYoy: toNum(row.q_profit_yoy),
      qOpProfitYoy: toNum(row.q_opprofit_yoy),
      roe: toNum(row.roe),
      grossprofitMargin: toNum(row.grossprofit_margin),
      netprofitMargin: toNum(row.netprofit_margin),
      debtToAssets: toNum(row.debt_to_assets),
      ocfps: toNum(row.ocfps),
      eps: toNum(row.eps),
    }));
    // 取最新一期
    indicators.sort((a, b) => Number(b.endDate) - Number(a.endDate));
    latestIndicator = indicators[0] ?? null;
  } catch (err) {
    console.warn(`[fundamental-fetcher] fina_indicator failed for ${tsCode}:`, (err as Error).message);
  }

  try {
    const fcResp = await callTushare(
      "forecast",
      { ts_code: tsCode, start_date: startDate, end_date: endDate },
      "ts_code,ann_date,end_date,type,p_change_min,p_change_max",
    );
    const forecasts = parseRows(fcResp, (row) => ({
      ticker: String(row.ts_code ?? ""),
      annDate: String(row.ann_date ?? ""),
      endDate: String(row.end_date ?? ""),
      type: String(row.type ?? ""),
      pChangeMin: toNum(row.p_change_min),
      pChangeMax: toNum(row.p_change_max),
    }));
    forecasts.sort((a, b) => Number(b.annDate) - Number(a.annDate));
    forecast = forecasts[0] ?? null;
  } catch (err) {
    console.warn(`[fundamental-fetcher] forecast failed for ${tsCode}:`, (err as Error).message);
  }

  try {
    const exResp = await callTushare(
      "express",
      { ts_code: tsCode, start_date: startDate, end_date: endDate },
      "ts_code,ann_date,end_date,revenue_yoy,profit_yoy",
    );
    const expresses = parseRows(exResp, (row) => ({
      ticker: String(row.ts_code ?? ""),
      annDate: String(row.ann_date ?? ""),
      endDate: String(row.end_date ?? ""),
      revenueYoy: toNum(row.revenue_yoy),
      profitYoy: toNum(row.profit_yoy),
    }));
    expresses.sort((a, b) => Number(b.annDate) - Number(a.annDate));
    express = expresses[0] ?? null;
  } catch (err) {
    console.warn(`[fundamental-fetcher] express failed for ${tsCode}:`, (err as Error).message);
  }

  if (options.strict && !latestIndicator) {
    throw new Error(`无法获取 ${tsCode} 的财务指标（fina_indicator），请检查 Tushare 权限或股票代码`);
  }

  return {
    ticker: tsCode,
    latestIndicator,
    forecast,
    express,
  };
}
