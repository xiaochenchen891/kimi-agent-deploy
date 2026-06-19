# 代码自查报告：信息输入与操作建议一致性

> 核查目标：确认“获取到的信息”和“推导出的操作建议”之间是否强相关、是否存在矛盾点。  
> 核查时间：2026-06-17  
> 代码基线：`/root/kimi-agent-deploy/app`

---

## 1. 核心数据流与决策链路

```
数据源
├── Tushare / 腾讯 / 东方财富 / 新浪  →  价格/成交量/基本面/新闻/板块/期货持仓
└── 用户输入  →  当前仓位、风险厌恶度

前端 Home.tsx
├── recalcFromHistory()     →  riskScore / predScore / entryZone / warnings / keyLevels
├── calcAlloc()             →  前端展示的 “AI 建议仓位%”
└── decisionInput useMemo   →  组装后调用 trpc.ai.analyzeStockDecision

后端 api/routers/ai.ts
├── analyzeTechnical()      →  技术面评分/趋势/关键价位
├── analyzeSentiment()      →  情绪面评分
├── analyzeFundamental()    →  基本面评分
└── makeDecision()          →  综合评分 → action / targetPositionPct / riskCheck

展示
├── DecisionPanel.tsx       →  actionLabel、目标仓位、关键价位、风控提示
└── AI 解读（可选）          →  generateStockInterpretation → Kimi/OpenAI
```

---

## 2. 强相关且无矛盾的链路（✅）

| 信息输入 | 推导逻辑 | 输出 | 一致性评估 |
|---|---|---|---|
| 价格/成交量/RSI/MACD/MA/乖离率/布林带 | `analyzeTechnical()` | 技术面评分、趋势、支撑/压力/加仓/减仓/清仓价 | ✅ 直接相关，逻辑闭合 |
| 板块涨跌/涨跌停/美股映射/新闻公告 | `analyzeSentiment()` | 情绪面评分与证据 | ✅ 直接相关 |
| ROE/毛利率/净利率/负债/现金流/业绩预告 | `analyzeFundamental()` | 成长/盈利/财务安全分与综合基本面分 | ✅ 直接相关 |
| 风险分/预警/组合仓位/止损价 | `checkRisk()` | riskCheck 提示与保守建议 | ✅ 输入与输出语义一致 |
| 市场综合分/涨跌家数/涨跌停数/个股涨跌幅 | `detectMarketStress()` | 市场压力等级与原因 | ✅ 直接相关 |
| 数据完整性/异常涨跌幅/数据源数量 | `checkDataQuality()` | healthy/置信度折扣 | ✅ 直接相关 |

---

## 3. 发现的弱相关或矛盾点

### 3.1 🔴 严重：主操作建议与风控建议可能完全相反

**位置**：`api/lib/analyzers/decision-engine.ts` → `makeDecision()`

**现象**：
- `makeDecision()` 返回的 `action` / `targetPositionPct` 来自 `actionFromScore(compositeScore, userPositionPct)`，仅根据三维综合分与用户仓位生成。
- `checkRisk()` 与 `applyMarketStress()` 的保守结果只写入 `riskCheck.suggestedAction` / `riskCheck.suggestedTargetPct`，**不覆盖**主建议。
- `DecisionPanel` 同时展示二者：主卡片写“强烈加仓 目标 90%”，风控卡片写“建议清仓至 0%”。

**矛盾示例**（已通过 decision-engine.test.ts 中的用例确认是“有意为之”）：
```ts
// 技术/情绪/基本面全多头，但 riskScore=85（严重超买）
result.action === "strong_buy"              // 主建议
result.riskCheck.suggestedAction === "sell" // 风控建议
```

**问题**：
1. 用户在同一界面看到两条相反的可执行建议，违背 `advisor.ts` 系统提示里“具体、可执行、无歧义”的要求。
2. `trigger`（触发条件）仍然基于原始 `decision.action` 生成。若风控建议清仓，但 `action=strong_buy`，触发条件会写“回调至加仓点加仓”，与风控提示冲突。
3. `riskLevelFromScore()` 只依据 `compositeScore` 与 `technical.score`，**完全不使用 `riskContext.riskScore`**。可能出现“风险等级：低”但同时存在 critical 预警（RSI 严重超买、顶背离等）的相悖展示。

