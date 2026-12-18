function unavailable() {
  return Response.json({ error: 'The store API is unavailable. Try again shortly.' }, {
    status: 502,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function onRequest({ request, env }) {
  try {
    const backend = new URL(env.MARKET_API_ORIGIN);
    if (backend.protocol !== 'https:' || backend.origin !== env.MARKET_API_ORIGIN) return unavailable();
    const incoming = new URL(request.url);
    // Replace only the origin so a request cannot choose a different upstream host.
    incoming.protocol = backend.protocol;
    incoming.host = backend.host;
    const headers = new Headers(request.headers);
    headers.delete('host');
    const upstream = await fetch(new Request(incoming, request), {
      headers,
      redirect: 'manual',
      cache: 'no-store',
    });
    if (upstream.status >= 300 && upstream.status < 400) return unavailable();
    // Return the original response so the browser receives the backend's Set-Cookie header.
    return upstream;
  } catch {
    return unavailable();
  }
}
