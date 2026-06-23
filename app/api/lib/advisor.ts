import { env } from "./env";
import { z } from "zod";

export const aiAdviceSchema = z.object({
  summary: z.string().min(1),
  actions: z.array(
    z.object({
      type: z.enum(["buy", "hold", "reduce", "sell", "wait"]),
      label: z.string().min(1),
      reasoning: z.string().min(1),
      positionPct: z.number().int().min(0).max(100).optional(),
      trigger: z.string().optional(),
      timeFrame: z.enum(["short", "medium", "long"]).optional(),
    })
  ).min(1),
  confidence: z.number().int().min(0).max(100),
  riskLevel: z.enum(["low", "medium", "high"]),
  dataEvidence: z.array(z.string()).min(1),
  unavailable: z.boolean().optional(),
});

export type AIAdvice = z.infer<typeof aiAdviceSchema>;

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: { message: string };
}

export type PromptType = "stock" | "portfolio" | "interpretation" | "futures";

const BULLISH_KEYWORDS = [
  "上涨", "涨", "上升", "增长", "强势", "突破", "放量", "金叉", "底背离", "偏多",
  "净流入", "增加", "超卖", "反弹", "回升", "走强", "多头排列", "买入信号", "看多",
];

const BEARISH_KEYWORDS = [
  "下跌", "跌", "下降", "减少", "弱势", "破位", "缩量", "死叉", "顶背离", "偏空",
  "净流出", "降低", "超买", "回调", "走弱", "空头排列", "卖出信号", "看空",
];

function scoreEvidence(evidence: string[]) {
  let bullish = 0;
  let bearish = 0;
  for (const text of evidence) {
    const lower = text.toLowerCase();
    const hasBullish = BULLISH_KEYWORDS.some((k) => lower.includes(k));
    const hasBearish = BEARISH_KEYWORDS.some((k) => lower.includes(k));
    if (hasBullish) bullish++;
    if (hasBearish) bearish++;
  }
  return { bullish, bearish, total: evidence.length };
}

/**
 * 校验 LLM 建议是否与 dataEvidence 方向一致。
 * 如果 dataEvidence 整体偏空但建议买入（或整体偏多但建议卖出/减仓），
 * 则降级为 wait，避免 AI 给出与数据矛盾的操作。
 */
export function validateAdviceConsistency(
  advice: AIAdvice,
  input: Record<string, unknown>,
  promptType: PromptType = "stock"
): AIAdvice {
  if (!advice.actions || advice.actions.length === 0) return advice;

  const primaryAction = advice.actions[0].type;
  const { bullish, bearish, total } = scoreEvidence(advice.dataEvidence);
  if (total === 0) return advice;

  // “整体偏空”：至少 2 条证据含空头关键词且没有任何多头关键词
  const stronglyBearish = bearish >= 2 && bullish === 0;
  // “整体偏多”：至少 2 条证据含多头关键词且没有任何空头关键词
  const stronglyBullish = bullish >= 2 && bearish === 0;

  const ticker = typeof input.ticker === "string" ? input.ticker : undefined;

  if (primaryAction === "buy" && stronglyBearish) {
    console.warn(
      `[advisor] consistency downgrade: promptType=${promptType} ticker=${ticker ?? ""} originalAction=${primaryAction} evidenceBearish=${bearish} evidenceBullish=${bullish}`
    );
    const original = advice.actions[0];
    return {
      ...advice,
      actions: [
        {
          type: "wait",
          label: "AI 原始建议与数据冲突，已降级为观望",
          reasoning: `原建议“${original.label}”与数据依据方向冲突（${original.reasoning}）。已按一致性校验规则降级为观望。`,
          trigger: "等待 dataEvidence 与操作建议方向一致后再操作",
          timeFrame: original.timeFrame,
        },
      ],
      confidence: Math.min(advice.confidence, 30),
      dataEvidence: [
        ...advice.dataEvidence,
        "一致性校验：dataEvidence 整体偏空，但原建议为买入，已降级为观望",
      ],
    };
  }

  if ((primaryAction === "sell" || primaryAction === "reduce") && stronglyBullish) {
    console.warn(
      `[advisor] consistency downgrade: promptType=${promptType} ticker=${ticker ?? ""} originalAction=${primaryAction} evidenceBearish=${bearish} evidenceBullish=${bullish}`
    );
    const original = advice.actions[0];
    return {
      ...advice,
      actions: [
        {
          type: "wait",
          label: "AI 原始建议与数据冲突，已降级为观望",
          reasoning: `原建议“${original.label}”与数据依据方向冲突（${original.reasoning}）。已按一致性校验规则降级为观望。`,
          trigger: "等待 dataEvidence 与操作建议方向一致后再操作",
          timeFrame: original.timeFrame,
        },
      ],
      confidence: Math.min(advice.confidence, 30),
      dataEvidence: [
        ...advice.dataEvidence,
        "一致性校验：dataEvidence 整体偏多，但原建议为卖出/减仓，已降级为观望",
      ],
    };
  }

  return advice;
}

