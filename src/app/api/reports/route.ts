import { NextResponse } from "next/server";
import { z } from "zod";
import { listAgentReports } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";
import type { AgentKind } from "@/types/domain";

export const dynamic = "force-dynamic";

const AgentTypeSchema = z.enum(["scout", "analyst", "risk", "treasurer"]);
const UuidSchema = z.string().uuid();

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const proposalId = url.searchParams.get("proposalId") ?? undefined;
    const agentTypeParam = url.searchParams.get("agentType") ?? undefined;

    if (proposalId && !UuidSchema.safeParse(proposalId).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", "proposalId must be a valid UUID");
    }
    if (agentTypeParam && !AgentTypeSchema.safeParse(agentTypeParam).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", `Invalid agentType: ${agentTypeParam}`);
    }

    const reports = await listAgentReports({
      proposalId,
      agentType: agentTypeParam as AgentKind | undefined,
      limit: 50,
    });

    return NextResponse.json({ reports });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to retrieve agent reports"
    );
  }
}