**修复建议**：
- 方案 A（推荐）：在 `makeDecision()` 中增加“最终有效建议”字段，例如 `finalAction` / `finalTargetPositionPct`，默认等于主建议；当 `riskCheck.suggestedAction` 更保守或市场压力为 extreme 时，取 `riskCheck` 的结果。`DecisionPanel` 的“操作建议概览”应展示最终有效建议，原主建议可作为“模型原始信号”降级展示。
- 方案 B：保持当前软提示，但 `trigger` 必须根据 `riskCheck.suggestedAction` 生成，且 `riskLevel` 应融合 `riskContext.riskScore`（取二者较高者）。

---

### 3.2 🔴 严重：前端“AI 建议仓位”与后端“目标仓位”来自两套独立算法

**位置**：
- 前端：`src/lib/allocation.ts` → `calcAlloc()`
- 后端：`api/lib/analyzers/decision-engine.ts` → `makeDecision()`

**现象**：
- `calcAlloc()` 基于 `riskScore / bias5 / supportDist / userPct` 计算单个股票的 AI 建议仓位，上限 50%。
- `makeDecision()` 基于技术/情绪/基本面综合分 + 用户仓位 + 风险容忍度，可给出 0%–90% 的目标仓位。

**矛盾**：
- 同一个股票，前端滑块可能显示“AI 40%”，而 `DecisionPanel` 显示“目标仓位 75%”。
- `calcAlloc` 的产出还会喂给 `calcRiskAppetite`，影响 `recalcFromHistory` 的 `riskScore` 与 `entryZone`，形成循环。

**修复建议**：
- 统一仓位算法：让 `calcAlloc` 直接消费后端 `makeDecision().targetPositionPct`（或新增接口返回），或在后端新增组合级仓位分配接口。
- 若必须保留前端快速估算，应在 UI 上明确区分“组合分配参考”与“个股决策目标”，避免用户误认为二者应相等。

---

### 3.3 🟡 中等：同名函数对相同分数给出不同 action

**位置**：
- `api/lib/analyzers/decision-engine.ts`：`actionFromScore(score, userPct)`
- `api/lib/analyzers/arbitrator.ts`：`actionFromScore(score)`

**矛盾**：
| 分数区间 | decision-engine | arbitrator |
|---|---|---|
| 35–50 | hold/reduce（视仓位） | hold |
| < 35 | sell（若持仓>0） | reduce |

**问题**：信号仲裁器算出的 `conservativeAction` 与决策引擎的原始 action 在极端分数下语义不一致。虽然 `conservativeAction` 当前未被 `makeDecision` 使用，但未来若启用会造成冲突。

**修复建议**：
- 统一 action 映射表，或将仲裁器的 `actionFromScore` 重命名为 `conservativeActionFromScore` 并显式注释其与主映射的差异原因。

---

### 3.4 🟡 中等：风险分阈值在前端“建议操作区间”与后端风控中不一致

**位置**：
- 前端：`src/lib/risk.ts` → `recalcFromHistory()` 的 `entryZone`
- 后端：`api/lib/analyzers/decision-engine.ts` → `checkRisk()`

**矛盾**：
| riskScore | 前端 entryZone | 后端 checkRisk |
|---|---|---|
| ≥ 70 | “风险过高，不要进场” | “建议不再加仓” → hold |
| ≥ 85 | （同上） | “建议清仓或空仓观望” → sell |

**问题**：riskScore 70–85 区间，前端告诉用户“不要进场”，后端只建议“持有观望”。对空仓用户而言，这是两条不同的操作建议。

**修复建议**：
- 统一风险分阈值：建议以 `checkRisk()` 的 70/85 两档为准，前端 `entryZone` 同步为：
  - ≥ 85：清仓/空仓观望
  - 70–85：不再加仓（空仓观望，持仓可持有）
  - < 70：现有补仓区间逻辑

---

### 3.5 🟡 中等：`calcRiskAppetite` 与 `calcAlloc` 存在循环逻辑

**位置**：`src/lib/allocation.ts`

**现象**：
```ts
const aiPct = calcAlloc(stock, userPct);   // 基于 riskScore
const appetite = calcRiskAppetite(aiPct, userPct); // 基于 aiPct
const recalc = recalcFromHistory(stock, prices, vols, { riskAppetite: appetite });
// recalc.riskScore 被降低 → 下一次 calcAlloc 可能又变高
```

