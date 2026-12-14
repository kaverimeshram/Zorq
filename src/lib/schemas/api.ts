import { NextResponse } from "next/server";
export * from "@/lib/schemas/request-schemas";

export type ApiErrorCode =
  | "ERR_VALIDATION"
  | "ERR_UNAUTHORIZED"
  | "ERR_FORBIDDEN_ROLE"
  | "ERR_POLICY_VIOLATION"
  | "ERR_RISK_BLOCKED"
  | "ERR_NOT_FOUND"
  | "ERR_INVALID_STATE"
  | "ERR_STALE_MARKET_DATA"
  | "ERR_UPSTREAM_DATA"
  | "ERR_WORKFLOW_FAILED"
  | "ERR_PERSISTENCE_UNCONFIGURED";

export function apiErrorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: Record<string, unknown>
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    { status }
  );
}
