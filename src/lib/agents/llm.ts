import type { z } from "zod";
import { parseServerEnv } from "@/lib/config/env";
import type { AgentKind } from "@/types/domain";

export class AgentOutputValidationError extends Error {
  readonly code = "AGENT_OUTPUT_INVALID";
  readonly role: AgentKind;
  readonly modelId: string;
  readonly zodErrors: string[];

  constructor(role: AgentKind, modelId: string, message: string, zodErrors: string[] = []) {
    super(message);
    this.name = "AgentOutputValidationError";
    this.role = role;
    this.modelId = modelId;
    this.zodErrors = zodErrors;
  }
}

export interface StructuredAgentRequest<T> {
  role: AgentKind;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
}

export type StructuredModelInvoker = (params: {
  role: AgentKind;
  modelId: string;
  systemPrompt: string;
  userPrompt: string;
}) => Promise<string>;

export interface StructuredGenerationResult<T> {
  data: T;
  modelId: string;
  usedFallback: boolean;
  attempts: number;
}

export function resolveAgentModelConfig(role: AgentKind): {
  mode: "deterministic" | "openai" | "anthropic" | "gemini";
  modelId: string;
} {
  const env = parseServerEnv();

  const roleModelOverride =
    role === "scout"
      ? env.scoutModelId
      : role === "analyst"
        ? env.analystModelId
        : role === "risk"
          ? env.riskModelId
          : env.treasurerModelId;

  if (env.committeeLlmMode === "deterministic") {
    return { mode: "deterministic", modelId: roleModelOverride ?? `deterministic:${role}-v1` };
  }

  if (env.committeeLlmMode === "auto" && roleModelOverride) {
    const lower = roleModelOverride.toLowerCase();
    if (lower.startsWith("claude-") && env.anthropicApiKey) {
      return { mode: "anthropic", modelId: roleModelOverride };
    }
    if (lower.startsWith("gemini-") && env.geminiApiKey) {
      return { mode: "gemini", modelId: roleModelOverride };
    }
    if ((lower.startsWith("gpt-") || lower.startsWith("o1") || lower.startsWith("o3")) && env.openaiApiKey) {
      return { mode: "openai", modelId: roleModelOverride };
    }
  }

  if (env.committeeLlmMode === "openai" || (env.committeeLlmMode === "auto" && env.openaiApiKey)) {
    if (!env.openaiApiKey) {
      throw new Error("COMMITTEE_LLM_MODE=openai requires OPENAI_API_KEY");
    }
    return {
      mode: "openai",
      modelId: roleModelOverride ?? (role === "scout" ? "gpt-4o-mini" : "gpt-4o"),
    };
  }

  if (
    env.committeeLlmMode === "anthropic" ||
    (env.committeeLlmMode === "auto" && env.anthropicApiKey)
  ) {
    if (!env.anthropicApiKey) {
      throw new Error("COMMITTEE_LLM_MODE=anthropic requires ANTHROPIC_API_KEY");
    }
    return {
      mode: "anthropic",
      modelId: roleModelOverride ?? "claude-3-7-sonnet-latest",
    };
  }

  if (env.committeeLlmMode === "gemini" || (env.committeeLlmMode === "auto" && env.geminiApiKey)) {
    if (!env.geminiApiKey) {
      throw new Error("COMMITTEE_LLM_MODE=gemini requires GEMINI_API_KEY");
    }
    return {
      mode: "gemini",
      modelId:
        roleModelOverride ?? (role === "scout" ? "gemini-2.5-flash" : "gemini-2.5-pro"),
    };
  }

  return { mode: "deterministic", modelId: `deterministic:${role}-v1` };
}

async function invokeConfiguredProvider(params: {
  role: AgentKind;
  modelId: string;
  mode: "openai" | "anthropic" | "gemini";
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  const env = parseServerEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  try {
    if (params.mode === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: params.modelId,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`OpenAI API failed with HTTP ${res.status}`);
      }
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error("OpenAI returned empty message content");
      return content;
    }

    if (params.mode === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.anthropicApiKey ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: params.modelId,
          max_tokens: 2048,
          temperature: 0.1,
          system: params.systemPrompt,
          messages: [{ role: "user", content: params.userPrompt }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Anthropic API failed with HTTP ${res.status}`);
      }
      const json = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
      const text = json.content?.find((c) => c.type === "text")?.text;
      if (!text) throw new Error("Anthropic returned empty content");
      return text;
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      params.modelId
    )}:generateContent`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.geminiApiKey ?? "",
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Gemini API failed with HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned empty content");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    const stripped = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    return stripped.trim();
  }
  return trimmed;
}

/**
 * Generates and strictly Zod-validates structured agent output when an LLM invoker or API
 * key is configured. Performs at most 1 repair attempt before failing closed.
 */
export async function generateValidatedJsonWithRepair<T>(params: {
  request: StructuredAgentRequest<T>;
  deterministicBuilder: () => T;
  customInvoker?: StructuredModelInvoker;
}): Promise<StructuredGenerationResult<T>> {
  const { mode, modelId } = resolveAgentModelConfig(params.request.role);

  if (mode === "deterministic" && !params.customInvoker) {
    const built = params.deterministicBuilder();
    const parsed = params.request.schema.safeParse(built);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
      throw new AgentOutputValidationError(
        params.request.role,
        modelId,
        `Deterministic ${params.request.role} builder produced invalid output: ${issues.join("; ")}`,
        issues
      );
    }
    return {
      data: parsed.data,
      modelId,
      usedFallback: true,
      attempts: 1,
    };
  }

  const effectiveModelId = params.customInvoker ? `custom:${params.request.role}` : modelId;
  const invoke = async (prompt: string): Promise<string> => {
    if (params.customInvoker) {
      return params.customInvoker({
        role: params.request.role,
        modelId: effectiveModelId,
        systemPrompt: params.request.systemPrompt,
        userPrompt: prompt,
      });
    }
    if (mode === "deterministic") {
      throw new Error("Unexpected deterministic mode during external provider call");
    }
    return invokeConfiguredProvider({
      role: params.request.role,
      modelId,
      mode,
      systemPrompt: params.request.systemPrompt,
      userPrompt: prompt,
    });
  };

  let prompt = params.request.userPrompt;
  let lastErrors: string[] = [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await invoke(prompt);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(extractJsonObject(raw));
    } catch (err) {
      lastErrors = [
        `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
      ];
      if (attempt < 2) {
        prompt = `${params.request.userPrompt}\n\nREPAIR REQUIRED: Your previous output was not valid JSON (${lastErrors[0]}). Return ONLY valid JSON matching the schema.`;
        continue;
      }
      throw new AgentOutputValidationError(
        params.request.role,
        effectiveModelId,
        `${params.request.role} returned invalid JSON after 1 repair attempt`,
        lastErrors
      );
    }

    const validated = params.request.schema.safeParse(parsedJson);
    if (validated.success) {
      return {
        data: validated.data,
        modelId: effectiveModelId,
        usedFallback: false,
        attempts: attempt,
      };
    }

    lastErrors = validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    if (attempt < 2) {
      prompt = `${params.request.userPrompt}\n\nREPAIR REQUIRED: Your previous JSON failed schema validation on these paths:\n${lastErrors.join(
        "\n"
      )}\nFix ONLY those validation errors and return valid JSON.`;
      continue;
    }
  }

  throw new AgentOutputValidationError(
    params.request.role,
    effectiveModelId,
    `${params.request.role} failed Zod validation after 1 repair attempt: ${lastErrors.join("; ")}`,
    lastErrors
  );
}
