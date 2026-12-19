const refreshAfterMs = 5 * 60 * 1000;
const redisTimeoutMs = 1500;

async function redis(env, command) {
  const endpoint = new URL(env.UPSTASH_REDIS_REST_URL);
  if (endpoint.protocol !== "https:" || endpoint.href !== endpoint.origin + "/") {
    throw new Error("Expected a Redis REST origin");
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    redirect: "error",
    signal: AbortSignal.timeout(redisTimeoutMs),
  });
  if (!response.ok) throw new Error("Redis request failed");
  const { result, error } = await response.json();
  if (error || result === undefined) throw new Error("Redis command failed");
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
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) return unavailable();

  async function refresh(timeoutMs) {
    const data = await load(AbortSignal.timeout(timeoutMs));
    if (!valid(data)) throw new Error("Unexpected catalog data");
    const snapshot = JSON.stringify({ savedAt: Date.now(), data });
    // Keep the last successful snapshot independently of the refresh interval.
    await redis(env, ["SET", key, snapshot]).catch(() => {});
    return data;
  }

  let snapshot;
  try {
    snapshot = JSON.parse(await redis(env, ["GET", key]));
  } catch {
    return unavailable();
  }

  if (Number.isFinite(snapshot?.savedAt) && valid(snapshot.data)) {
    if (Date.now() - snapshot.savedAt < refreshAfterMs) return send(snapshot.data, "redis");

    context.waitUntil((async () => {
      // Throttle refresh attempts across requests, including during an origin outage.
      const ownsRefresh = await redis(env, ["SET", key + ":refresh", "1", "NX", "EX", 60]);
      if (ownsRefresh === "OK") await refresh(24000);
    })().catch(() => {}));
    return send(snapshot.data, "stale");
  }

  try {
    return send(await refresh(60000), "origin");
  } catch {
    return unavailable();
  }
}
