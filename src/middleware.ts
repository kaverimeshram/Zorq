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
];

// Counters live in this server instance's memory: they stop bursts from one client but are
// not a global quota across instances; put a shared limiter (e.g. Vercel Firewall) in front for that.
const hits = new Map<string, { count: number; resetAt: number }>();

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

export function middleware(request: NextRequest) {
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

  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
