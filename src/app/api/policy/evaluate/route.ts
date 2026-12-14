import { NextResponse } from "next/server";
import { evaluateLivePolicy, PolicyRequestError } from "@/lib/policy/live-evaluate";
import { apiErrorResponse, EvaluatePolicyBodySchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let jsonBody: unknown;
  try {
    jsonBody = await request.json();
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = EvaluatePolicyBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid policy evaluation request.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const { committeeId, policyVersion, evaluation } = await evaluateLivePolicy(parsed.data);
    return NextResponse.json({ committeeId, policyVersion, evaluation });
  } catch (error) {
    if (error instanceof PolicyRequestError) {
      return apiErrorResponse(error.status, error.code, error.message);
    }
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to evaluate treasury policy"
    );
  }
}
