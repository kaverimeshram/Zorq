import { createHash, randomUUID } from "node:crypto";
import { getPreviewStore } from "@/lib/db/preview-store";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import type { AuditEvent } from "@/types/domain";

export interface AppendAuditEventInput {
  committeeId: string;
  proposalId?: string | null;
  eventType: string;
  actor: string;
  eventData: Record<string, unknown>;
}

/**
 * Recursively canonicalizes JSON values (sorted object keys, undefined fields omitted)
 * so SHA-256 digests match identically before and after PostgreSQL `jsonb` round-trips.
 */
export function canonicalizeJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeJson(item)));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val !== undefined) {
      sorted[key] = canonicalizeJson(val);
    }
  }
  return sorted;
}

export function computeAuditEventHash(params: {
  committeeId: string;
  proposalId: string | null;
  eventType: string;
  actor: string;
  eventData: Record<string, unknown>;
  prevHash: string;
}): string {
  const canonical = JSON.stringify(
    canonicalizeJson({
      actor: params.actor,
      committeeId: params.committeeId,
      eventData: params.eventData,
      eventType: params.eventType,
      prevHash: params.prevHash,
      proposalId: params.proposalId,
    })
  );
  return createHash("sha256").update(canonical).digest("hex");
}

export function verifyAuditChain(events: AuditEvent[]): boolean {
  const ordered = [...events].sort((a, b) => a.sequenceNo - b.sequenceNo);
  let expectedPrev = "GENESIS";
  for (const evt of ordered) {
    if (evt.prevHash !== expectedPrev) {
      return false;
    }
    const recomputed = computeAuditEventHash({
      committeeId: evt.committeeId,
      proposalId: evt.proposalId,
      eventType: evt.eventType,
      actor: evt.actor,
      eventData: evt.eventData,
      prevHash: evt.prevHash,
    });
    if (evt.eventHash !== recomputed) {
      return false;
    }
    expectedPrev = evt.eventHash;
  }
  return true;
}

interface AuditRow {
  id: string;
  committee_id: string;
  proposal_id: string | null;
  sequence_no: number;
  event_type: string;
  actor: string;
  event_data: Record<string, unknown>;
  prev_hash: string;
  event_hash: string;
  created_at: string;
}

function mapAuditRow(row: AuditRow): AuditEvent {
  return {
    id: row.id,
    committeeId: row.committee_id,
    proposalId: row.proposal_id,
    sequenceNo: Number(row.sequence_no),
    eventType: row.event_type,
    actor: row.actor,
    eventData: row.event_data ?? {},
    prevHash: row.prev_hash,
    eventHash: row.event_hash,
    createdAt: row.created_at,
  };
}

export async function appendAuditEvent(input: AppendAuditEventInput): Promise<AuditEvent> {
  const proposalId = input.proposalId ?? null;
  const normalizedData = canonicalizeJson(input.eventData) as Record<string, unknown>;
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    const committeeEvents = store.auditEvents.filter((e) => e.committeeId === input.committeeId);
    const prevHash = committeeEvents.at(-1)?.eventHash ?? "GENESIS";
    store.auditSequence += 1;
    const eventHash = computeAuditEventHash({
      committeeId: input.committeeId,
      proposalId,
      eventType: input.eventType,
      actor: input.actor,
      eventData: normalizedData,
      prevHash,
    });
    const record: AuditEvent = {
      id: randomUUID(),
      committeeId: input.committeeId,
      proposalId,
      sequenceNo: store.auditSequence,
      eventType: input.eventType,
      actor: input.actor,
      eventData: normalizedData,
      prevHash,
      eventHash,
      createdAt: new Date().toISOString(),
    };
    store.auditEvents.push(record);
    return record;
  }

  // Optimistic CAS retry on unique (committee_id, prev_hash) prevents concurrent chain forks
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { data: latestRow, error: latestErr } = await client
      .from("audit_events")
      .select("event_hash")
      .eq("committee_id", input.committeeId)
      .order("sequence_no", { ascending: false })
      .limit(1)
      .maybeSingle<{ event_hash: string }>();

    if (latestErr) {
      throw new Error(`Failed to fetch previous audit hash: ${latestErr.message}`);
    }

    const prevHash = latestRow?.event_hash ?? "GENESIS";
    const eventHash = computeAuditEventHash({
      committeeId: input.committeeId,
      proposalId,
      eventType: input.eventType,
      actor: input.actor,
      eventData: normalizedData,
      prevHash,
    });

    const { data: inserted, error: insertErr } = await client
      .from("audit_events")
      .insert({
        committee_id: input.committeeId,
        proposal_id: proposalId,
        event_type: input.eventType,
        actor: input.actor,
        event_data: normalizedData,
        prev_hash: prevHash,
        event_hash: eventHash,
      })
      .select("*")
      .single<AuditRow>();

    if (!insertErr && inserted) {
      return mapAuditRow(inserted);
    }

    if (insertErr?.code === "23505" && attempt < maxAttempts) {
      continue;
    }

    throw new Error(`Failed to insert audit event: ${insertErr?.message ?? "unknown error"}`);
  }

  throw new Error("Failed to append audit event after concurrency retries");
}

export async function listAuditEvents(params: {
  committeeId: string;
  proposalId?: string;
  limit?: number;
}): Promise<AuditEvent[]> {
  const limit = params.limit ?? 50;
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    return store.auditEvents
      .filter((e) => e.committeeId === params.committeeId)
      .filter((e) => (params.proposalId ? e.proposalId === params.proposalId : true))
      .slice(-limit)
      .reverse();
  }

  let query = client
    .from("audit_events")
    .select("*")
    .eq("committee_id", params.committeeId)
    .order("sequence_no", { ascending: false })
    .limit(limit);

  if (params.proposalId) {
    query = query.eq("proposal_id", params.proposalId);
  }

  const { data, error } = await query.returns<AuditRow[]>();
  if (error) {
    throw new Error(`Failed to list audit events: ${error.message}`);
  }
  return (data ?? []).map(mapAuditRow);
}

/**
 * Verifies the committee-wide audit hash chain from GENESIS without
 * truncation or proposal filtering false negatives.
 */
export async function verifyCommitteeAuditChain(committeeId: string): Promise<boolean> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return verifyAuditChain(store.auditEvents.filter((e) => e.committeeId === committeeId));
  }

  const { data, error } = await client
    .from("audit_events")
    .select("*")
    .eq("committee_id", committeeId)
    .order("sequence_no", { ascending: true })
    .returns<AuditRow[]>();

  if (error) {
    throw new Error(`Failed to verify committee audit chain: ${error.message}`);
  }
  return verifyAuditChain((data ?? []).map(mapAuditRow));
}