function baseOutputSchema(): string {
  return `{
  "summary": "综合判断的一句话总结",
  "actions": [
    {
      "type": "buy|hold|reduce|sell|wait",
      "label": "操作建议文本，必须包含明确动作和仓位/比例，如'减仓至30%-50%'、'维持当前仓位观望'、'加仓至不超过20%'",
      "reasoning": "为什么给出这条建议，引用真实数据",
      "positionPct": 建议仓位百分比（0-100），持仓组合分析时必填；个股建议可不填,
      "trigger": "wait 时必填：触发条件，如'放量突破 MA20 且成交量大于5日均量1.5倍时加仓'；非 wait 可不填",
      "timeFrame": "short|medium|long 之一，分别对应短线（1-5天）、中线（1-4周）、长线（1个月以上）"
    }
  ],
  "confidence": 0-100 的整数,
  "riskLevel": "low|medium|high",
  "dataEvidence": ["数据依据1", "数据依据2"]
}`;
}

function getStockSystemPrompt(): string {
  return `你是一名严谨的 A 股投资顾问。请基于用户提供的真实市场数据，评估每项数据的投资价值，并给出具体、可执行、无歧义的操作建议。

要求：
1. 必须只使用用户提供的真实数据做判断，不得编造数据。
2. 对每项关键数据给出价值评估（正向/负向/中性）并简要说明。
3. 综合所有数据给出 1-3 条操作建议，每条建议必须包含：操作类型、具体动作描述、数据依据。
4. 输出必须是合法 JSON，格式如下：
${baseOutputSchema()}

注意：
- confidence 越高表示数据越支持该判断；数据矛盾或不足时应降低 confidence。
- 如果数据不足以给出明确建议，type 使用 "wait"，必须说明等待什么信号。
- 不要给出具体买入卖出价格，除非数据里包含明确的支撑/压力位。
- 持仓组合分析时：必须对比 userPct（用户当前仓位）和 aiPct（AI 建议仓位），给出明确的调仓动作和 target positionPct。
- label 必须直接可执行，避免出现"谨慎观察"、"逢低关注"等模糊表述，应改为"维持 XX% 仓位观望"、"回调至 MA20 附近加仓至 XX%"等。
- 个股分析时：必须结合用户提供的 marketContext（如有）和 newsContext（如有）评估资金情绪与消息催化，并在 dataEvidence 中明确引用。若未提供，不得编造。`;
}

function getInterpretationSystemPrompt(): string {
  return `你是一名严谨的 A 股投资顾问。请基于用户提供的规则化投资决策结果（DecisionOutput），生成一段自然、专业、可执行的投资建议解读。

要求：
1. 必须只使用用户提供的决策结果做判断，不得编造数据。
2. 对技术面、市场情绪面、基本面评分、风控提示以及决策结果中的 dim（乖离/RSI/连涨/量价/布林/MACD/KDJ/OBV/ADX 等 9 维风险分）、signals（技术信号）、riskFactors（风险因子）、predScore（预测评分）、entryZone（入场区/关键价位）给出简要解读。
3. 综合所有信息给出 1-3 条操作建议，每条建议必须包含：操作类型、具体动作描述、数据依据。
4. 输出必须是合法 JSON，格式如下：
${baseOutputSchema()}

注意：
- 输入中不包含 marketContext/newsContext，不要编造板块、新闻、公告等信息。
- 必须包含：综合判断、三维度分析摘要、dim 九维风险分解读、signals/riskFactors/predScore/entryZone 等前端聚合指标解读、具体操作建议（加仓点/减仓点/清仓点/目标仓位）、风险提示。
- label 必须直接可执行，避免出现"谨慎观察"、"逢低关注"等模糊表述。
- confidence 越高表示决策结果越一致；数据矛盾或分歧大时应降低 confidence。`;
}

