"use client";

import type { PublicKey } from "@solana/web3.js";

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sha256HexBrowser(rawBody: string): Promise<string> {
  const data = new TextEncoder().encode(rawBody);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function signCommitteeActionHeaders(params: {
  publicKey: PublicKey | null;
  signMessage: ((message: Uint8Array) => Promise<Uint8Array>) | undefined;
  committeeId: string;
  action: string;
  targetId: string;
  rawBody?: string;
}): Promise<Record<string, string>> {
  if (!params.publicKey) {
    throw new Error("Connect a Solana Devnet wallet before performing committee actions.");
  }
  if (!params.signMessage) {
    throw new Error(
      "Connected wallet adapter does not support message signing (signMessage)."
    );
  }

  const timestamp = new Date().toISOString();
  const nonce =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const bodySha256 = await sha256HexBrowser(params.rawBody ?? "");
  const payload = `ai-investment-committee|${params.action}|${params.committeeId}|${params.targetId}|${timestamp}|${nonce}|${bodySha256}`;
  const sigBytes = await params.signMessage(new TextEncoder().encode(payload));

  return {
    "x-wallet-address": params.publicKey.toBase58(),
    "x-wallet-signature": uint8ToBase64(sigBytes),
    "x-wallet-timestamp": timestamp,
    "x-wallet-nonce": nonce,
  };
}