**问题**：AI 建议仓位高 → 风偏高 → riskScore 低 → 下次 AI 仓位更高。该正反馈可能放大偏差，尤其在边界数据上。

**修复建议**：
- 限制迭代次数，或把 `calcRiskAppetite` 的输入改为不依赖 `calcAlloc` 的独立指标（如 `predScore`、波动率、用户偏离度）。
- 在 `Home.tsx` 中确认当前只计算一次，而非循环触发；若存在循环触发，应拆分为独立状态。

---

### 3.6 🟢 轻微：`makeDecision` 兜底数据质量检查会误判

**位置**：`api/lib/analyzers/decision-engine.ts` 第 314 行

**现象**：
```ts
const effectiveDataQuality = dataQuality ?? checkDataQuality({ ticker: "", prices: [], volumes: [], close, ret1d: 0, sourceCount: 1 });
```

**问题**：当调用方未传 `dataQuality` 时，默认传入空数组，会必然触发“历史价格/成交量不足 30 天”、“仅有一个数据源”等 issue，导致 confidence 被错误乘以 0.7。

**修复建议**：
- 若未传 `dataQuality`，应直接认为 `healthy: true` 并使用传入的真实 `prices/volumes` 重新校验，或至少避免空数组兜底。

---

### 3.7 🟢 轻微：部分输入字段未被下游使用

**位置**：`api/lib/analyzers/technical.ts`

**现象**：
- `TechnicalInput` 包含 `bias20` 与 `ret20d`，但 `analyzeTechnical()` 的评分逻辑未使用二者。

**问题**：字段存在但无权重贡献，可能导致调用者误以为它们影响技术分。

**修复建议**：
- 移除未使用字段，或加入评分规则（如 `bias20 > 15` 扣技术等）。

---

### 3.8 🟢 轻微：CITIC 期货页 “hold” 被标为红色（偏多颜色）

**位置**：`src/pages/CITICFutures.tsx` 第 71–72 行

**现象**：`aiAction?.type === "buy" || aiAction?.type === "hold"` 都使用红色/看多样式。

**问题**：`hold` 语义为中性观望，不应与 `buy` 使用同一颜色，否则用户可能把“观望”误解为“做多”。

**修复建议**：
- 为 `hold` / `wait` 单独设置中性（蓝色/灰色）样式。

---

## 4. 验证结果

- `npm run check`（TypeScript 编译）：通过 ✅
- `npm run test`（82 个测试）：全部通过 ✅

当前测试覆盖了决策引擎、仲裁器、风控、仓位分配等模块，但测试用例本身验证了“主建议不覆盖风控建议”的行为（见 `decision-engine.test.ts` 第 92–111 行）。这意味着上述 3.1 的冲突在测试层面被固化为预期行为，需要在产品层面决定是否保留。

---

## 5. 修复优先级汇总

| 优先级 | 问题 | 建议文件 |
|---|---|---|
| P0 | 主建议与风控建议冲突 | `api/lib/analyzers/decision-engine.ts`、`src/components/decision-engine/DecisionPanel.tsx` |
| P0 | 前后端 AI 仓位算法不一致 | `src/lib/allocation.ts`、`api/routers/ai.ts`、`src/pages/Home.tsx` |
| P1 | riskScore 阈值前后端不一致 | `src/lib/risk.ts` |
| P1 | 同分不同 action | `api/lib/analyzers/arbitrator.ts` |
| P1 | 风偏与仓位循环 | `src/lib/allocation.ts`、`src/pages/Home.tsx` |
| P2 | 数据质量兜底误判 | `api/lib/analyzers/decision-engine.ts` |
| P2 | 未使用输入字段 | `api/lib/analyzers/technical.ts` |
| P2 | CITIC 期货 hold 颜色 | `src/pages/CITICFutures.tsx` |

---

## 6. 结论

- **整体相关性**：信息获取源 → 分析器 → 操作建议的链路总体上是强相关的，三维评分（技术/情绪/基本面）与风控、市场压力、数据质量都有明确输入-输出映射。
- **主要矛盾**：
  1. **“主建议”与“风控建议”同时展示且可能相反**，导致操作建议不唯一。
  2. **前端 AI 仓位与后端决策目标仓位来自两套算法**，数据同源但结论可能不同。
  3. **风险分阈值在前端 entryZone 与后端 checkRisk 中不一致**。
