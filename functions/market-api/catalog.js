import { serveSnapshot } from "../_shared/publicSnapshot.js";

export function onRequestGet(context) {
  return serveSnapshot(context, {
    key: "market-walk:public:v1:catalog",
    edgeSeconds: 60,
    refreshAfterMs: 30 * 60 * 1000,
    valid: (data) => typeof data?.currency === "string" && data.billingPoint != null
      && Array.isArray(data.rooms) && Array.isArray(data.products),
    async load(signal) {
      const backend = new URL(context.env.MARKET_API_ORIGIN);
      if (backend.protocol !== "https:" || backend.origin !== context.env.MARKET_API_ORIGIN) {
        throw new Error("Expected a Market API origin");
      }

      const response = await fetch(new URL("/market-api/store", backend), {
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal,
      });
      if (!response.ok) throw new Error("Market catalog origin failed");
      return response.json();
    },
  });
}
