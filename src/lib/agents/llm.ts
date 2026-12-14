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

export interface LlmTokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
}

export interface StructuredGenerationResult<T> {
  data: T;
  modelId: string;
  provider: "deterministic" | "openai" | "anthropic" | "gemini" | "custom";
  latencyMs: number;
  tokenUsage: LlmTokenUsage;
  usedFallback: boolean;
  attempts: number;
}

interface ProviderCallOutput {
  text: string;
  provider: "openai" | "anthropic" | "gemini";
  modelId: string;
  tokenUsage: LlmTokenUsage;
}

type ZodDefLike = { typeName?: string; [key: string]: unknown };

export function describeZodShape(schema: unknown, depth = 0): string {
  const def = (schema as { _def?: ZodDefLike })?._def;
  if (!def || depth > 8) return "any";
  const inner = (key: string) => describeZodShape(def[key], depth + 1);
  switch (def.typeName) {
    case "ZodObject": {
      const shape = (def.shape as () => Record<string, unknown>)();
      const fields = Object.entries(shape).map(([key, value]) => {
        const optional = (value as { _def?: ZodDefLike })?._def?.typeName === "ZodOptional";
        return `${key}${optional ? "?" : ""}: ${describeZodShape(value, depth + 1)}`;
      });
      return `{ ${fields.join("; ")} }`;
    }
    case "ZodString":
      return "string";
    case "ZodNumber": {
      const checks = (def.checks as Array<{ kind: string; value?: number }> | undefined) ?? [];
      const bounds = checks
        .filter((c) => c.kind === "min" || c.kind === "max" || c.kind === "int")
        .map((c) => (c.kind === "int" ? "integer" : `${c.kind} ${c.value}`));
      return bounds.length ? `number (${bounds.join(", ")})` : "number";
    }
    case "ZodBoolean":
      return "boolean";
    case "ZodEnum":
      return (def.values as string[]).map((v) => JSON.stringify(v)).join(" | ");
    case "ZodNativeEnum":
      return Object.values(def.values as Record<string, unknown>)
        .map((v) => JSON.stringify(v))
        .join(" | ");
    case "ZodLiteral":
      return JSON.stringify(def.value);
    case "ZodArray":
      return `Array<${inner("type")}>`;
    case "ZodOptional":
      return inner("innerType");
    case "ZodNullable":
      return `${inner("innerType")} | null`;
    case "ZodDefault":
    case "ZodCatch":
    case "ZodReadonly":
      return inner("innerType");
    case "ZodEffects":
      return inner("schema");
    case "ZodPipeline":
      return inner("in");
    case "ZodUnion":
    case "ZodDiscriminatedUnion":
      return (def.options as unknown[]).map((o) => describeZodShape(o, depth + 1)).join(" | ");
    case "ZodRecord":
      return `Record<string, ${inner("valueType")}>`;
    case "ZodNull":
      return "null";
    default:
      return "any";
  }
}

const RETRYABLE_PROVIDER_STATUS = new Set([404, 429, 500, 502, 503, 504]);
const PROVIDER_RETRY_DELAYS_MS = [1_500, 4_000];
const GEMINI_OVERLOAD_FALLBACK_MODEL = "gemini-2.5-flash-lite";

function defaultModelForProvider(
  role: AgentKind,
  provider: "openai" | "anthropic" | "gemini"
): string {
  if (provider === "openai") {
    const configured = parseServerEnv().openaiModelId;
    if (configured) return configured;
    return role === "scout" ? "gpt-4o-mini" : "gpt-4o";
  }
  if (provider === "anthropic") return "claude-3-7-sonnet-latest";
  return "gemini-2.5-flash";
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
    if (
      (lower.startsWith("gpt-") || lower.startsWith("o1") || lower.startsWith("o3")) &&
      env.openaiApiKey
    ) {
      return { mode: "openai", modelId: roleModelOverride };
    }
  }

  if (env.committeeLlmMode === "openai" || (env.committeeLlmMode === "auto" && env.openaiApiKey)) {
    if (!env.openaiApiKey) {
      throw new Error("COMMITTEE_LLM_MODE=openai requires OPENAI_API_KEY");
    }
    return {
      mode: "openai",
      modelId: roleModelOverride ?? defaultModelForProvider(role, "openai"),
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
      modelId: roleModelOverride ?? defaultModelForProvider(role, "anthropic"),
    };
  }

  if (env.committeeLlmMode === "gemini" || (env.committeeLlmMode === "auto" && env.geminiApiKey)) {
    if (!env.geminiApiKey) {
      throw new Error("COMMITTEE_LLM_MODE=gemini requires GEMINI_API_KEY");
    }
    return {
      mode: "gemini",
      modelId: roleModelOverride ?? defaultModelForProvider(role, "gemini"),
    };
  }

  return { mode: "deterministic", modelId: `deterministic:${role}-v1` };
}