- 建议优先修复 P0/P1 项，使界面呈现给用户的最终操作建议单一、自洽、可执行。


---

# 第二轮自查补充（2026-06-17）

> 本轮重点：在修复“加仓点/跌破减仓”矛盾后，进一步扫描跨模块、跨前后端、prompt-vs-code 的类似矛盾点。

## 已修复状态的更新

- 3.1（主建议与风控建议冲突）已通过 `finalAction/finalTargetPositionPct` 修复 ✅
- “加仓点与跌破减仓阈值撞车”已通过 `stopLoss` 与一致性测试修复 ✅
- 当前测试总数：91 个全部通过

---

## 新发现的高严重程度矛盾

### 🔴 1. 两个“补仓区间”同时展示且可能不重叠

**位置**：
- `src/lib/levels.ts` → `src/components/PriceChart.tsx` 蓝色区
- `src/lib/risk.ts` → `src/pages/Home.tsx` “建议操作区间”

**现象**：
| 来源 | 计算基础 | 示例（close=110, support=100） |
|---|---|---|
| `levels.ts` 蓝色区 | `support * 0.995 ~ support * 1.005` | 99.5 – 100.5 |
| `risk.ts` entryZone | `close*0.96 ~ close*0.995` / `ma10` | 106.7 – 108.9 |

**矛盾**：同一股票详情页同时出现两个不同的“补仓区间”，用户不知道应以哪个为准。在上升趋势中两者可能完全不重叠。

**修复建议**：统一补仓区间来源。建议让 `entryZone` 直接消费 `levels.addZoneLow/addZoneHigh`，或让 `calcKeyLevels` 返回的区间与 `risk.ts` 对齐。

---

### 🔴 2. 前端“AI 建议仓位”与后端“目标仓位”仍是两套独立算法

**位置**：
- 前端：`src/lib/allocation.ts` → `src/pages/Home.tsx` 仓位调整 tab
- 后端：`api/lib/analyzers/decision-engine.ts` → `DecisionPanel.tsx`

**现象**：
- 前端 `calcAlloc` 给出的是“组合权重”（5–50%，组合总和 100%）。
- 后端 `makeDecision` 给出的是“个股目标仓位”（0–100%）。

**矛盾**：同一个股票，用户可能在仓位调整 tab 看到“AI 建议 25% / 建议加 5%”，在决策面板看到“目标仓位 50%”。两者单位都是 %，但含义不同，造成混淆。

**修复建议**：
- 方案 A：让前端仓位调整直接展示后端的 `finalTargetPositionPct`。
- 方案 B：在 UI 上明确区分“组合权重”与“个股目标仓位”，不再使用同一单位混排。

---

### 🔴 3. 风险分阈值前后端不一致（entryZone vs checkRisk）

**位置**：
- 前端：`src/lib/risk.ts:141-148`
- 后端：`api/lib/analyzers/decision-engine.ts:229-240`

**现象**：
| riskScore | 前端 entryZone | 后端 checkRisk |
|---|---|---|
| 50–69 | “等回调到 MA10 附近再考虑” | 不限制，仍可能 buy/strong_buy |
| ≥ 70 | “风险过高，不要进场” | buy → hold；≥85 → sell |

**矛盾**：`riskScore=60` 时，前端让用户“等回调”，后端可能直接给出“加仓”。

**修复建议**：统一阈值。建议以 `checkRisk` 的 70/85 两档为准，前端 entryZone 同步为：
- ≥85：清仓/空仓观望
- 70–85：不再加仓（空仓观望，持仓可持有）
- <70：现有补仓区间逻辑

---

### 🔴 4. 市场压力检测：后端 detector 实际未运行

**位置**：
- 前端：`src/pages/Home.tsx:579-599`
- 后端：`api/lib/analyzers/market-stress.ts:17-54`

**现象**：
- `detectMarketStress` 只在测试中被调用，生产代码中未被 `ai.ts` 使用。
- 前端计算 marketStress 时漏掉了后端规则：`upCount / downCount < 0.3` → extreme。

