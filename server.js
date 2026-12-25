'use strict';
/*
 * Two Strangers Match — real MVP server.
 * One Node.js service: serves public/ (the website) + WebSocket realtime chat.
 * No database needed: state is in memory; friends/reports/bans are saved to
 * data/store.json when the filesystem allows it.
 * NOTE: on Render's free plan the filesystem is TEMPORARY — data/store.json is
 * wiped on every restart/redeploy. Fine for testing; add a real database
 * (e.g. Render Postgres / Neon free) before a serious public launch.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const FRIEND_AT = 10;              // total messages before friend request unlocks
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_VOICE_BYTES = 1 * 1024 * 1024;
const MAX_TEXT_LEN = 1000;

const IDENTITIES = ['male', 'female', 'anonymous'];
const WANTS = ['any', 'male', 'female', 'anonymous'];
const MOODS = ['adda', 'sad', 'happy', 'bored', 'romantic', 'study'];
const SCOPES = ['world', 'bd'];
const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '🥰'];
const STICKERS = ['😀', '😂', '🥰', '😍', '😎', '🥺', '😴', '🤔', '👍', '❤️', '🔥', '🎉', '🌹', '☕', '🐱', '🐶', '🦋', '🌙', '⭐', '💯'];
const GIFS = ['wave', 'laugh', 'love', 'dance', 'wow', 'cry', 'clap', 'sleep'];
const GAMES = ['wyr', 'tod', 'rps'];
const COUNTRIES = ['BD','IN','PK','NP','LK','AE','SA','QA','KW','MY','SG','GB','US','CA','AU','DE','FR','IT','ES','JP','KR','CN','TR','EG'];

// Short basic bad-word list (Bangla / Banglish / English). Extend as needed.
const BAD_WORDS = ['fuck', 'shit', 'bitch', 'bastard', 'porn', 'sex chat', 'nude',
  'khanki', 'magi', 'bal ', 'chuda', 'sala ', 'harami', 'kutta', 'শালা', 'হারামি', 'খানকি', 'মাগি'];

// ---------- persistent store (best effort) ----------
let store = { tokens: {}, reports: [] };
try {
  if (fs.existsSync(STORE_FILE)) store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  if (!store.tokens) store.tokens = {};
  if (!store.reports) store.reports = [];
} catch (e) { console.warn('store load failed, starting empty:', e.message); }
let saveTimer = null;
function saveStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(store));
    } catch (e) { console.warn('store save failed (temporary fs?):', e.message); }
  }, 500);
}
function tokenRecord(token) {
  if (!store.tokens[token]) {
    store.tokens[token] = { token, nickname: '', avatar: '🙂', friends: {}, blocked: [], banned: false, createdAt: Date.now() };
  }
  return store.tokens[token];
}

// ---------- safety filter ----------
function filterText(text) {
  const t = String(text || '');
  if (/(https?:\/\/|www\.)\S+/i.test(t)) return 'link';
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return 'email';
  if (/(^|\s)@[A-Za-z0-9_.]{3,}/.test(t)) return 'handle';
  const digits = t.replace(/[^\d]/g, '');
  if (/(?:\+?\d[\s\-()]*){7,}\d/.test(t) && digits.length >= 7) return 'phone';
  const low = ' ' + t.toLowerCase() + ' ';
  for (const w of BAD_WORDS) if (low.includes(w)) return 'badword';
  return null;
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function keyOk(given) {
  if (!ADMIN_KEY || !given) return false;
  const a = Buffer.from(String(given)), b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

  if (url.pathname === '/admin' || url.pathname === '/api/admin/reports') {
    if (!ADMIN_KEY) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('ADMIN_KEY env var is not set on the server.'); }
    if (req.method === 'POST' && url.pathname === '/admin') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        const p = new URLSearchParams(body);
        if (!keyOk(p.get('key'))) { res.writeHead(403); return res.end('forbidden'); }
        const token = p.get('ban');
        if (token && store.tokens[token]) { store.tokens[token].banned = true; saveStore(); kickToken(token, 'banned'); }
        res.writeHead(302, { Location: '/admin?key=' + encodeURIComponent(p.get('key')) });
        res.end();
      });
      return;
    }
    if (!keyOk(url.searchParams.get('key'))) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('forbidden — add ?key=YOUR_ADMIN_KEY'); }
    if (url.pathname === '/api/admin/reports') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ online: users.size, reports: store.reports.slice(-100) }));
    }
    const rows = store.reports.slice(-100).reverse().map(r =>
      `<div style="border:1px solid #ddd;border-radius:12px;padding:12px;margin:10px 0">
        <b>${esc(new Date(r.at).toLocaleString())}</b> · reason: <b>${esc(r.reason)}</b><br>
        reporter token: <code>${esc(r.reporter)}</code><br>
        reported token: <code>${esc(r.reported)}</code> (${esc(r.reportedNick || '')})
        <form method="POST" style="display:inline">
          <input type="hidden" name="key" value="${esc(url.searchParams.get('key'))}">
          <input type="hidden" name="ban" value="${esc(r.reported)}">
          <button style="background:#c0392b;color:#fff;border:0;border-radius:8px;padding:6px 12px">Ban this device</button>
        </form>
        <pre style="white-space:pre-wrap;background:#fafafa;padding:8px;border-radius:8px">${esc((r.history || []).map(h => h.from + ': ' + h.text).join('\n'))}</pre>
      </div>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Two Strangers Match — Admin</title>
      <body style="font-family:system-ui;max-width:760px;margin:20px auto;padding:0 14px">
      <h2>🛡️ Reports (${store.reports.length}) · Online now: ${users.size}</h2>${rows || '<p>No reports yet.</p>'}</body>`);
  }

  // static files
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.normalize(path.join(PUBLIC_DIR, file));
  if (!full.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- realtime ----------
const wss = new WebSocketServer({ server, maxPayload: 4 * 1024 * 1024 });
const users = new Map();      // ws -> user
const byToken = new Map();    // token -> user (online)
let queue = [];               // users waiting for a match
const sessions = new Map();   // sessionId -> session

function send(user, obj) { if (user && user.ws.readyState === 1) user.ws.send(JSON.stringify(obj)); }
function onlineBreakdown() {
  const b = { male: 0, female: 0, anonymous: 0 };
  for (const u of users.values()) { const id = u.profile && u.profile.identity; if (id === 'male') b.male++; else if (id === 'female') b.female++; else b.anonymous++; }
  return b;
}
function broadcastOnline() { const breakdown = onlineBreakdown(); for (const u of users.values()) send(u, { type: 'online', count: users.size, breakdown }); }
function kickToken(token, why) {
  const u = byToken.get(token);
  if (u) { send(u, { type: 'kicked', why }); try { u.ws.close(); } catch (e) {} }
}
function cleanProfile(p) {
  p = p || {};
  return {
    nickname: String(p.nickname || 'অচেনা').slice(0, 24).trim() || 'অচেনা',
    avatar: String(p.avatar || '🙂').slice(0, 8),
    identity: IDENTITIES.includes(p.identity) ? p.identity : 'anonymous',
    want: WANTS.includes(p.want) ? p.want : 'any',
    mood: MOODS.includes(p.mood) ? p.mood : '',
    scope: SCOPES.includes(p.scope) ? p.scope : 'world',
    country: COUNTRIES.includes(p.country) ? p.country : 'BD',
    interests: Array.isArray(p.interests) ? p.interests.slice(0, 6).map(x => String(x).slice(0, 20)) : []
  };
}
function publicProfile(u) {
  return { nickname: u.profile.nickname, avatar: u.profile.avatar, identity: u.profile.identity,
    mood: u.profile.mood, country: u.profile.country, interests: u.profile.interests };
}
function friendListFor(token) {
  const rec = tokenRecord(token);
  return Object.values(rec.friends).map(f => ({
    token: f.token, nickname: f.nickname, avatar: f.avatar, msgs: f.msgs || 0,
    level: levelFor(f.msgs || 0), online: byToken.has(f.token)
  }));
}
function levelFor(msgs) {
  if (msgs >= 500) return 5; if (msgs >= 250) return 4; if (msgs >= 120) return 3;
  if (msgs >= 50) return 2; return 1;
}
function rateOk(user, bucket, limit, windowMs) {
  const now = Date.now();
  user.rates[bucket] = (user.rates[bucket] || []).filter(t => now - t < windowMs);
  if (user.rates[bucket].length >= limit) return false;
  user.rates[bucket].push(now);
  return true;
}

function compatible(a, b, relaxMood) {
  if (a === b || a.token === b.token) return false;
  if (a.session || b.session) return false;
  const ra = tokenRecord(a.token), rb = tokenRecord(b.token);
  if (ra.blocked.includes(b.token) || rb.blocked.includes(a.token)) return false;
  if (a.profile.scope === 'bd' && b.profile.country !== 'BD') return false;
  if (b.profile.scope === 'bd' && a.profile.country !== 'BD') return false;
  if (a.profile.want !== 'any' && b.profile.identity !== a.profile.want) return false;
  if (b.profile.want !== 'any' && a.profile.identity !== b.profile.want) return false;
  if (!relaxMood && a.profile.mood && b.profile.mood && a.profile.mood !== b.profile.mood) return false;
  return true;
}
function tryMatch() {
  queue = queue.filter(u => u.ws.readyState === 1 && !u.session);
  let changed = true;
  while (changed) {
    changed = false;
    outer:
    for (let i = 0; i < queue.length; i++) {
      for (let j = i + 1; j < queue.length; j++) {
        const a = queue[i], b = queue[j];
        const waited = Date.now() - Math.min(a.queueSince, b.queueSince) > 8000;
        if (compatible(a, b, waited)) {
          queue.splice(j, 1); queue.splice(i, 1);
          startSession(a, b, false);
          changed = true;
          break outer;
        }
      }
    }
  }
}
setInterval(tryMatch, 2000);

function startSession(a, b, asFriends) {
  const id = crypto.randomUUID();
  const s = {
    id, a, b, total: 0, friends: !!asFriends, reported: false,
    pendingFriendFrom: null,
    perm: { photo: { a: false, b: false }, voice: { a: false, b: false } },
    pendingPerm: { photo: null, voice: null },
    history: [], rps: {}, startedAt: Date.now()
  };
  sessions.set(id, s);
  a.session = s; b.session = s;
  const friendMsgs = asFriends ? ((tokenRecord(a.token).friends[b.token] || {}).msgs || 0) : 0;
  send(a, { type: 'matched', sessionId: id, partner: publicProfile(b), friends: s.friends, friendMsgs, level: levelFor(friendMsgs) });
  send(b, { type: 'matched', sessionId: id, partner: publicProfile(a), friends: s.friends, friendMsgs, level: levelFor(friendMsgs) });
  return s;
}
function partnerOf(user) {
  const s = user.session; if (!s) return null;
  return s.a === user ? s.b : s.a;
}
function sideOf(user) { return user.session && user.session.a === user ? 'a' : 'b'; }
function endSession(user, notifyPartner, reason) {
  const s = user.session; if (!s) return;
  const partner = partnerOf(user);
  sessions.delete(s.id);
  if (s.a) s.a.session = null;
  if (s.b) s.b.session = null;
  if (notifyPartner && partner) send(partner, { type: 'partner_left', reason: reason || 'left' });
  // chat history is dropped here unless it was reported (report keeps its own copy)
}
function bumpFriendMsgs(a, b) {
  const ra = tokenRecord(a.token), rb = tokenRecord(b.token);
  if (ra.friends[b.token]) ra.friends[b.token].msgs = (ra.friends[b.token].msgs || 0) + 1;
  if (rb.friends[a.token]) rb.friends[a.token].msgs = (rb.friends[a.token].msgs || 0) + 1;
  saveStore();
  return ra.friends[b.token] ? ra.friends[b.token].msgs : 0;
}
function makeFriends(a, b) {
  const ra = tokenRecord(a.token), rb = tokenRecord(b.token);
  ra.friends[b.token] = ra.friends[b.token] || { token: b.token, nickname: b.profile.nickname, avatar: b.profile.avatar, msgs: 0, since: Date.now() };
  rb.friends[a.token] = rb.friends[a.token] || { token: a.token, nickname: a.profile.nickname, avatar: a.profile.avatar, msgs: 0, since: Date.now() };
  ra.friends[b.token].nickname = b.profile.nickname; ra.friends[b.token].avatar = b.profile.avatar;
  rb.friends[a.token].nickname = a.profile.nickname; rb.friends[a.token].avatar = a.profile.avatar;
  saveStore();
}

wss.on('connection', (ws) => {
  const user = { ws, id: crypto.randomUUID(), token: null, profile: cleanProfile({}), session: null, queueSince: 0, rates: {}, alive: true };
  users.set(ws, user);
  ws.on('pong', () => { user.alive = true; });

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.type !== 'string') return;

    if (m.type === 'hello') {
      let token = String(m.token || '');
      if (!/^[A-Za-z0-9-]{16,80}$/.test(token)) token = crypto.randomUUID();
      const rec = tokenRecord(token);
      if (rec.banned) { send(user, { type: 'kicked', why: 'banned' }); return ws.close(); }
      const old = byToken.get(token);
      if (old && old !== user) { try { old.ws.close(); } catch (e) {} }
      user.token = token;
      user.profile = cleanProfile(m.profile);
      rec.nickname = user.profile.nickname; rec.avatar = user.profile.avatar; saveStore();
      byToken.set(token, user);
      send(user, { type: 'welcome', token, online: users.size, friends: friendListFor(token) });
      broadcastOnline();
      return;
    }
    if (!user.token) return; // must hello first
    if (tokenRecord(user.token).banned) { send(user, { type: 'kicked', why: 'banned' }); return ws.close(); }

    const partner = partnerOf(user);
    const s = user.session;

    switch (m.type) {
      case 'ping': send(user, { type: 'pong' }); break;

      case 'find': {
        if (s) break;
        if (!rateOk(user, 'find', 10, 60000)) { send(user, { type: 'error', code: 'rate', message: 'একটু ধীরে চেষ্টা করো।' }); break; }
        user.profile = cleanProfile(m.profile || user.profile);
        const rec = tokenRecord(user.token);
        rec.nickname = user.profile.nickname; rec.avatar = user.profile.avatar; saveStore();
        if (!queue.includes(user)) { user.queueSince = Date.now(); queue.push(user); }
        send(user, { type: 'searching', online: users.size });
        tryMatch();
        break;
      }
      case 'cancel_find':
        queue = queue.filter(u => u !== user);
        send(user, { type: 'search_cancelled' });
        break;

      case 'chat': case 'sticker': case 'gif': {
        if (!s || !partner) break;
        if (!rateOk(user, 'chat', 30, 10000)) { send(user, { type: 'error', code: 'rate', message: 'খুব দ্রুত message যাচ্ছে, একটু থামো।' }); break; }
        let payload;
        if (m.type === 'chat') {
          const text = String(m.text || '').slice(0, MAX_TEXT_LEN).trim();
          if (!text) break;
          const bad = filterText(text);
          if (bad) { send(user, { type: 'blocked_text', reason: bad }); break; }
          payload = { kind: 'text', text };
        } else if (m.type === 'sticker') {
          if (!STICKERS.includes(m.sticker)) break;
          payload = { kind: 'sticker', sticker: m.sticker };
        } else {
          if (!GIFS.includes(m.gif)) break;
          payload = { kind: 'gif', gif: m.gif };
        }
        const msgId = crypto.randomUUID();
        s.total += 1;
        s.history.push({ from: user.profile.nickname, text: payload.text || payload.sticker || ('GIF:' + payload.gif) });
        if (s.history.length > 50) s.history.shift();
        let friendMsgs = null;
        if (s.friends) friendMsgs = bumpFriendMsgs(user, partner);
        send(user, { type: 'msg_ack', msgId, total: s.total, friendMsgs, level: friendMsgs != null ? levelFor(friendMsgs) : null });
        send(partner, { type: 'msg', msgId, ...payload, total: s.total, friendMsgs, level: friendMsgs != null ? levelFor(friendMsgs) : null });
        break;
      }
      case 'typing': if (partner) send(partner, { type: 'typing', isTyping: !!m.isTyping }); break;
      case 'seen': if (partner) send(partner, { type: 'seen', msgId: String(m.msgId || '') }); break;
      case 'reaction':
        if (partner && REACTIONS.includes(m.emoji)) send(partner, { type: 'reaction', msgId: String(m.msgId || ''), emoji: m.emoji });
        break;

      case 'game': {
        if (!s || !partner || !GAMES.includes(m.game)) break;
        if (!rateOk(user, 'game', 30, 60000)) break;
        const action = String(m.action || '');
        if (m.game === 'rps' && action === 'choice') {
          if (!['rock', 'paper', 'scissors'].includes(m.choice)) break;
          s.rps[sideOf(user)] = m.choice;
          send(partner, { type: 'game', game: 'rps', action: 'opponent_chose' });
          if (s.rps.a && s.rps.b) {
            const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
            const winner = s.rps.a === s.rps.b ? 'draw' : (beats[s.rps.a] === s.rps.b ? 'a' : 'b');
            send(s.a, { type: 'game', game: 'rps', action: 'result', you: s.rps.a, them: s.rps.b, result: winner === 'draw' ? 'draw' : (winner === 'a' ? 'win' : 'lose') });
            send(s.b, { type: 'game', game: 'rps', action: 'result', you: s.rps.b, them: s.rps.a, result: winner === 'draw' ? 'draw' : (winner === 'b' ? 'win' : 'lose') });
            s.rps = {};
          }
        } else if (['start', 'vote', 'answer'].includes(action)) {
          send(partner, { type: 'game', game: m.game, action, question: String(m.question || '').slice(0, 200), choice: String(m.choice || '').slice(0, 40) });
        }
        break;
      }

      case 'friend_request': {
        if (!s || !partner || s.friends) break;
        if (s.total < FRIEND_AT) { send(user, { type: 'error', code: 'friend_locked', message: `আরও ${FRIEND_AT - s.total}টা message হলে Friend Request পাঠানো যাবে।`, total: s.total }); break; }
        s.pendingFriendFrom = sideOf(user);
        send(partner, { type: 'friend_request', from: publicProfile(user) });
        send(user, { type: 'friend_request_sent' });
        break;
      }
      case 'friend_response': {
        if (!s || !partner || !s.pendingFriendFrom || s.pendingFriendFrom === sideOf(user)) break;
        const accept = !!m.accept;
        s.pendingFriendFrom = null;
        if (accept) {
          s.friends = true;
          makeFriends(user, partner);
          const fm = (tokenRecord(user.token).friends[partner.token] || {}).msgs || 0;
          send(user, { type: 'friends_now', friendMsgs: fm, level: levelFor(fm), friends: friendListFor(user.token) });
          send(partner, { type: 'friends_now', friendMsgs: fm, level: levelFor(fm), friends: friendListFor(partner.token) });
        } else {
          send(partner, { type: 'friend_declined' });
        }
        break;
      }

      case 'permission_request': {
        if (!s || !partner) break;
        const kind = m.kind === 'voice' ? 'voice' : 'photo';
        if (!s.friends) { send(user, { type: 'error', code: 'not_friends', message: 'বন্ধু হলেই ছবি/voice পাঠানো যাবে।' }); break; }
        if (s.perm[kind][sideOf(user)]) { send(user, { type: 'permission_granted', kind }); break; }
        s.pendingPerm[kind] = sideOf(user);
        send(partner, { type: 'permission_request', kind, from: publicProfile(user) });
        send(user, { type: 'permission_waiting', kind });
        break;
      }
      case 'permission_response': {
        if (!s || !partner) break;
        const kind = m.kind === 'voice' ? 'voice' : 'photo';
        if (!s.pendingPerm[kind] || s.pendingPerm[kind] === sideOf(user)) break;
        const askerSide = s.pendingPerm[kind];
        s.pendingPerm[kind] = null;
        if (m.accept) {
          s.perm[kind][askerSide] = true;
          send(partner, { type: 'permission_granted', kind });
          send(user, { type: 'permission_given', kind });
        } else {
          send(partner, { type: 'permission_declined', kind });
        }
        break;
      }
      case 'media': {
        if (!s || !partner) break;
        const kind = m.kind === 'voice' ? 'voice' : 'photo';
        if (!s.friends) { send(user, { type: 'error', code: 'not_friends', message: 'বন্ধু হলেই ছবি/voice পাঠানো যাবে।' }); break; }
        if (!s.perm[kind][sideOf(user)]) { send(user, { type: 'error', code: 'no_permission', message: 'প্রথমবার পাঠানোর আগে অনুমতি নিতে হবে।' }); break; }
        if (!rateOk(user, 'media', 20, 60000)) { send(user, { type: 'error', code: 'rate', message: 'একটু ধীরে পাঠাও।' }); break; }
        const data = String(m.data || '');
        const okMime = kind === 'photo'
          ? /^data:image\/(jpeg|png|webp);base64,/.test(data)
          : /^data:audio\/(webm|ogg|mp4|mpeg);base64,/.test(data);
        const approxBytes = Math.floor(data.length * 3 / 4);
        const limit = kind === 'photo' ? MAX_PHOTO_BYTES : MAX_VOICE_BYTES;
        if (!okMime || approxBytes > limit) { send(user, { type: 'error', code: 'media_invalid', message: kind === 'photo' ? 'ছবিটা বেশি বড় বা ঠিক format-এ নেই।' : 'Voice-টা বেশি বড় বা ঠিক format-এ নেই।' }); break; }
        const msgId = crypto.randomUUID();
        s.history.push({ from: user.profile.nickname, text: kind === 'photo' ? '[photo]' : '[voice]' });
        send(user, { type: 'msg_ack', msgId, total: s.total });
        send(partner, { type: 'msg', msgId, kind, data, total: s.total });
        break;
      }

      case 'next': case 'leave': {
        queue = queue.filter(u => u !== user);
        endSession(user, true, m.type === 'next' ? 'next' : 'left');
        send(user, { type: 'left' });
        break;
      }
      case 'report': {
        if (!partner) break;
        if (!rateOk(user, 'report', 5, 3600000)) break;
        if (s) s.reported = true;
        store.reports.push({
          at: Date.now(), reason: String(m.reason || 'other').slice(0, 60),
          reporter: user.token, reported: partner.token, reportedNick: partner.profile.nickname,
          history: s ? s.history.slice(-50) : []
        });
        if (store.reports.length > 500) store.reports = store.reports.slice(-500);
        saveStore();
        send(user, { type: 'reported' });
        endSession(user, true, 'reported');
        break;
      }
      case 'block': {
        if (!partner) break;
        const rec = tokenRecord(user.token);
        if (!rec.blocked.includes(partner.token)) rec.blocked.push(partner.token);
        saveStore();
        send(user, { type: 'blocked' });
        endSession(user, true, 'blocked');
        break;
      }

      case 'friend_invite': {
        if (s) break;
        const rec = tokenRecord(user.token);
        const ft = String(m.friendToken || '');
        if (!rec.friends[ft]) { send(user, { type: 'error', code: 'not_friend_list', message: 'এই বন্ধু তোমার list-এ নেই।' }); break; }
        const friend = byToken.get(ft);
        if (!friend) { send(user, { type: 'error', code: 'friend_offline', message: 'বন্ধু এখন online নেই।' }); break; }
        if (friend.session) { send(user, { type: 'error', code: 'friend_busy', message: 'বন্ধু এখন অন্য chat-এ আছে।' }); break; }
        friend.pendingInviteFrom = user.token;
        send(friend, { type: 'friend_invite', from: publicProfile(user), fromToken: user.token });
        send(user, { type: 'friend_invite_sent' });
        break;
      }
      case 'friend_invite_response': {
        const fromToken = String(m.fromToken || '');
        if (user.pendingInviteFrom !== fromToken) break;
        user.pendingInviteFrom = null;
        const friend = byToken.get(fromToken);
        if (!friend) break;
        if (m.accept && !user.session && !friend.session) {
          queue = queue.filter(u => u !== user && u !== friend);
          startSession(friend, user, true);
        } else {
          send(friend, { type: 'friend_invite_declined' });
        }
        break;
      }
      case 'friends_refresh':
        send(user, { type: 'friends', friends: friendListFor(user.token) });
        break;
    }
  });

  ws.on('close', () => {
    queue = queue.filter(u => u !== user);
    endSession(user, true, 'disconnected');
    users.delete(ws);
    if (user.token && byToken.get(user.token) === user) byToken.delete(user.token);
    broadcastOnline();
  });
  ws.on('error', () => {});
});

setInterval(() => {
  for (const u of users.values()) {
    if (!u.alive) { try { u.ws.terminate(); } catch (e) {} continue; }
    u.alive = false;
    try { u.ws.ping(); } catch (e) {}
  }
}, 30000);

server.listen(PORT, () => console.log(`Two Strangers Match running on port ${PORT}`));
