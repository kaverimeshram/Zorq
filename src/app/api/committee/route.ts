import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    return NextResponse.json(overview);
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "ERR_COMMITTEE_FETCH",
          message: error instanceof Error ? error.message : "Failed to load committee overview",
        },
      },
      { status: 500 }
    );
  }
}