**矛盾**：若市场普涨/跌比极端（如 800 涨 / 3000 跌），前端可能传 `normal/elevated`，后端自己的算法会判 `extreme`，但后端代码没跑。

**修复建议**：
- 方案 A：删除前端计算，由后端 `detectMarketStress` 统一计算（推荐，避免前后端规则分叉）。
- 方案 B：前端补齐 `upCount/downCount` 规则，与后端完全一致。

---

### 🔴 5. LLM 提示词要求与生产数据不一致

**位置**：
- `api/lib/advisor.ts:28-59` 系统提示
- `api/routers/ai.ts:426-435` `generateStockInterpretation`
- `api/routers/ai.ts:503-527` `generateFuturesAdvice`

**现象**：
- 提示词要求“个股分析时必须结合 `marketContext` 和 `newsContext`”。
- 但生产上真正被调用的 `generateStockInterpretation` 只传入 `DecisionOutput`，没有 `marketContext`/`newsContext`。
- `generateFuturesAdvice` 用同一份 A 股提示词去分析股指期货持仓数据，提示词里的板块、涨停、美股映射、股吧热帖等字段输入里都没有。

**矛盾**：LLM 被要求基于它没有的数据做判断，导致解读质量不可控，也可能出现幻觉。

**修复建议**：
- 为 `generateStockInterpretation` 单独写一个基于 `DecisionOutput` 的短提示词，不再套用个股分析提示词。
- 为 `generateFuturesAdvice` 写一个期货专用提示词。
- 为 `generateStockAdvice` / `generatePortfolioAdvice` 决定是否保留或删除（当前前端未调用）。

---

### 🔴 6. LLM 输出校验严重不足

**位置**：`api/lib/advisor.ts:130-133`

**现象**：代码只校验 `summary` 和 `actions` 是数组，但提示词要求：
- `confidence` 为 0–100 整数
- `riskLevel` 为 low/medium/high
- `dataEvidence` 存在
- `wait` 类型必须带 `trigger`
- 组合分析 action 必须带 `positionPct`

这些都没有被校验。LLM 可能返回违反自身约束的 JSON，代码仍会通过。

**修复建议**：用 Zod 对 `AIAdvice` 做运行时校验，包括条件必填字段。

---

## 新发现的中等严重程度矛盾

### 🟡 7. `hold` trigger 文案假设市场处于上升趋势

**位置**：`api/lib/analyzers/decision-engine.ts:413`

**现象**：`hold` 动作在 `score < 65` 时也会触发（震荡或偏空），但 trigger 写“上升趋势中拿住”。

**矛盾**：当市场震荡或偏空时，trigger 文案与实际情况不符。

**修复建议**：按 `compositeScore` 区间生成不同的 hold 文案：
- score ≥ 65：上升趋势中拿住
- 50–65：震荡整理，观望为主
- 35–50：弱势震荡，控制仓位
- < 35：空仓观望

---

### 🟡 8. 同分不同 action：`arbitrator.ts` 与 `decision-engine.ts` 映射不一致

**位置**：
- `api/lib/analyzers/decision-engine.ts:45`
- `api/lib/analyzers/arbitrator.ts:24`

**现象**：
| 分数 | decision-engine | arbitrator |
|---|---|---|
| 35–49 | reduce / hold | hold |
| < 35 | sell / hold | reduce |

**矛盾**：同一分数在仲裁器和主引擎中可能得到不同动作；仲裁器的 `conservativeAction` 在极端看跌时反而不如主引擎保守（无法输出 sell）。

**修复建议**：统一 `actionFromScore` 映射，或重命名仲裁器版本并注释差异原因。

---

### 🟡 9. `actionToPrediction` 把 `hold` 转成看涨/看跌

**位置**：`api/routers/ai.ts:17-21`

**现象**：`hold` 动作按 `compositeScore >= 50` 转成“看涨”或“看跌”。

**矛盾**：中性动作被持久化为方向性预测，影响后续准确率统计口径。

**修复建议**：为 `hold` 单独持久化“中性”或“观望”，不参与涨跌正确率计算。

---

### 🟡 10. 回测使用独立的动作阈值

**位置**：`api/lib/analyzers/backtest.ts:73-85`

**现象**：回测在 score ≥ 55 就开始加仓，而主引擎要 ≥ 65；两者阈值体系不同。