function getSecondaryConfiguredProviders(
  primary: "openai" | "anthropic" | "gemini"
): Array<"openai" | "anthropic" | "gemini"> {
  const env = parseServerEnv();
  const candidates: Array<{ p: "openai" | "anthropic" | "gemini"; key: string | null }> = [
    { p: "openai", key: env.openaiApiKey },
    { p: "anthropic", key: env.anthropicApiKey },
    { p: "gemini", key: env.geminiApiKey },
  ];
  return candidates.filter((c) => c.p !== primary && Boolean(c.key)).map((c) => c.p);
}

async function callSingleProviderOnce(params: {
  modelId: string;
  mode: "openai" | "anthropic" | "gemini";
  systemPrompt: string;
  userPrompt: string;
}): Promise<ProviderCallOutput> {
  const env = parseServerEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  try {
    if (params.mode === "openai") {
      const res = await fetch(`${env.openaiBaseUrl}/chat/completions`, {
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
        const err = new Error(`OpenAI-compatible API failed with HTTP ${res.status}`);
        (err as { status?: number }).status = res.status;
        throw err;
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error("OpenAI returned empty message content");
      return {
        text: content,
        provider: "openai",
        modelId: params.modelId,
        tokenUsage: {
          promptTokens: json.usage?.prompt_tokens ?? null,
          completionTokens: json.usage?.completion_tokens ?? null,
          totalTokens: json.usage?.total_tokens ?? null,
        },
      };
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
        const err = new Error(`Anthropic API failed with HTTP ${res.status}`);
        (err as { status?: number }).status = res.status;
        throw err;
      }
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = json.content?.find((c) => c.type === "text")?.text;
      if (!text) throw new Error("Anthropic returned empty content");
      const pt = json.usage?.input_tokens ?? null;
      const ct = json.usage?.output_tokens ?? null;
      return {
        text,
        provider: "anthropic",
        modelId: params.modelId,
        tokenUsage: {
          promptTokens: pt,
          completionTokens: ct,
          totalTokens: pt !== null && ct !== null ? pt + ct : null,
        },
      };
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
      const err = new Error(`Gemini API failed with HTTP ${res.status}`);
      (err as { status?: number }).status = res.status;
      throw err;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned empty content");
    return {
      text,
      provider: "gemini",
      modelId: params.modelId,
      tokenUsage: {
        promptTokens: json.usageMetadata?.promptTokenCount ?? null,
        completionTokens: json.usageMetadata?.candidatesTokenCount ?? null,
        totalTokens: json.usageMetadata?.totalTokenCount ?? null,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function invokeConfiguredProvider(params: {
  role: AgentKind;
  modelId: string;
  mode: "openai" | "anthropic" | "gemini";
  systemPrompt: string;
  userPrompt: string;
}): Promise<ProviderCallOutput> {
  const env = parseServerEnv();

  const tryWithTransientRetry = async (
    targetMode: "openai" | "anthropic" | "gemini",
    targetModelId: string
  ): Promise<ProviderCallOutput> => {
    try {
      return await callSingleProviderOnce({
        mode: targetMode,
        modelId: targetModelId,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
      });
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 429 || status === 503 || status === 502) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return callSingleProviderOnce({
          mode: targetMode,
          modelId: targetModelId,
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
        });
      }
      throw err;
    }
  };

  try {
    return await tryWithTransientRetry(params.mode, params.modelId);
  } catch (primaryErr) {
    if (env.allowAiProviderFallback) {
      const secondaries = getSecondaryConfiguredProviders(params.mode);
      for (const sec of secondaries) {
        try {
          return await tryWithTransientRetry(sec, defaultModelForProvider(params.role, sec));
        } catch {
          // Try next configured provider; never fall back to deterministic stubs
        }
      }
    }
    throw primaryErr;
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
  const startedAt = Date.now();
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
      provider: "deterministic",
      latencyMs: Date.now() - startedAt,
      tokenUsage: { promptTokens: null, completionTokens: null, totalTokens: null },
      usedFallback: true,
      attempts: 1,
    };
  }

  const effectiveModelId = params.customInvoker ? `custom:${params.request.role}` : modelId;
  const systemPrompt = `${params.request.systemPrompt}\n\nOutput a single JSON object with exactly this shape. Use the exact enum values shown (case-sensitive); "?" marks optional fields:\n${describeZodShape(params.request.schema)}`;

  const invoke = async (prompt: string): Promise<ProviderCallOutput & { isCustom?: boolean }> => {
    if (params.customInvoker) {
      const text = await params.customInvoker({
        role: params.request.role,
        modelId: effectiveModelId,
        systemPrompt,
        userPrompt: prompt,
      });
      return {
        text,
        provider: "openai",
        modelId: effectiveModelId,
        tokenUsage: { promptTokens: null, completionTokens: null, totalTokens: null },
        isCustom: true,
      };
    }
    if (mode === "deterministic") {
      throw new Error("Unexpected deterministic mode during external provider call");
    }
    const modelsToTry = mode === "gemini" && modelId !== GEMINI_OVERLOAD_FALLBACK_MODEL
      ? [modelId, GEMINI_OVERLOAD_FALLBACK_MODEL]
      : [modelId];
    let lastError: unknown;
    for (const candidateModel of modelsToTry) {
      for (let attempt = 0; attempt < PROVIDER_RETRY_DELAYS_MS.length + 1; attempt++) {
        try {
          return await invokeConfiguredProvider({
            role: params.request.role,
            modelId: candidateModel,
            mode,
            systemPrompt,
            userPrompt: prompt,
          });
        } catch (err) {
          lastError = err;
          const status = (err as { status?: number }).status;
          if (!status || !RETRYABLE_PROVIDER_STATUS.has(status)) break;
          const delay = PROVIDER_RETRY_DELAYS_MS[attempt];
          if (delay === undefined) break;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }
    throw lastError;
  };

  const generateWith = async (
    call: (prompt: string) => Promise<ProviderCallOutput & { isCustom?: boolean }>
  ): Promise<StructuredGenerationResult<T>> => {
    let prompt = params.request.userPrompt;
    let lastErrors: string[] = [];

    for (let attempt = 1; attempt <= 2; attempt++) {
      const output = await call(prompt);
      const usedModel = output.isCustom ? effectiveModelId : output.modelId;
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(extractJsonObject(output.text));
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
          usedModel,
          `${params.request.role} returned invalid JSON after 1 repair attempt`,
          lastErrors
        );
      }

      const validated = params.request.schema.safeParse(parsedJson);
      if (validated.success) {
        return {
          data: validated.data,
          modelId: usedModel,
          provider: output.isCustom ? "custom" : output.provider,
          latencyMs: Date.now() - startedAt,
          tokenUsage: output.tokenUsage,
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
  };

  try {
    return await generateWith(invoke);
  } catch (err) {
    // A model that keeps breaking the schema gets replaced by the next configured provider
    // (e.g. Gemini -> Groq). Still fails closed: never falls back to deterministic output.
    if (
      !(err instanceof AgentOutputValidationError) ||
      params.customInvoker ||
      mode === "deterministic" ||
      !parseServerEnv().allowAiProviderFallback
    ) {
      throw err;
    }
    for (const sec of getSecondaryConfiguredProviders(mode)) {
      try {
        return await generateWith((prompt) =>
          callSingleProviderOnce({
            mode: sec,
            modelId: defaultModelForProvider(params.request.role, sec),
            systemPrompt,
            userPrompt: prompt,
          })
        );
      } catch {
        // try the next configured provider
      }
    }
    throw err;
  }
}
