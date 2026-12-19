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

export async function serveSnapshot(context, { key, load, valid, headers, edgeSeconds, refreshAfterMs }) {
  const { env } = context;
  const unavailable = () => Response.json({ error: "Public catalog cache is unavailable." }, {
    status: 503,
    headers: { ...headers, "Cache-Control": "no-store" },
  });
  const send = (data, source) => Response.json(data, {
    headers: { ...headers, "Cache-Control": "public, max-age=30", "X-Catalog-Cache": source },
  });

  // Share one public response per route and data center. Ignore query strings and cookies.
  const edgeCache = globalThis.caches?.default;
  const edgeUrl = new URL(context.request.url);
  edgeUrl.search = "";
  const edgeKey = new Request(edgeUrl);
  if (edgeCache) {
    const cached = await edgeCache.match(edgeKey).catch(() => undefined);
    if (cached) {
      const browserHeaders = new Headers(cached.headers);
      browserHeaders.set("Cache-Control", "public, max-age=30");
      return new Response(cached.body, { status: cached.status, headers: browserHeaders });
    }
  }

  function edgeResponse(data, source, ttl) {
    const response = send(data, source);
    if (edgeCache) {
      const edgeHeaders = new Headers(response.headers);
      edgeHeaders.set("Cache-Control", `public, max-age=${ttl}`);
      edgeHeaders.set("X-Catalog-Cache", "edge");
      const copy = new Response(response.clone().body, { status: response.status, headers: edgeHeaders });
      context.waitUntil(edgeCache.put(edgeKey, copy).catch(() => {}));
    }
    return response;
  }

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

  const revisionKey = key + ":revision";
  let snapshot;
  let revision;
  try {
    const [saved, currentRevision] = await command(["MGET", key, revisionKey]);
    revision = String(currentRevision ?? "0");
    snapshot = JSON.parse(saved);
  } catch (error) {
    reportFailure("Redis read", error);
    return unavailable();
  }

  async function refresh(timeoutMs) {
    const data = await load(AbortSignal.timeout(timeoutMs));
    if (!valid(data)) throw new Error("Unexpected catalog data");
    const updated = JSON.stringify({ savedAt: Date.now(), revision, data });
    // A change during the origin read must not overwrite the last good snapshot.
    await command([
      "EVAL",
      "if (redis.call('GET', KEYS[2]) or '0') == ARGV[1] then return redis.call('SET', KEYS[1], ARGV[2]) end",
      2, key, revisionKey, revision, updated,
    ]).catch((error) => reportFailure("Redis write", error));
    return data;
  }

  if (Number.isFinite(snapshot?.savedAt) && valid(snapshot.data)) {
    const remainingSeconds = Math.ceil((refreshAfterMs - (Date.now() - snapshot.savedAt)) / 1000);
    if ((snapshot.revision ?? "0") === revision && remainingSeconds > 0) {
      return edgeResponse(snapshot.data, "redis", Math.min(edgeSeconds, remainingSeconds));
    }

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
