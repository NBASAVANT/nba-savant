// Backyard Football live games.
// Each game is one Room. The phone that made the link is the host and runs the plays;
// the Room passes messages between the two phones and remembers the last down, so a
// dropped connection or a reloaded page picks the game back up.
import { DurableObject } from 'cloudflare:workers';

const CODE = /^[a-z2-9]{10}$/, TOKEN = /^[a-z2-9]{20}$/;
const KEEP = 3 * 60 * 60 * 1000;   // an untouched game is deleted after three hours
const MAX = 24 * 1024;             // characters in one message
const RATE = 90;                   // messages a second from one phone before it is cut off

// only the game's own pages may connect
const okOrigin = o => {
  try {
    const { protocol, hostname: h } = new URL(o);
    if (h === 'localhost' || h === '127.0.0.1') return true;
    return protocol === 'https:' && (h === 'nba-savant.pages.dev' || h.endsWith('.nba-savant.pages.dev'));
  } catch { return false; }
};

export default {
  async fetch(request, env) {
    const u = new URL(request.url), m = u.pathname.match(/^\/game\/([^/]+)$/);
    if (u.pathname === '/') return new Response('Backyard Football live games are up.');
    if (!m || !CODE.test(m[1])) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('This address is for the game only.', { status: 426 });
    if (!okOrigin(request.headers.get('Origin'))) return new Response('Not allowed', { status: 403 });
    if (!TOKEN.test(u.searchParams.get('token') || '')) return new Response('Bad request', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.count = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // seat: h is the phone that made the link, g is the friend who opened it
  async fetch(request) {
    const u = new URL(request.url), token = u.searchParams.get('token'), make = u.searchParams.get('make') === '1';
    const s = this.ctx.storage, [host, guest] = [await s.get('h'), await s.get('g')];
    const [client, server] = Object.values(new WebSocketPair());
    let seat = null, why = '';
    if (token === host) seat = 'h';
    else if (token === guest) seat = 'g';
    else if (!host) { if (make) { seat = 'h'; await s.put('h', token); } else why = 'gone'; }
    else if (!guest && !make) { seat = 'g'; await s.put('g', token); }
    else why = 'full';
    if (!seat) { // say why in words the page can show, then hang up
      server.accept(); server.send(JSON.stringify({ c: why })); server.close(4000, why);
      return new Response(null, { status: 101, webSocket: client });
    }
    for (const w of this.ctx.getWebSockets(seat)) { this.send(w, JSON.stringify({ c: 'moved' })); try { w.close(4001, 'moved'); } catch {} }
    this.ctx.acceptWebSocket(server, [seat]);
    server.serializeAttachment({ seat });
    await s.setAlarm(Date.now() + KEEP);
    const other = this.peer(seat);
    this.send(server, JSON.stringify({ c: 'hi', seat, peer: !!other, state: (await s.get('state')) || null }));
    if (other) this.send(other, JSON.stringify({ c: 'join' }));
    return new Response(null, { status: 101, webSocket: client });
  }

  peer(seat, not) {
    const l = this.ctx.getWebSockets(seat === 'h' ? 'g' : 'h').filter(w => w !== not && w.readyState === 1);
    return l[l.length - 1];
  }
  send(w, m) { try { w.send(m); } catch {} }

  // first letter: r passes a message to the other phone, s also remembers it, x ends the game for both
  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > MAX) return ws.close(4002, 'too big');
    const now = Date.now(), n = this.count.get(ws) || { at: now, n: 0 };
    if (now - n.at > 1000) { n.at = now; n.n = 0; }
    n.n++; this.count.set(ws, n);
    if (n.n > RATE) return ws.close(4003, 'too fast');
    const { seat } = ws.deserializeAttachment(), k = msg[0], other = this.peer(seat);
    if (k === 'r') { if (other) this.send(other, msg.slice(1)); }
    else if (k === 's' && seat === 'h') {
      await this.ctx.storage.put('state', msg.slice(1));
      await this.ctx.storage.setAlarm(now + KEEP);
    } else if (k === 'x') {
      for (const w of this.ctx.getWebSockets()) { if (w !== ws) this.send(w, JSON.stringify({ c: 'over' })); try { w.close(4004, 'over'); } catch {} }
      await this.wipe();
    }
  }

  async wipe() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }

  async webSocketClose(ws) {
    this.count.delete(ws);
    const { seat } = ws.deserializeAttachment() || {};
    try { ws.close(); } catch {}
    if (!seat || this.ctx.getWebSockets(seat).some(w => w !== ws && w.readyState === 1)) return; // already back on a new connection
    const other = this.peer(seat);
    if (other) this.send(other, JSON.stringify({ c: 'left' }));
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }

  async alarm() {
    if (this.ctx.getWebSockets().some(w => w.readyState === 1)) return this.ctx.storage.setAlarm(Date.now() + KEEP);
    await this.wipe();
  }
}
