import { redactSensitiveFields } from "@twiggy/policies";
import { toolCalls, type Database } from "@twiggy/database";
import { generateId } from "./auth-tokens.js";

export async function recordToolCall(
  db: Database,
  params: {
    userId?: string | null;
    conversationId?: string | null;
    source: "mcp" | "agent" | "rest";
    toolName: string;
    inputSummary: Record<string, unknown>;
    outputSummary: Record<string, unknown>;
    success: boolean;
    errorCode?: string | null;
    durationMs: number;
  },
): Promise<void> {
  try {
    await db.insert(toolCalls).values({
      id: generateId("tc"),
      userId: params.userId ?? null,
      conversationId: params.conversationId ?? null,
      source: params.source,
      toolName: params.toolName,
      inputSummary: redactSensitiveFields(params.inputSummary),
      outputSummary: redactSensitiveFields(params.outputSummary),
      success: params.success,
      errorCode: params.errorCode ?? null,
      durationMs: Math.max(0, Math.round(params.durationMs)),
    });
  } catch {
    // Telemetry failures must never break commerce operations
  }
}
