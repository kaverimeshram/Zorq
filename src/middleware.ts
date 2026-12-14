import { NextResponse, type NextRequest } from "next/server";

const MAX_BODY_BYTES = 64 * 1024;
const WINDOW_MS = 60_000;
const MAX_TRACKED_CLIENTS = 10_000;

type Bucket = "agent" | "write" | "market" | "read";

// Per-minute budgets per client IP. Agent routes spend model, CoinGecko and RPC quota.
const LIMITS: Record<Bucket, number> = {
  agent: 10,
  write: 30,
  market: 60,
  read: 120,
};

const AGENT_ROUTES = [
  /^\/api\/opportunities\/scan$/,
  /^\/api\/committee\/workflow$/,
  /^\/api\/proposals\/[^/]+\/deliberate$/,
  /^\/api\/policy\/evaluate$/,
  /^\/api\/agents\/autopilot$/,
  /^\/api\/sandbox\/vote$/,
];

// In-memory counters stop bursts per instance. Agent routes also use a shared counter in
// Supabase (klyro_rate_limit_hit) so the quota holds across serverless instances.
const hits = new Map<string, { count: number; resetAt: number }>();
const SHARED_TIMEOUT_MS = 800;

async function sharedLimitAllows(key: string, limit: number): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return true;
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/klyro_rate_limit_hit`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_key: key, p_window_seconds: WINDOW_MS / 1000, p_limit: limit }),
      signal: AbortSignal.timeout(SHARED_TIMEOUT_MS),
    });
    if (!res.ok) return true;
    return (await res.json()) !== false;
  } catch {
    // The per-instance limiter above still applies if the shared store is unreachable.
    return true;
  }
}

function bucketFor(method: string, pathname: string): Bucket {
  if (method === "GET" || method === "HEAD") {
    return pathname.startsWith("/api/market/") || pathname === "/api/health"
      ? "market"
      : "read";
  }
  return AGENT_ROUTES.some((re) => re.test(pathname)) ? "agent" : "write";
}

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

function error(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
) {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

export async function middleware(request: NextRequest) {
  const { method } = request;
  const { pathname } = request.nextUrl;

  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const length = request.headers.get("content-length");
    if (length === null && request.headers.get("transfer-encoding")) {
      return error(
        411,
        "ERR_VALIDATION",
        "Request bodies must declare Content-Length.",
      );
    }
    if (length !== null && !(Number(length) <= MAX_BODY_BYTES)) {
      return error(
        413,
        "ERR_VALIDATION",
        `Request body exceeds ${MAX_BODY_BYTES} bytes.`,
      );
    }
  }

  const bucket = bucketFor(method, pathname);
  const key = `${bucket}:${clientIp(request)}`;
  const now = Date.now();
  let entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    if (hits.size >= MAX_TRACKED_CLIENTS) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      if (hits.size >= MAX_TRACKED_CLIENTS) hits.clear();
    }
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > LIMITS[bucket]) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return error(
      429,
      "ERR_RATE_LIMITED",
      "Too many requests. Try again shortly.",
      {
        "Retry-After": String(retryAfter),
      },
    );
  }

  if (bucket === "agent" && !(await sharedLimitAllows(key, LIMITS.agent))) {
    return error(429, "ERR_RATE_LIMITED", "Too many requests. Try again shortly.", {
      "Retry-After": String(WINDOW_MS / 1000),
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
