const refreshAfterMs = 5 * 60 * 1000;
const redisTimeoutMs = 1500;

class RedisFailure extends Error {}

function reportFailure(stage, error) {
  const detail = error instanceof RedisFailure
    ? error.message
    : error?.name === "TimeoutError" ? "timeout" : "request failed";
  // Log only fixed messages and HTTP statuses. Provider bodies may contain sensitive details.
  console.warn(`[public catalog] ${stage}: ${detail}`);
}

async function redis(endpoint, token, command) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    redirect: "manual",
    signal: AbortSignal.timeout(redisTimeoutMs),
  });
  if (!response.ok) throw new RedisFailure(`Upstash HTTP ${response.status}`);
  const { result, error } = await response.json();
  if (error || result === undefined) throw new RedisFailure("Upstash rejected the Redis command");
  return result;
}

export async function serveSnapshot(context, { key, load, valid, headers }) {
  const { env } = context;
  const unavailable = () => Response.json({ error: "Public catalog cache is unavailable." }, {
    status: 503,
    headers: { ...headers, "Cache-Control": "no-store" },
  });
  const send = (data, source) => Response.json(data, {
    headers: { ...headers, "Cache-Control": "public, max-age=30", "X-Catalog-Cache": source },
  });

  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    const missing = [!url && "UPSTASH_REDIS_REST_URL", !token && "UPSTASH_REDIS_REST_TOKEN"].filter(Boolean);
    console.warn(`[public catalog] missing Cloudflare bindings: ${missing.join(", ")}`);
    return unavailable();
  }

  let endpoint;
  try {
    endpoint = new URL(url);
    if (endpoint.protocol !== "https:" || endpoint.href !== endpoint.origin + "/") {
      throw new Error("Invalid Redis REST origin");
    }
  } catch {
    console.warn("[public catalog] invalid UPSTASH_REDIS_REST_URL; expected an HTTPS origin");
    return unavailable();
  }

  const command = (args) => redis(endpoint, token, args);

  async function refresh(timeoutMs) {
    const data = await load(AbortSignal.timeout(timeoutMs));
    if (!valid(data)) throw new Error("Unexpected catalog data");
    const snapshot = JSON.stringify({ savedAt: Date.now(), data });
    // Keep the last successful snapshot independently of the refresh interval.
    await command(["SET", key, snapshot]).catch((error) => reportFailure("Redis write", error));
    return data;
  }

  let snapshot;
  try {
    snapshot = JSON.parse(await command(["GET", key]));
  } catch (error) {
    reportFailure("Redis read", error);
    return unavailable();
  }

  if (Number.isFinite(snapshot?.savedAt) && valid(snapshot.data)) {
    if (Date.now() - snapshot.savedAt < refreshAfterMs) return send(snapshot.data, "redis");

    context.waitUntil((async () => {
      // Throttle refresh attempts across requests, including during an origin outage.
      const ownsRefresh = await command(["SET", key + ":refresh", "1", "NX", "EX", 60]);
      if (ownsRefresh === "OK") await refresh(24000);
    })().catch((error) => reportFailure("background refresh", error)));
    return send(snapshot.data, "stale");
  }

  try {
    return send(await refresh(60000), "origin");
  } catch (error) {
    reportFailure("catalog origin", error);
    return unavailable();
  }
}
