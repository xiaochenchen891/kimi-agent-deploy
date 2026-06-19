import { getMarketConfig } from "./config/market-config";
import { getDataSourceConfig } from "./config/data-source-config";

export interface TushareResponse {
  code: number;
  msg?: string;
  data?: { items: any[][] };
}

const { baseUrl: TUSHARE_API_URL } = getDataSourceConfig().tushare;

export async function callTushare(
  apiName: string,
  params: Record<string, any>,
  fields?: string,
): Promise<TushareResponse> {
  const token = process.env.TUSHARE_TOKEN;
  if (!token) throw new Error("TUSHARE_TOKEN 未配置");
  const body: Record<string, any> = { api_name: apiName, token, params };
  if (fields) body.fields = fields;

  const marketConfig = getMarketConfig();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), marketConfig.tushareTimeoutMs);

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
  if (!json.data?.items) throw new Error(`Tushare [${apiName}] 数据为空`);
  return json;
}
