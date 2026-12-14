import { NextResponse } from "next/server";
import {
  authenticateCommitteeMemberRequest,
  WalletAuthError,
  type VerifiedMemberContext,
} from "@/lib/auth/wallet-auth";
import { inMemoryStoreAllowed, supabaseEnvConfigured } from "@/lib/config/deployment";
import { consumeAuthNonce } from "@/lib/db/governance-repo";
import { apiErrorResponse } from "@/lib/schemas/api";
import type { Member, MemberRole } from "@/types/domain";

export async function authorizeMemberHeaders(params: {
  headers: Headers;
  committeeId: string;
  action: string;
  targetId: string;
  rawBody?: string;
  members: Member[];
  allowedRoles: MemberRole[];
  nowMs?: number;
}): Promise<
  { ok: true; ctx: VerifiedMemberContext } | { ok: false; response: NextResponse }
> {
  if (!supabaseEnvConfigured() && !inMemoryStoreAllowed()) {
    return {
      ok: false,
      response: apiErrorResponse(
        503,
        "ERR_PERSISTENCE_UNCONFIGURED",
        "Committee writes are disabled until Supabase persistence is configured."
      ),
    };
  }
  try {
    const ctx = authenticateCommitteeMemberRequest(params);
    const expiresAtIso = new Date((params.nowMs ?? Date.now()) + 10 * 60 * 1000).toISOString();
    const freshNonce = await consumeAuthNonce({
      walletAddress: ctx.walletAddress,
      nonce: ctx.nonce,
      expiresAtIso,
    });
    if (!freshNonce) {
      return {
        ok: false,
        response: apiErrorResponse(
          401,
          "ERR_UNAUTHORIZED",
          "Replayed wallet signature nonce rejected."
        ),
      };
    }
    return { ok: true, ctx };
  } catch (err) {
    if (err instanceof WalletAuthError) {
      return {
        ok: false,
        response: apiErrorResponse(err.status, err.code, err.message),
      };
    }
    return {
      ok: false,
      response: apiErrorResponse(401, "ERR_UNAUTHORIZED", "Wallet authorization failed."),
    };
  }
}