function getFuturesSystemPrompt(): string {
  return `你是一名严谨的金融期货分析师。请基于用户提供的中信期货股指期货净持仓数据，评估多空力量，并给出具体、可执行的投资建议。

要求：
1. 必须只使用用户提供的期货持仓数据做判断，不得编造数据。
2. 关注总净持仓、各品种（IF/IC/IM/IH）净持仓变化、多空比、连续趋势天数等关键指标。
3. 综合所有数据给出 1-3 条操作建议，每条建议必须包含：操作类型、具体动作描述、数据依据。
4. 输出必须是合法 JSON，格式如下：
${baseOutputSchema()}

注意：
- 这是股指期货分析，不是个股分析，不要引入 A 股板块、涨停、个股新闻等信息。
- confidence 越高表示数据越支持该判断；数据矛盾或不足时应降低 confidence。
- 如果数据不足以给出明确建议，type 使用 "wait"，必须说明等待什么信号。
- label 必须直接可执行。`;
}

function getSystemPrompt(type: PromptType): string {
  switch (type) {
    case "interpretation":
      return getInterpretationSystemPrompt();
    case "futures":
      return getFuturesSystemPrompt();
    case "portfolio":
    case "stock":
    default:
      return getStockSystemPrompt();
  }
}

export async function generateAdvice(
  contextName: string,
  data: Record<string, unknown>,
  promptType: PromptType = "stock"
): Promise<AIAdvice | null> {
  const apiKey = env.openaiApiKey;
  const baseUrl = env.openaiBaseUrl.replace(/\/$/, "");
  const model = env.openaiModel;

  if (!apiKey) {
    console.warn("[advisor] KIMI_API_KEY / OPENAI_API_KEY not configured");
    return null;
  }

  const prompt = `【${contextName}】\n\n真实数据如下：\n${JSON.stringify(data, null, 2)}`;

  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt > 0) {
        const delay = Math.min(1000 * 2 ** attempt, 8000);
        console.log(`[advisor] retry ${attempt} after ${delay}ms`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: getSystemPrompt(promptType) },
            { role: "user", content: prompt },
          ],
          temperature: 0.3,
          max_tokens: 1200,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text();
        lastError = `LLM HTTP ${res.status}: ${text}`;
        console.warn(`[advisor] ${lastError}`);
        if (res.status === 429 || res.status >= 500) {
          continue;
        }
        return null;
      }

      const json = (await res.json()) as ChatCompletionResponse;
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        console.warn("[advisor] LLM returned empty content");
        return null;
      }

      // Extract JSON from possible markdown code block
      const match = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonText = match ? match[1].trim() : content.trim();

      const parsed = JSON.parse(jsonText);
      const validation = aiAdviceSchema.safeParse(parsed);
      if (!validation.success) {
        console.warn("[advisor] LLM output validation failed:", validation.error);
        return null;
      }

      return validateAdviceConsistency(validation.data, data, promptType);
    } catch (err: any) {
      lastError = err.message || String(err);
      console.warn(`[advisor] failed (attempt ${attempt}):`, lastError);
      if (lastError.includes("aborted") || lastError.includes("timeout")) {
        continue;
      }
      return null;
    }
  }

  console.warn("[advisor] all retries failed:", lastError);
  return null;
}

export function fallbackAdvice(reason: string): AIAdvice {
  return {
    summary: reason,
    actions: [{ type: "wait", label: "AI 服务不可用", reasoning: reason }],
    confidence: 0,
    riskLevel: "medium",
    dataEvidence: ["AI 服务未配置或调用失败，未产生真实建议"],
    unavailable: true,
  };
}
