import { describe, expect, it } from "vitest";
import { canonicalizeJson, computeAuditEventHash, verifyAuditChain } from "@/lib/db/audit";
import type { AuditEvent } from "@/types/domain";

describe("Canonical audit event hashing across PostgreSQL jsonb reordering", () => {
  it("produces identical SHA-256 hashes when object keys are reordered by PostgreSQL jsonb", () => {
    const originalData = {
      fromStatus: "discovered",
      toStatus: "awaiting_approval",
      reason: "Risk accepted",
      nested: {
        zeta: 1,
        alpha: true,
      },
    };

    const reorderedFromPostgresJsonb = {
      reason: "Risk accepted",
      nested: {
        alpha: true,
        zeta: 1,
      },
      toStatus: "awaiting_approval",
      fromStatus: "discovered",
    };

    const h1 = computeAuditEventHash({
      committeeId: "c-1",
      proposalId: "p-1",
      eventType: "PROPOSAL_STATUS_CHANGED",
      actor: "treasurer",
      eventData: originalData,
      prevHash: "GENESIS",
    });

    const h2 = computeAuditEventHash({
      committeeId: "c-1",
      proposalId: "p-1",
      eventType: "PROPOSAL_STATUS_CHANGED",
      actor: "treasurer",
      eventData: reorderedFromPostgresJsonb,
      prevHash: "GENESIS",
    });

    expect(h1).toBe(h2);
    expect(Object.keys(canonicalizeJson(originalData) as Record<string, unknown>)).toEqual([
      "fromStatus",
      "nested",
      "reason",
      "toStatus",
    ]);

    const events: AuditEvent[] = [
      {
        id: "evt-1",
        committeeId: "c-1",
        proposalId: "p-1",
        sequenceNo: 1,
        eventType: "PROPOSAL_STATUS_CHANGED",
        actor: "treasurer",
        eventData: reorderedFromPostgresJsonb,
        prevHash: "GENESIS",
        eventHash: h1,
        createdAt: "2026-12-14T12:00:00Z",
      },
    ];
    expect(verifyAuditChain(events)).toBe(true);
  });
});
