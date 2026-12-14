import { describe, expect, it } from "vitest";
import { getCommitteeOverview } from "@/lib/db/committee-repo";

describe("Committee repository", () => {
  it("returns explicit unconfigured_preview when Supabase env is unset", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      const overview = await getCommitteeOverview();
      expect(overview.dataSource).toBe("unconfigured_preview");
      expect(overview.committee.network).toBe("devnet");
      expect(overview.activePolicy.version).toBe(1);
      expect(overview.activePolicy.autoExecutionEnabled).toBe(false);
      expect(overview.recentProposals).toEqual([]);
      expect(overview.recentTransactions).toEqual([]);
    } finally {
      if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
    }
  });
});
