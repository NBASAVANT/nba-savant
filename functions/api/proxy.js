// Cloudflare Pages Function: /api/proxy?url=<encoded url>
// Lets the Root Sheet page read Sleeper, the NFL scoreboard and ESPN Fantasy,
// which browsers block when called straight from another site.
// Only these hosts are allowed, so it can't be used as an open proxy.
const ALLOW = new Set([
  'api.sleeper.app',
  'site.api.espn.com',
  'lm-api-reads.fantasy.espn.com',
]);

export async function onRequest({ request }) {
  const src = new URL(request.url).searchParams.get('url');
  let target;
  try { target = new URL(src); } catch { return json({ error: 'bad url' }, 400); }
  if (target.protocol !== 'https:' || !ALLOW.has(target.hostname)) {
    return json({ error: 'host not allowed' }, 403);
  }

  const headers = { accept: 'application/json', 'user-agent': 'Mozilla/5.0 RootSheet' };
  // Private ESPN leagues: the page sends the two ESPN cookies as headers,
  // and they are passed on to ESPN only.
  const s2 = request.headers.get('x-espn-s2');
  const swid = request.headers.get('x-swid');
  if (target.hostname.endsWith('fantasy.espn.com') && s2 && swid) {
    headers.cookie = `espn_s2=${s2}; SWID=${swid}`;
  }

  // The full Sleeper player list is large and changes slowly: cache it an hour.
  const slow = target.hostname === 'api.sleeper.app' && target.pathname.startsWith('/v1/players/');
  const r = await fetch(target.toString(), {
    headers,
    redirect: 'follow',
    cf: slow ? { cacheTtl: 3600, cacheEverything: true } : { cacheTtl: 0 },
  });
  return new Response(r.body, {
    status: r.status,
    headers: {
      'content-type': r.headers.get('content-type') || 'application/json',
      'cache-control': 'no-store',
    },
  });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}