**矛盾**：回测展示的“适合做T”结论可能与决策面板的真实信号不同步。

**修复建议**：让回测 `targetTacticalFromScore` 与主引擎 `actionFromScore`  thresholds 对齐，或明确说明回测使用了更灵敏的参数。

---

### 🟡 11. CITIC 期货页把 `hold` 标为红色偏多颜色

**位置**：`src/pages/CITICFutures.tsx:71-72`

**现象**：`type === "buy" || type === "hold"` 都使用红色/看多样式。

**矛盾**：`hold` 是中性观望，不应与 `buy` 同色。

**修复建议**：为 `hold` / `wait` 设置中性（蓝/灰）样式。

---

### 🟡 12. `AIAdvice.type` 与 `ActionType` 词汇不一致

**位置**：
- `api/lib/advisor.ts:6`：`"buy" | "hold" | "reduce" | "sell" | "wait"`
- `src/types/decision.ts:1`：`"strong_buy" | "buy" | "hold" | "reduce" | "sell"`

**现象**：LLM 输出可能包含 `wait`（不在 ActionType 中），也可能缺少 `strong_buy`。

**矛盾**：CITICFutures 组件没处理 `strong_buy`；若 LLM 返回 `wait`，需要额外判断 `unavailable` 字段。

**修复建议**：统一词汇表，或在消费端做显式映射/兜底。

---

## 新发现的低严重程度问题

### 🟢 13. `PriceChart` 橙色同时用于止损线和突破区

**位置**：`src/components/PriceChart.tsx:41,117,149,196`

**现象**：橙色线标注止损，橙色区标注“突破压力”。

**问题**：同一颜色同时代表“止损卖出”和“向上突破”，视觉语义混淆。

**修复建议**：止损线改用红色/紫色， breakout 区保持橙色。

---

### 🟢 14. `dist/boot.js` 是过期构建产物

**位置**：`dist/boot.js:62189`

**现象**：`dist/boot.js` 中 `actionFromScore` 的阈值/目标仓位与当前源码不一致。

**风险**：若生产直接跑 `dist/boot.js`，部署逻辑与源码不同。

**修复建议**：重新构建 `npm run build`，或在生产部署流程中强制构建而非使用仓库里的 dist。

---

## 本轮修复优先级建议

| 优先级 | 问题 | 建议文件 |
|---|---|---|
| P0 | 两个“补仓区间”矛盾 | `src/lib/risk.ts`、`src/lib/levels.ts`、`src/pages/Home.tsx` |
| P0 | 前后端 AI 仓位算法不一致 | `src/lib/allocation.ts`、`src/pages/Home.tsx`、`api/routers/ai.ts` |
| P0 | 风险分阈值前后端不一致 | `src/lib/risk.ts` |
| P0 | 市场压力检测后端未运行 | `api/routers/ai.ts`、`src/pages/Home.tsx` |
| P0 | LLM 提示词与生产数据不一致 | `api/lib/advisor.ts`、`api/routers/ai.ts` |
| P0 | LLM 输出缺少校验 | `api/lib/advisor.ts` |
| P1 | `hold` trigger 假设上升趋势 | `api/lib/analyzers/decision-engine.ts` |
| P1 | 同分不同 action | `api/lib/analyzers/arbitrator.ts` |
| P1 | `hold` 被持久化为看涨/看跌 | `api/routers/ai.ts` |
| P1 | 回测阈值与主引擎不一致 | `api/lib/analyzers/backtest.ts` |
| P2 | CITIC hold 颜色 | `src/pages/CITICFutures.tsx` |
| P2 | PriceChart 颜色语义 | `src/components/PriceChart.tsx` |
| P2 | dist/boot.js 过期 | 重新构建 / CI 流程 |

---

## 结论

修复第一轮 P0 问题后，系统的主要矛盾已从“单界面内建议相反”转移到“跨模块/跨前后端的语义分叉”。

**最应优先处理的前 3 项**：
1. **统一补仓区间来源**（避免同一页面两个不同买入区间）。
2. **统一前后端仓位语义**（避免“AI 建议 25%”与“目标仓位 50%”共存）。
3. **统一风险分阈值**（避免“等回调”与“加仓”同时出现）。

建议先集中修完这 3 项，再处理 LLM 提示词和回测阈值等相对独立的问题。
