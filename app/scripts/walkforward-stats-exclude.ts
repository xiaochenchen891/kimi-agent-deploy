import fs from "node:fs";
import path from "node:path";
import { fetchMarketDailyHistory, computeMarketBreadth } from "../api/lib/momentum-pullback/fetcher";
import { runWalkForward } from "../api/lib/momentum-pullback/screener";
import type { ScreenerConfig } from "../api/lib/momentum-pullback/types";
const CACHE_DIR = path.resolve(".cache/tushare/market");
function readMaps(){ const raw=JSON.parse(fs.readFileSync(".cache/stock_basic.json","utf-8")); const names=new Map(), industries=new Map(); for(const [t,n] of raw.names||[]) names.set(String(t),String(n)); for(const [t,i] of raw.industries||[]) industries.set(String(t),String(i)); return {names,industries}; }
function getDates(s,e){ return fs.readdirSync(CACHE_DIR).filter(f=>f.endsWith(".json")).map(f=>f.replace(".json","")).filter(d=>d>=s&&d<=e).sort(); }
function shift3(dateStr){ const y=+dateStr.slice(0,4),m=+dateStr.slice(4,6),d=+dateStr.slice(6,8); const dt=new Date(y,m-1,d); dt.setMonth(dt.getMonth()-3); return `${dt.getFullYear()}${String(dt.getMonth()+1).padStart(2,'0')}${String(dt.getDate()).padStart(2,'0')}`; }
function avg(arr){ return arr.length?arr.reduce((a,b)=>a+b,0)/arr.length:0; }
async function main(){
  const start=process.argv[2]||"20250101"; const end=process.argv[3]||"20251231";
  const tradeDates=getDates(shift3(start),end);
  const marketBars=await fetchMarketDailyHistory(tradeDates,5);
  const {names,industries}=readMaps();
  const cfg:ScreenerConfig={tradeDate:tradeDates[0],universeSize:300,topCount:10,minSlopeAngle:40,lookbackDays:20,minVolumeExpansion:1.5,minBodySize:2,min10DayReturn:30,max10DayReturn:80,minTrendScore:60,stopLossPct:-5,takeProfitPct:0,weights:{trend:0.4,breakout:0.3,volume:0.2,sector:0.1},backtestDays:240,entryMode:"breakout",entryLookbackDays:20,entryBreakoutMult:1.001,excludeSt:true,minPrice:5,excludeLimitUp:true,exitMode:"nextOpen",minCloseToHighRatio:0.999,minTotalScore:75,minIndustryRankPct:40,minMarketAdvancerRatio:0.35,minAmount:100000000,maxEntryGapPct:3};
  const result=runWalkForward(marketBars,names,industries,cfg,tradeDates.filter(d=>d>=start&&d<=end));
  const openRets=result.signals.map(s=>s.openReturn); const n=openRets.length;
  const days=tradeDates.filter(d=>d>=start&&d<=end).length;
  console.log(`额外剔除涨停/买不到（excludeLimitUp=true）`);
  console.log(`区间交易日: ${days}`);
  console.log(`总信号数: ${n}`);
  console.log(`平均每天信号: ${(n/days).toFixed(2)}`);
  console.log(`胜率(开盘): ${(openRets.filter(r=>r>0).length/n*100).toFixed(1)}%`);
  console.log(`平均收益(开盘): ${avg(openRets).toFixed(2)}%`);
  console.log(`最大单笔回撤: ${Math.min(...openRets).toFixed(2)}%`);
}
main().catch(e=>{console.error(e);process.exit(1)});
