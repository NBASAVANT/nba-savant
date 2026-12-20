// Cloudflare Pages Function: /api/read-shot
// Reads a fantasy matchup screenshot with Claude and returns the lineups as JSON text.
// Needs ANTHROPIC_API_KEY set in Cloudflare (Settings > Variables and Secrets).
// Optional TRACKER_PASSCODE: if set, only people who type it in Setup can read screenshots.

const prompt = me => `Read this fantasy football matchup screenshot (Sleeper, ESPN, Yahoo or similar). Return only JSON, no other text, shaped like:
{"league":"league name","platform":"Sleeper|ESPN|Yahoo|Other","scoring":"ppr|half|std|unknown","stage":"regular|playoffs|championship|consolation","me":{"team":"team name","score":0,"starters":[{"name":"full player name","pos":"QB|RB|WR|TE|K|DEF","nfl":"NFL team abbreviation","pts":0,"proj":0,"state":"pre|in|post|bye","opp_nfl":"opponent abbreviation","q":0,"clock":"m:ss"}]},"opp":{same shape}}
Rules: list starters only, never bench or IR. "me" is ${me ? `the team named or owned by "${me}" (if no match, the left or top team)` : 'usually the left or top team'}. pts is points scored so far (0 if not played). proj is the projected points shown for that player (0 if none). state: pre if the game has not started, in if it is being played, post if final, bye if no game. q and clock only for games in progress; halftime is q 2, clock "0:00". Use standard NFL abbreviations such as WAS, JAX, LAR, LV, LAC. If the league name is not shown, write the app name and the two team names. Use only what the screenshot shows.`;

export async function onRequest({ request, env }) {
  if (request.method === 'GET') {
    return json({ configured: !!env.ANTHROPIC_API_KEY, passcode: !!env.TRACKER_PASSCODE });
  }
  if (request.method !== 'POST') return json({ error: 'use POST' }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'Screenshot reading is not set up on this site yet' }, 503);
  if (env.TRACKER_PASSCODE && request.headers.get('x-pass') !== env.TRACKER_PASSCODE) {
    return json({ error: 'Wrong or missing passcode (Setup tab)' }, 401);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad request' }, 400); }
  const { image, media, me } = body || {};
  if (typeof image !== 'string' || !image || image.length > 7_000_000) return json({ error: 'image missing or too large' }, 400);
  const type = ['image/jpeg', 'image/png', 'image/webp'].includes(media) ? media : 'image/jpeg';

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
      max_tokens: 4000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: type, data: image } },
          { type: 'text', text: prompt(typeof me === 'string' ? me.slice(0, 60) : '') },
        ],
      }],
    }),
  });
  let d = null;
  try { d = await r.json(); } catch {}
  if (!r.ok) return json({ error: d?.error?.message || `Claude error ${r.status}` }, 502);
  const text = (d?.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  return json({ text });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
