import { isSupabaseConfigured, sbFetch } from "../storage/supabase-server";

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  reason: string | null;
}

interface MemoryBucket {
  hits: number;
  windowStartMs: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

const BURST_WINDOW_MS = 2 * 60 * 1000;
const BURST_LIMIT = 5;
const IP_DAILY_LIMIT = 25;
const GLOBAL_DAILY_LIMIT = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

function checkMemoryBucket(key: string, windowMs: number, limit: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || now - existing.windowStartMs >= windowMs) {
    memoryBuckets.set(key, { hits: 1, windowStartMs: now });
    return { ok: true, retryAfter: 0 };
  }
  if (existing.hits >= limit) {
    const retryAfter = Math.max(1, Math.ceil((existing.windowStartMs + windowMs - now) / 1000));
    return { ok: false, retryAfter };
  }
  existing.hits += 1;
  return { ok: true, retryAfter: 0 };
}

interface RateLimitRow {
  bucket_key: string;
  hits: number;
  window_started_at: string;
}

async function checkSupabaseBucket(
  bucketKey: string,
  windowMs: number,
  limit: number
): Promise<{ ok: boolean; retryAfter: number }> {
  const rows = await sbFetch<RateLimitRow[]>(
    `payrollguard_rate_limits?bucket_key=eq.${encodeURIComponent(bucketKey)}&select=bucket_key,hits,window_started_at`
  );
  const now = Date.now();
  const existing = rows[0];

  if (!existing) {
    await sbFetch("payrollguard_rate_limits", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        bucket_key: bucketKey,
        hits: 1,
        window_started_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      }),
    });
    return { ok: true, retryAfter: 0 };
  }

  const startedMs = new Date(existing.window_started_at).getTime();
  if (Number.isNaN(startedMs) || now - startedMs >= windowMs) {
    await sbFetch(`payrollguard_rate_limits?bucket_key=eq.${encodeURIComponent(bucketKey)}`, {
      method: "PATCH",
      body: JSON.stringify({
        hits: 1,
        window_started_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      }),
    });
    return { ok: true, retryAfter: 0 };
  }

  if (existing.hits >= limit) {
    const retryAfter = Math.max(1, Math.ceil((startedMs + windowMs - now) / 1000));
    return { ok: false, retryAfter };
  }

  await sbFetch(`payrollguard_rate_limits?bucket_key=eq.${encodeURIComponent(bucketKey)}`, {
    method: "PATCH",
    body: JSON.stringify({
      hits: existing.hits + 1,
      updated_at: new Date(now).toISOString(),
    }),
  });
  return { ok: true, retryAfter: 0 };
}

export async function enforceAiRateLimit(hashedIp: string): Promise<RateLimitDecision> {
  const dayStamp = new Date().toISOString().slice(0, 10);
  const burstKey = `burst:${hashedIp}`;
  const ipDailyKey = `ip:${dayStamp}:${hashedIp}`;
  const globalDailyKey = `global:${dayStamp}`;

  const useSupabase = isSupabaseConfigured();

  const check = async (key: string, windowMs: number, limit: number) => {
    if (useSupabase) {
      try {
        return await checkSupabaseBucket(key, windowMs, limit);
      } catch {
        return checkMemoryBucket(key, windowMs, limit);
      }
    }
    return checkMemoryBucket(key, windowMs, limit);
  };

  const burst = await check(burstKey, BURST_WINDOW_MS, BURST_LIMIT);
  if (!burst.ok) {
    return {
      allowed: false,
      retryAfterSeconds: burst.retryAfter,
      reason: "Burst rate limit reached (max 5 AI brief requests per 2 minutes). Deterministic audit view remains active.",
    };
  }

  const ipDaily = await check(ipDailyKey, DAY_MS, IP_DAILY_LIMIT);
  if (!ipDaily.ok) {
    return {
      allowed: false,
      retryAfterSeconds: ipDaily.retryAfter,
      reason: "Daily per-session AI brief quota reached (25/day). Deterministic explainer remains active.",
    };
  }

  const globalDaily = await check(globalDailyKey, DAY_MS, GLOBAL_DAILY_LIMIT);
  if (!globalDaily.ok) {
    return {
      allowed: false,
      retryAfterSeconds: globalDaily.retryAfter,
      reason: "Daily workspace AI brief cap reached (120/day). Deterministic explainer remains active.",
    };
  }

  return { allowed: true, retryAfterSeconds: 0, reason: null };
}
