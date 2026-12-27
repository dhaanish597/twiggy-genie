export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AgentChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
}

export interface LlmStepResult {
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
}

export interface LlmProviderStatus {
  configured: boolean;
  primaryProvider: string | null;
  primaryModel: string | null;
  fallbackConfigured: boolean;
  fallbackProvider: string | null;
  fallbackModel: string | null;
}

export function getLlmProviderStatus(): LlmProviderStatus {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const fallbackKey = process.env.LLM_FALLBACK_API_KEY?.trim();
  const fallbackBaseUrl = process.env.LLM_FALLBACK_BASE_URL?.trim();

  return {
    configured: Boolean(geminiKey || (fallbackKey && fallbackBaseUrl)),
    primaryProvider: geminiKey ? "gemini" : null,
    primaryModel: geminiKey ? process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite" : null,
    fallbackConfigured: Boolean(fallbackKey && fallbackBaseUrl),
    fallbackProvider: fallbackKey ? process.env.LLM_FALLBACK_PROVIDER?.trim() || "openai-compatible" : null,
    fallbackModel: fallbackKey ? process.env.LLM_FALLBACK_MODEL?.trim() || "gpt-4o-mini" : null,
  };
}

/**
 * Estimates inference cost in USD based on model family rates (approximate; clearly labeled).
 */
export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const m = model.toLowerCase();
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (m.includes("3.1-flash-lite")) {
    inPerM = 0.25;
    outPerM = 1.5;
  } else if (m.includes("2.5-pro")) {
    inPerM = 1.25;
    outPerM = 10.0;
  } else if (m.includes("2.5-flash") || m.includes("2.0-flash")) {
    inPerM = 0.3;
    outPerM = 2.5;
  } else if (m.includes("llama") || m.includes("groq")) {
    inPerM = 0.08;
    outPerM = 0.12;
  } else if (m.includes("deterministic")) {
    return 0;
  }
  const usd = (inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM;
  return Number(usd.toFixed(6));
}

function stripSchemaForGemini(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(stripSchemaForGemini);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "$schema" || k === "additionalProperties" || k === "default") continue;
    out[k] = stripSchemaForGemini(v);
  }
  return out;
}

async function callGemini(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  messages: AgentChatMessage[];
  tools: ToolDefinition[];
  timeoutMs: number;
}): Promise<LlmStepResult> {
  const contents: Array<Record<string, unknown>> = [];

  for (const msg of params.messages) {
    if (msg.role === "user") {
      contents.push({ role: "user", parts: [{ text: msg.content }] });
    } else if (msg.role === "assistant") {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const tc of msg.toolCalls ?? []) {
        parts.push({ functionCall: { name: tc.name, args: tc.args } });
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
    } else if (msg.role === "tool" && msg.toolName) {
      let responseObj: Record<string, unknown>;
      try {
        const parsed = JSON.parse(msg.content);
        responseObj = typeof parsed === "object" && parsed !== null ? parsed : { result: parsed };
      } catch {
        responseObj = { result: msg.content };
      }
      contents.push({
        role: "function",
        parts: [
          {
            functionResponse: {
              name: msg.toolName,
              response: responseObj,
            },
          },
        ],
      });
    }
  }

  const body = {
    system_instruction: { parts: [{ text: params.systemPrompt }] },
    contents,
    tools: [
      {
        functionDeclarations: params.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: stripSchemaForGemini(t.parameters),
        })),
      },
    ],
    toolConfig: { functionCallingConfig: { mode: "ANY" } },
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": params.apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Gemini HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    let text = "";
    const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
    for (const p of parts) {
      if (p.text) text += p.text;
      if (p.functionCall?.name) {
        toolCalls.push({
          id: `call_${Date.now()}_${toolCalls.length}`,
          name: p.functionCall.name,
          args: p.functionCall.args ?? {},
        });
      }
    }

    return {
      text: text.trim(),
      toolCalls,
      inputTokens: json.usageMetadata?.promptTokenCount ?? 0,
      outputTokens:
        (json.usageMetadata?.candidatesTokenCount ?? 0) + (json.usageMetadata?.thoughtsTokenCount ?? 0),
      provider: "gemini",
      model: params.model,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiCompatible(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  providerLabel: string;
  systemPrompt: string;
  messages: AgentChatMessage[];
  tools: ToolDefinition[];
  timeoutMs: number;
}): Promise<LlmStepResult> {
  const oaMessages: Array<Record<string, unknown>> = [{ role: "system", content: params.systemPrompt }];

  for (const msg of params.messages) {
    if (msg.role === "user") {
      oaMessages.push({ role: "user", content: msg.content });
    } else if (msg.role === "assistant") {
      const m: Record<string, unknown> = { role: "assistant", content: msg.content || null };
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        m.tool_calls = msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        }));
      }
      oaMessages.push(m);
    } else if (msg.role === "tool") {
      oaMessages.push({
        role: "tool",
        tool_call_id: msg.toolCallId ?? "call_0",
        content: msg.content,
      });
    }
  }

  const endpoint = `${params.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages: oaMessages,
        tools: params.tools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
        tool_choice: "required",
        temperature: 0.2,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`${params.providerLabel} HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const msg = json.choices?.[0]?.message;
    const toolCalls = (msg?.tool_calls ?? []).map((tc) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }
      return { id: tc.id, name: tc.function.name, args };
    });

    return {
      text: (msg?.content ?? "").trim(),
      toolCalls,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      provider: params.providerLabel,
      model: params.model,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateLlmStep(params: {
  systemPrompt: string;
  messages: AgentChatMessage[];
  tools: ToolDefinition[];
  timeoutMs?: number;
}): Promise<LlmStepResult> {
  const timeoutMs = params.timeoutMs ?? 20_000;
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite";
  const fallbackKey = process.env.LLM_FALLBACK_API_KEY?.trim();
  const fallbackBaseUrl = process.env.LLM_FALLBACK_BASE_URL?.trim();
  const fallbackModel = process.env.LLM_FALLBACK_MODEL?.trim() || "gpt-4o-mini";
  const fallbackProvider = process.env.LLM_FALLBACK_PROVIDER?.trim() || "openai-compatible";

  let primaryError: Error | null = null;
  if (geminiKey) {
    try {
      return await callGemini({
        apiKey: geminiKey,
        model: geminiModel,
        systemPrompt: params.systemPrompt,
        messages: params.messages,
        tools: params.tools,
        timeoutMs,
      });
    } catch (err) {
      primaryError = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (fallbackKey && fallbackBaseUrl) {
    return callOpenAiCompatible({
      baseUrl: fallbackBaseUrl,
      apiKey: fallbackKey,
      model: fallbackModel,
      providerLabel: fallbackProvider,
      systemPrompt: params.systemPrompt,
      messages: params.messages,
      tools: params.tools,
      timeoutMs,
    });
  }

  if (primaryError) throw primaryError;
  throw new Error("LLM_UNCONFIGURED: Neither GEMINI_API_KEY nor fallback LLM credentials are configured.");
}
