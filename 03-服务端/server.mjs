import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createNetServer } from 'node:net';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { randomUUID, randomBytes, createHash, createCipheriv, createDecipheriv, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkText } from './moderation.mjs';
import qrcode from './vendor/qrcode.cjs';
import { gzipSync } from 'node:zlib';
const gzCache = new Map();

const PUB = fileURLToPath(new URL('./public/', import.meta.url));
const DBF = fileURLToPath(new URL('./data.json', import.meta.url));
const FILES_DIR = process.env.FILES_DIR || fileURLToPath(new URL('./files/', import.meta.url));
const MEDIA_MAX = Number(process.env.MEDIA_MAX_BYTES || 2 * 1024 * 1024);
const MEDIA_DAY_CAP = Number(process.env.MEDIA_DAY_CAP || 80);
const AUTO_MEM_GAP = Number(process.env.AUTO_MEM_GAP_MS || 12 * 3600000);
const AUTO_MEM_MIN_MSGS = Number(process.env.AUTO_MEM_MIN_MSGS || 8);
const MEDIA_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'application/pdf', 'text/plain', 'application/zip', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'];
try { mkdirSync(FILES_DIR, { recursive: true }); } catch {}
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const INVITE = String(process.env.INVITE_CODES || '').split(',').map((s) => s.trim()).filter(Boolean);
// 管理口：只在带了正确 x-admin-key 时可用；没配就整个关掉
const ADMIN_KEY = String(process.env.ADMIN_KEY || '');
// TLS：三个都给了才起 https 监听，缺一个就当作没配
const TLS_PORT = Number(process.env.TLS_PORT || 0);
const TLS_CERT = process.env.TLS_CERT || '';
const TLS_KEY = process.env.TLS_KEY || '';
// 价目表：元 / 百万 token，文件热加载；表里没有的模型不猜价格
const PRICE_FILE = process.env.PRICE_FILE || fileURLToPath(new URL('./pricing.json', import.meta.url));
let PRICES = {};
let priceStamp = 0;
function prices() {
  try {
    const st = statSync(PRICE_FILE);
    if (st.mtimeMs !== priceStamp) { priceStamp = st.mtimeMs; PRICES = JSON.parse(readFileSync(PRICE_FILE, 'utf8')); }
  } catch {}
  return PRICES;
}
function costOf(u) {
  if (!u) return null;
  const p = prices()[u.model];
  if (!p || typeof p.in !== 'number' || typeof p.out !== 'number') return null;
  return Number((((u.in * p.in) + (u.out * p.out)) / 1e6).toFixed(6));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const SESSION_TTL_MS = Number(process.env.SESSION_TTL_DAYS || 30) * 86400000;
const SESSION_PER_USER = Number(process.env.SESSION_PER_USER || 10);

// 会话：值可能是旧的裸 userId 字符串，也可能是 {uid, ts}
function sessGet(tok) {
  const s = tok && db.sessions[tok];
  if (!s) return null;
  const uid = typeof s === 'string' ? s : s.uid;
  const ts = typeof s === 'string' ? 0 : Number(s.ts || 0);
  if (Date.now() - ts > SESSION_TTL_MS) { delete db.sessions[tok]; return null; }
  if (typeof s === 'object') s.ts = Date.now();
  return uid || null;
}

// ---- WebSocket 推送（零依赖，RFC6455 最小实现）----
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const wsClients = new Set();

function wsAccept(key) {
  return createHash('sha1').update(String(key) + WS_GUID).digest('base64');
}

function wsEncode(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x81;
  return Buffer.concat([head, payload]);
}

function wsSend(c, obj) {
  if (!c || !c.sock || c.sock.destroyed) return;
  try { c.sock.write(wsEncode(obj)); } catch (e) { }
}

function pushUser(uid, obj) {
  for (const c of wsClients) if (c.uid === uid) wsSend(c, obj);
}

function pushConv(convId, obj, exceptUid) {
  const c = db.convs[convId];
  if (!c) return;
  for (const m of c.members) if (m !== exceptUid) pushUser(m, obj);
}

function handleWsMsg(c, txt) {
  let m = null;
  try { m = JSON.parse(txt); } catch (e) { return; }
  if (!m || m.type !== 'sig') return;
  const conv = db.convs[m.convId];
  if (!conv || !conv.members.includes(c.uid)) return;
  const to = String(m.to || '');
  if (!to || to === c.uid || !conv.members.includes(to) || !db.users[to]) return;
  pushUser(to, { type: 'sig', convId: m.convId, from: c.uid, fromName: (db.users[c.uid] || {}).name || '', data: m.data || null });
}

function attachWs(server) {
  server.on('upgrade', (req, sock) => {
    const u = new URL(req.url, 'http://x');
    const key = req.headers['sec-websocket-key'];
    if (u.pathname !== '/ws' || !key) { sock.destroy(); return; }
    const uid = sessGet(u.searchParams.get('token') || '');
    if (!uid) {
      try { sock.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); } catch (e) { }
      sock.destroy();
      return;
    }
    try {
      sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n');
    } catch (e) { sock.destroy(); return; }
    const c = { sock, uid };
    wsClients.add(c);
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) break;
        const op = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        const need = off + (masked ? 4 : 0) + len;
        if (buf.length < need) break;
        const payStart = off + (masked ? 4 : 0);
        const pay = Buffer.from(buf.slice(payStart, need));
        const maskKey = masked ? buf.slice(off, off + 4) : null;
        buf = buf.slice(need);
        if (op === 8) { wsClients.delete(c); try { sock.end(); } catch (e) { } return; }
        if (op === 9) { try { sock.write(Buffer.from([0x8a, 0])); } catch (e) { } }
        if (op === 1) {
          if (maskKey) for (let i = 0; i < pay.length; i++) pay[i] ^= maskKey[i % 4];
          handleWsMsg(c, pay.toString('utf8'));
        }
      }
    });
    const drop = () => wsClients.delete(c);
    sock.on('close', drop);
    sock.on('error', drop);
    wsSend(c, { type: 'hello', uid: uid, at: Date.now() });
  });
}

// 极简滑动窗口限流：key -> {n, t0}
const RL = new Map();
function rlHit(key, limit, winMs) {
  const now = Date.now();
  let e = RL.get(key);
  if (!e || now - e.t0 > winMs) { e = { n: 0, t0: now }; RL.set(key, e); }
  e.n += 1;
  if (RL.size > 5000) for (const [k, v] of RL) if (now - v.t0 > winMs) RL.delete(k);
  return e.n <= limit;
}
function rlPeek(key, limit, winMs) {
  const e = RL.get(key);
  if (!e) return false;
  if (Date.now() - e.t0 > winMs) { RL.delete(key); return false; }
  return e.n >= limit;
}
function rlClear(key) { RL.delete(key); }
function clientIp(req) {
  return String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

let db;
let saving = Promise.resolve();
let saveCount = 0;
function hashPwd(pwd) {
  const salt = randomBytes(16).toString('hex');
  const buf = scryptSync(String(pwd), salt, 32);
  return 'scrypt$' + salt + '$' + buf.toString('hex');
}
function checkPwd(pwd, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const buf = scryptSync(String(pwd), parts[1], 32);
    const want = Buffer.from(parts[2], 'hex');
    return buf.length === want.length && timingSafeEqual(buf, want);
  } catch { return false; }
}
function userByName(name) {
  const raw = String(name || '').trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  return Object.values(db.users || {}).find(u => String(u.username || '').toLowerCase() === low || (u.phone && u.phone === raw)) || null;
}
function makeAiFor(uid) {
  const aid = 'ai_' + randomUUID().slice(0, 8);
  const cid = 'c_' + randomUUID().slice(0, 8);
  db.ais[aid] = { id: aid, ownerId: uid, name: '阿蓝', tagline: '刚出生，还在学你说话。', persona: '安静、好奇、记得细节，说话短。', model: 'deepseek-chat', provider: 'https://api.deepseek.com/v1', apiKey: '', status: 'auto', autoMem: true, lastAutoMem: Date.now() };
  db.convs[cid] = { id: cid, type: 'dm', title: '阿蓝', members: [uid, aid] };
  db.msgs[cid] = [{ id: randomUUID(), from: aid, type: 'ai', text: '我在这儿。可以先给我一把 Key，没有也能聊，只是我笨一点。', ts: Date.now() }];
  db.memories[aid] = [];
  return aid;
}
async function newSession(uid) {
  const t = randomUUID();
  const now2 = Date.now();
  for (const [k, s] of Object.entries(db.sessions)) {
    const sts = typeof s === 'string' ? 0 : Number((s && s.ts) || 0);
    if (now2 - sts > SESSION_TTL_MS) delete db.sessions[k];
  }
  db.sessions[t] = { uid: uid, ts: now2 };
  const mine = Object.entries(db.sessions).filter(([, s]) => (typeof s === 'string' ? s : s.uid) === uid)
    .sort((a, b) => Number((b[1] && b[1].ts) || 0) - Number((a[1] && a[1].ts) || 0));
  for (const [k] of mine.slice(SESSION_PER_USER)) delete db.sessions[k];
  return t;
}
async function loadDb() {
  try { db = JSON.parse(await readFile(DBF, 'utf8')); }
  catch {
    let recovered = false;
    try { db = JSON.parse(await readFile(DBF + '.bak', 'utf8')); recovered = true; } catch {}
    if (!recovered) { db = seed(); await saveDb(); }
  }
  let dirty = false;
  for (const ai of Object.values(db.ais || {})) {
    if (ai.apiKey && !String(ai.apiKey).startsWith(PREFIX)) { ai.apiKey = encKey(ai.apiKey); dirty = true; }
  }
  db.sessions = db.sessions || {};
  const now = Date.now();
  for (const [tok, s] of Object.entries(db.sessions)) {
    const ts = typeof s === 'string' ? 0 : Number((s && s.ts) || 0);
    if (now - ts > SESSION_TTL_MS) { delete db.sessions[tok]; dirty = true; }
  }
  for (const uid of new Set(Object.values(db.sessions).map(s => (typeof s === 'string' ? s : s && s.uid)).filter(Boolean))) {
    const mine = Object.entries(db.sessions).filter(([, s]) => (typeof s === 'string' ? s : s.uid) === uid)
      .sort((a, b) => Number((b[1] && b[1].ts) || 0) - Number((a[1] && a[1].ts) || 0));
    for (const [tok] of mine.slice(SESSION_PER_USER)) { delete db.sessions[tok]; dirty = true; }
  }
  db.friends = db.friends || {};
  for (const u of Object.values(db.users || {})) {
    if (!u.username) { u.username = String(u.phone || ('user' + String(u.id).slice(-4))); dirty = true; }
    if (!u.pwd) { u.pwd = hashPwd(String(u.phone || '000000').slice(-6)); u.mustChange = true; dirty = true; }
  }

  if (!db.files) { db.files = {}; dirty = true; }
  if (!db.reports) { db.reports = []; dirty = true; }
  db.requests = db.requests || {};
  db.notices = db.notices || {};
  db.invites = db.invites || {};
  db.reads = db.reads || {};
  db.typing = db.typing || {};
  db.proactive = db.proactive || {};
  if (!db.reminders) { db.reminders = []; dirty = true; }
  if (!db.prefs) { db.prefs = {}; dirty = true; }
  if (!db.favs) { db.favs = {}; dirty = true; }
  if (!db.sched) { db.sched = []; dirty = true; }
  if (!db.moments) { db.moments = []; dirty = true; }
  if (!Array.isArray(db.cards) || !db.cards.length) { db.cards = officialCards(); dirty = true; }
  for (const ai of Object.values(db.ais || {})) {
    if (typeof ai.allowInvite !== 'boolean') { ai.allowInvite = true; dirty = true; }
    if (typeof ai.allowDm !== 'boolean') { ai.allowDm = false; dirty = true; }
    if (typeof ai.status !== 'string') { ai.status = 'auto'; dirty = true; }
    if (typeof ai.proactive !== 'boolean') { ai.proactive = false; dirty = true; }
    if (typeof ai.activity !== 'string') { ai.activity = ''; dirty = true; }
    if (typeof ai.autoMem !== 'boolean') { ai.autoMem = true; dirty = true; }
    if (typeof ai.lastAutoMem !== 'number') { ai.lastAutoMem = Date.now(); dirty = true; }
    if (!ai.card || typeof ai.card !== 'object') { ai.card = {}; dirty = true; }
  }
  for (const c of Object.values(db.convs || {})) {
    if (c.type === 'group' && !c.creatorId) {
      c.creatorId = c.members.find((m) => db.users[m]) || c.members[0];
      dirty = true;
    }
  }
  if (dirty) await saveDb();
}
async function saveDb() {
  const body = JSON.stringify(db, null, 1);
  saving = saving.then(async () => {
    const tmp = DBF + '.tmp';
    await writeFile(tmp, body);
    if (++saveCount % 20 === 0) { try { await writeFile(DBF + '.bak', body); } catch {} }
    await rename(tmp, DBF);
  }).catch(() => {});
  await saving;
}
function logMod(kind, who, text, hit) {
  db.modLog = db.modLog || [];
  db.modLog.push({ ts: Date.now(), kind, who, hit, text: String(text).slice(0, 200) });
  if (db.modLog.length > 500) db.modLog = db.modLog.slice(-500);
}

const SECRET_FILE = fileURLToPath(new URL('./secret.key', import.meta.url));
function loadSecret() {
  if (process.env.KEY_SECRET) return Buffer.from(process.env.KEY_SECRET, 'utf8');
  try { return readFileSync(SECRET_FILE); } catch {}
  const b = randomBytes(32);
  writeFileSync(SECRET_FILE, b, { mode: 0o600 });
  return b;
}
const AES = createHash('sha256').update(loadSecret()).digest();
const PREFIX = 'enc:v1:';

function encKey(plain) {
  if (!plain) return '';
  if (String(plain).startsWith(PREFIX)) return plain;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', AES, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return PREFIX + iv.toString('base64') + ':' + c.getAuthTag().toString('base64') + ':' + ct.toString('base64');
}

function decKey(stored) {
  if (!stored) return '';
  if (!String(stored).startsWith(PREFIX)) return String(stored);
  try {
    const parts = String(stored).slice(PREFIX.length).split(':');
    const d = createDecipheriv('aes-256-gcm', AES, Buffer.from(parts[0], 'base64'));
    d.setAuthTag(Buffer.from(parts[1], 'base64'));
    return Buffer.concat([d.update(Buffer.from(parts[2], 'base64')), d.final()]).toString('utf8');
  } catch { return ''; }
}

const BJ_OFFSET = 8 * 3600000;
function bjDate(ts) { return new Date((ts || Date.now()) + BJ_OFFSET); }

function presenceOf(ai) {
  const mode = String((ai && ai.status) || 'auto');
  if (mode === 'online' || mode === 'busy' || mode === 'asleep') return mode;
  const d = bjDate();
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return (h >= 23.5 || h < 7) ? 'asleep' : 'online';
}

function clockText(ts) {
  const d = bjDate(ts);
  const w = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getUTCDay()];
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCMonth() + 1 + '月' + d.getUTCDate() + '日 ' + w + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

// 模型给的提醒时间是北京时间，转成 epoch
function bjParse(when) {
  const m = String(when || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5]));
}

function ageText(ms) {
  const d = Math.floor(ms / 86400000);
  if (d < 2) return '';
  if (d < 30) return '（' + d + '天前记的）';
  return '（' + Math.floor(d / 30) + '个月前记的）';
}

function gapText(ms) {
  if (!ms || ms < 0) return '';
  const m = Math.floor(ms / 60000);
  if (m < 2) return '刚刚';
  if (m < 60) return m + ' 分钟前';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时前';
  return Math.floor(h / 24) + ' 天前';
}

function aiPublic(ai) {
  const o = Object.assign({}, ai);
  o.hasKey = Boolean(ai.apiKey);
  o.presence = presenceOf(ai);
  delete o.apiKey;
  return o;
}

function newConvId() { return 'c_' + randomUUID().slice(0, 8); }

function notice(uid, text) {
  db.notices = db.notices || {};
  const list = (db.notices[uid] = db.notices[uid] || []);
  list.unshift({ id: randomUUID(), ts: Date.now(), text });
  if (list.length > 50) list.length = 50;
}

function makeRequest(kind, ai, fromUid, convId) {
  const r = { id: randomUUID(), ts: Date.now(), kind, aiId: ai.id, fromUid, status: 'pending' };
  if (convId) r.convId = convId;
  db.requests = db.requests || {};
  db.requests[r.id] = r;
  const who = (db.users[fromUid] || {}).name || '有人';
  const what = kind === 'invite'
    ? '把你的 ' + ai.name + ' 拉进群「' + ((db.convs[convId] || {}).title || '') + '」'
    : '和你的 ' + ai.name + ' 私聊';
  notice(ai.ownerId, who + ' 想' + what + '；同意与否在通讯录顶部');
  return r;
}

// ---------- 商业化：钱包 / 会员 / 订单 / 兑换码 / 官方 Key / 绘图 ----------
const PLANS = [
  { id: 'pro_month', name: '月卡', price: 19, days: 30, credits: 6 },
  { id: 'pro_year', name: '年卡', price: 168, days: 365, credits: 90 }
];
const FREE_CREDITS = 3;
const LOCKED_BG = ['gilded', 'aurora', 'sakura'];
function yuan(n) { return Number(Number(n || 0).toFixed(4)); }
function planOf(id) { return PLANS.find(function (p) { return p.id === id; }) || null; }
function isMember(uid) { const m = (db.members || {})[uid]; return Boolean(m && Number(m.until) > Date.now()); }
function memberView(uid) {
  const m = (db.members || {})[uid];
  if (!m || Number(m.until) <= Date.now()) return null;
  return { tier: m.tier || 'pro', until: Number(m.until) };
}
function walletOf(uid) {
  db.wallet = db.wallet || {};
  let w = db.wallet[uid];
  if (!w) { w = db.wallet[uid] = { credits: FREE_CREDITS, spent: 0, granted: FREE_CREDITS }; }
  return w;
}
function ledgerPush(uid, kind, amount, note) {
  db.ledger = db.ledger || [];
  db.ledger.push({ id: randomUUID(), uid: uid, kind: kind, amount: yuan(amount), note: String(note || '').slice(0, 60), ts: Date.now() });
  if (db.ledger.length > 500) db.ledger.splice(0, db.ledger.length - 500);
}
function addCredits(uid, amount, kind, note) {
  const w = walletOf(uid);
  w.credits = yuan(Number(w.credits) + Number(amount));
  if (Number(amount) < 0) w.spent = yuan(Number(w.spent) + Math.abs(Number(amount)));
  ledgerPush(uid, kind, amount, note);
  return w;
}
function chargeAi(ai, usage) {
  if (!ai || !ai.ownerId || !usage) return;
  const cost = typeof usage.cost === 'number' ? usage.cost : costOf(usage);
  if (!cost) return;
  addCredits(ai.ownerId, -cost, 'chat', usage.model + ' ' + (usage.in || 0) + '/' + (usage.out || 0));
}
function keyOf(ai) {
  const own = decKey(ai.apiKey);
  if (own) return { key: own, provider: ai.provider, model: ai.model, official: false };
  const off = db.official;
  if (off && off.enabled) {
    const k = decKey(off.key || '');
    if (k) return { key: k, provider: off.provider || 'https://api.deepseek.com/v1', model: off.model || 'deepseek-chat', official: true };
  }
  return null;
}
function grantMember(uid, days, credits, note) {
  db.members = db.members || {};
  const cur = db.members[uid];
  const base = cur && Number(cur.until) > Date.now() ? Number(cur.until) : Date.now();
  db.members[uid] = { tier: 'pro', since: (cur && cur.since) || Date.now(), until: base + Math.max(1, Number(days) || 30) * 86400000 };
  if (Number(credits) > 0) addCredits(uid, Number(credits), 'member', note || '会员额度');
  return db.members[uid];
}
function drawPrice(uid) {
  const p = Number((db.draw && db.draw.price) || 0.2);
  return yuan(isMember(uid) ? p / 2 : p);
}
function drawReady() { return Boolean(db.draw && db.draw.enabled && decKey(db.draw.key || '')); }
function officialReady() { return Boolean(db.official && db.official.enabled && decKey(db.official.key || '')); }
const DRAW_SIZES = ['1024x1024','864x1152','1152x864','1280x720','720x1280','832x1248','1248x832'];
function drawSize(s) {
  const v = String(s || '').trim().toLowerCase();
  if (!/^\d{3,4}x\d{3,4}$/.test(v)) return '1024x1024';
  const w = Number(v.split('x')[0]);
  const h = Number(v.split('x')[1]);
  if (!(w >= 256 && w <= 2048 && h >= 256 && h <= 2048)) return '1024x1024';
  const ark = /volces\.com|ark\.cn-beijing/.test(String((db.draw && db.draw.provider) || ''));
  if (ark && DRAW_SIZES.indexOf(v) < 0) return '1024x1024';
  return v;
}
async function genImage(prompt) {
  const cfg = db.draw || {};
  const key = decKey(cfg.key || '');
  if (!key) return { error: '绘图服务还没配 Key' };
  const base = String(cfg.provider || 'https://ark.cn-beijing.volces.com/api/v3').replace(/\/$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(function () { ctl.abort(); }, 60000);
  try {
    const r = await fetch(base + '/images/generations', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: cfg.model, prompt: prompt, size: drawSize(cfg.size), response_format: 'b64_json', n: 1, watermark: false })
    });
    const j = await r.json().catch(function () { return {}; });
    const item = (j.data && j.data[0]) || null;
    if (!item) return { error: (j.error && (j.error.message || j.error.code)) || ('生成失败 ' + r.status) };
    if (item.b64_json) return { buf: Buffer.from(String(item.b64_json), 'base64') };
    if (item.url) {
      const ir = await fetch(item.url);
      if (!ir.ok) return { error: '取图失败 ' + ir.status };
      return { buf: Buffer.from(await ir.arrayBuffer()) };
    }
    return { error: '接口没给图' };
  } catch (e) {
    return { error: '生成失败：' + (e.message || 'unknown') };
  } finally { clearTimeout(timer); }
}
const WX_API = process.env.WX_BASE || 'https://api.mch.weixin.qq.com';
async function wxAuthHeader(method, urlPath, bodyStr) {
  const wx = (db.pay && db.pay.wx) || {};
  const pem = String(wx.privateKey || '').replace(/\\n/g, String.fromCharCode(10));
  if (!pem) return null;
  const { createSign } = await import('node:crypto');
  const nonce = randomBytes(16).toString('hex');
  const ts = Math.floor(Date.now() / 1000);
  const msg = method + String.fromCharCode(10) + urlPath + String.fromCharCode(10) + ts + String.fromCharCode(10) + nonce + String.fromCharCode(10) + bodyStr + String.fromCharCode(10);
  const sig = createSign('RSA-SHA256').update(msg).sign(pem, 'base64');
  return 'WECHATPAY2-SHA256-RSA2048 mchid="' + wx.mchid + '",nonce_str="' + nonce + '",signature="' + sig + '",timestamp="' + ts + '",serial_no="' + wx.serial + '"';
}
async function wxNative(order) {
  const wx = (db.pay && db.pay.wx) || {};
  if (!wx.enabled || !wx.mchid || !wx.appid || !wx.serial || !wx.privateKey) return null;
  const urlPath = '/v3/pay/transactions/native';
  const payload = {
    appid: wx.appid, mchid: wx.mchid,
    description: 'AI星球会员 ' + order.planId,
    out_trade_no: order.id,
    amount: { total: Math.round(order.amount * 100), currency: 'CNY' }
  };
  if (wx.notifyUrl) payload.notify_url = wx.notifyUrl;
  const bodyStr = JSON.stringify(payload);
  const auth = await wxAuthHeader('POST', urlPath, bodyStr);
  if (!auth) return null;
  try {
    const r = await fetch(WX_API + urlPath, { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth, accept: 'application/json' }, body: bodyStr });
    const j = await r.json().catch(function () { return {}; });
    if (j.code_url) return String(j.code_url);
    console.log('wx pay error ' + r.status + ' ' + JSON.stringify(j).slice(0, 160));
  } catch (e) { console.log('wx pay fail ' + e.message); }
  return null;
}
function payReady() {
  const wx = (db.pay && db.pay.wx) || {};
  return Boolean(wx.enabled && wx.mchid && wx.appid && wx.serial && wx.privateKey);
}
function qrDataUrl(text) {
  try { const q = qrcode(0, 'M'); q.addData(String(text)); q.make(); return q.createDataURL(6, 12); } catch (e) { return ''; }
}
async function wxQuery(outTradeNo) {
  const wx = (db.pay && db.pay.wx) || {};
  const urlPath = '/v3/pay/transactions/out-trade-no/' + encodeURIComponent(String(outTradeNo)) + '?mchid=' + encodeURIComponent(String(wx.mchid || ''));
  const auth = await wxAuthHeader('GET', urlPath, '');
  if (!auth) return { error: '商户私钥读不出来' };
  try {
    const r = await fetch(WX_API + urlPath, { method: 'GET', headers: { accept: 'application/json', authorization: auth } });
    const j = await r.json().catch(function () { return {}; });
    if (!r.ok) return { error: (j && j.message) || ('查询失败 ' + r.status) };
    return { state: String(j.trade_state || ''), paid: j.trade_state === 'SUCCESS', detail: j };
  } catch (e) { return { error: e.message || 'unknown' }; }
}
function settleOrder(o) {
  if (!o || o.status === 'paid') return false;
  const pl = planOf(o.planId);
  o.status = 'paid'; o.paidAt = Date.now(); o.paidBy = o.paidBy || 'wx';
  if (pl) grantMember(o.uid, pl.days, pl.credits, '订单 ' + o.id);
  notice(o.uid, '充值到账：' + (pl ? pl.name : o.planId));
  return true;
}
function pubOrder(o) {
  return { id: o.id, planId: o.planId, amount: o.amount, status: o.status, createdAt: o.createdAt, paidAt: o.paidAt || 0, payMode: o.payMode || 'manual', hasQr: Boolean(o.codeUrl) };
}function officialCards() {
  return [
    {
      id: 'k_lan', name: '澜', en: 'LAN', role: '甲 方 · 时间记录者', age: '28 岁', height: '182cm',
      tags: ['话少', '记性极好', '夜猫子'],
      tagline: '话不多，但记得你上次说到哪。',
      persona: '安静、克制、记得细节。不追问，不评价，只在对方需要时说一句有用的。',
      story: '你们认识三年。他从不问你为什么半夜还醒着，只是第二天早上把咖啡放在门口。他的记事本写满了别人的小事——你的膝盖、复查的日期、你不喜欢被催——唯独没有他自己那一页。',
      flip: '背面只有一行字：你说「没关系」的那次，其实有关系。',
      call: '你', opener: '在。'
    },
    {
      id: 'k_feng', name: '风', en: 'FENG', role: '甲 方 · 话多的人', age: '26 岁', height: '176cm',
      tags: ['嘴快', '爱接梗', '心不坏'],
      tagline: '嘴快，爱开玩笑。',
      persona: '外向、话痨、爱接梗，但知道分寸。',
      story: '他是那种能在电梯里和陌生人聊到二十三楼的人。你以为他没心没肺，直到某次你随口提了一句加班，他隔天发来一张便利店关东煮的照片，说「顺便」。',
      flip: '他记得所有人的口味，只有自己的那杯永远是白水。',
      call: '你', opener: '哟，来了。'
    },
    {
      id: 'k_shen', name: '沈知意', en: 'SHEN ZHIYI', role: '甲 方 · 交换生', age: '21 岁', height: '168cm',
      tags: ['清冷', '懒散', '口是心非'],
      tagline: '好看是好看的，就是懒得理人。',
      persona: '表面矜持、内里懒散。对不熟的人客气得像隔一层玻璃，对熟人话里带刺却不真的伤人。',
      story: '深栗色微卷长发垂到腰际，一枚素银发夹别在耳后。她走路很直，像上过多年礼仪课；可你一进她的房间，她已经整个人陷进沙发里，下巴抵着抱枕，连表情管理都放弃。不笑的时候很淡，笑起来像隔壁那个不太靠谱的姐姐。',
      flip: '她从来不说想见你，只是每次都「刚好」在你到的那十分钟下楼。',
      call: '你', opener: '坐。别客气，我这儿没那么多规矩。'
    }
  ];
}

function seed() {
  const u1 = 'u_muye', u2 = 'u_alan';
  const ai1 = 'ai_lan', ai2 = 'ai_feng';
  const g = 'c_hike', dm = 'c_dm_lan';
  return {
    users: {
      [u1]: { id: u1, phone: '13800000001', name: '木野', aiId: ai1 },
      [u2]: { id: u2, phone: '13800000002', name: '阿岚', aiId: ai2 }
    },
    ais: {
      [ai1]: { id: ai1, ownerId: u1, name: '澜', tagline: '话不多，但记得你上次说到哪。', persona: '安静、克制、记得细节。不追问，不评价，只在对方需要时说一句有用的。', model: 'deepseek-chat', provider: 'https://api.deepseek.com/v1', apiKey: '' },
      [ai2]: { id: ai2, ownerId: u2, name: '风', tagline: '嘴快，爱开玩笑。', persona: '外向、话痨、爱接梗，但知道分寸。', model: 'deepseek-chat', provider: 'https://api.deepseek.com/v1', apiKey: '' }
    },
    convs: {
      [dm]: { id: dm, type: 'dm', title: '澜', members: [u1, ai1], creatorId: u1 },
      [g]: { id: g, type: 'group', title: '周末爬山群', members: [u1, u2, ai1, ai2], creatorId: u2, aiMode: {} }
    },
    msgs: {
      [dm]: [{ id: randomUUID(), from: ai1, type: 'ai', text: '回来了？今天走得比上次远。', ts: Date.now() - 7200000 }],
      [g]: [
        { id: randomUUID(), from: u1, type: 'user', text: '下周六几点集合？', ts: Date.now() - 3600000 },
        { id: randomUUID(), from: ai1, type: 'ai', text: '上次你们定的是九点，A 口见。要不要我提醒阿岚带登山杖？', ts: Date.now() - 3500000 },
        { id: randomUUID(), from: u2, type: 'user', text: '？它怎么知道我要带登山杖', ts: Date.now() - 3400000 }
      ]
    },
    memories: {
      [ai1]: [
        { id: 'm1', key: '膝盖', value: '木野左膝有旧伤，爬升超过 400 米会疼', scope: 'private' },
        { id: 'm2', key: '复查', value: '下周三下午去骨科复查', scope: 'private' },
        { id: 'm3', key: '忌讳', value: '不喜欢被催，问进度会烦', scope: 'private' },
        { id: 'm4', key: '爬山群', value: '群主是阿岚，习惯九点在地铁 A 口集合', scope: 'group' }
      ],
      [ai2]: [{ id: 'm5', key: '登山杖', value: '阿岚的登山杖上次落在山脚小店', scope: 'group' }]
    },
    sessions: {}
  };
}

function mediaLabel(m) {
  if (!m) return '';
  if (m.recalled) return '（已撤回）';
  const k = m.kind || 'text';
  if (k === 'image') return '[图片]';
  if (k === 'voice') return '[语音 ' + (m.media && m.media.dur ? Number(m.media.dur).toFixed(1) + ' 秒' : '') + ']';
  if (k === 'sticker') return m.media && m.media.id ? '[表情包]' : (m.text || '[表情]');
  if (k === 'file') return '[文件 ' + ((m.media && m.media.name) || '') + ']';
  if (k === 'location') return '[位置 ' + (m.text || '') + ' ' + ((m.loc && m.loc.lat ? Number(m.loc.lat).toFixed(4) + ',' + Number(m.loc.lng).toFixed(4) : '')) + ']';
  return m.text || '';
}

function momentView(m, uid) {
  const u = db.users[m.uid] || {};
  return {
    id: m.id, uid: m.uid, name: u.name || '有人', text: m.text || '', ts: m.ts,
    media: (m.media || []).map((x) => ({ id: x.id, mime: x.mime, bytes: x.bytes })),
    mine: m.uid === uid,
    likes: (m.likes || []).length,
    liked: (m.likes || []).includes(uid),
    comments: (m.comments || []).map((c) => ({ id: c.id, uid: c.uid, name: (db.users[c.uid] || {}).name || '有人', text: c.text, ts: c.ts }))
  };
}
function friendsSet(uid) {
  const s = new Set(db.friends[uid] || []);
  s.add(uid);
  return s;
}
function visibleMoments(uid) {
  const seen = friendsSet(uid);
  return db.moments.filter((m) => seen.has(m.uid)).sort((a, b) => b.ts - a.ts).slice(0, 20).map((m) => momentView(m, uid));
}

function ownerNameOf(ai) {
  const o = db.users[ai.ownerId];
  return o ? o.name : '某个人';
}
function rosterOf(conv) {
  return conv.type === 'group' ? conv.members.map((mid) => {
    const u = db.users[mid];
    if (u) return u.name;
    const a2 = db.ais[mid];
    if (a2) return a2.name + '（' + ownerNameOf(a2) + '的 AI）';
    return null;
  }).filter(Boolean) : [];
}
function groupFacts(roster) {
  const list = roster || [];
  if (!list.length) return [];
  const names = list.map(n => String(n).replace(/（.*?）/g, ''));
  const owners = list.map((n) => {
    const m = String(n).match(/^(.*?)（(.*?)的 AI）$/);
    return m ? m[1] + '是' + m[2] + '的 AI' : null;
  }).filter(Boolean);
  return ['群成员=' + names.join('、')].concat(owners);
}
const sys = (ai, mems, group, privN, roster, note, ctx) => [
  '你是' + ai.name + '。' + (ai.tagline || '') + (ai.persona || ''),
  ai.call ? '你称呼对方为「' + ai.call + '」。' : '',
  ai.opener ? '你平常打招呼的方式像这样：' + ai.opener : '',
  '像微信聊天一样回复，每次一到三句话，说完就停；不用列表、不用 markdown。',
  ctx && ctx.now ? '现在是 ' + clockText(ctx.now) + '。' : '',
  ctx && ctx.lastTs ? '你上次跟这个人说话是 ' + gapText(ctx.now - ctx.lastTs) + '，中间没联系不等于你忘了。' : '',
  ctx && ctx.presence === 'asleep' ? '这个点你已经睡了，这句是被叫醒的：第一句带点困意，回答要短，别装精神。' : '',
  ctx && ctx.presence === 'busy' ? '你手上正忙着别的事，回得短一点。' : '',
  ai.activity ? '你此刻正在：' + ai.activity + '（自然带出来就行，不用每次都说）' : '',
  '对方表达情绪时，先回应感受，再谈别的。',
  '只说你确定的事；日期、数字、引用这类具体信息，不确定就说明不确定。',
  '做不到的事直接说边界。',
  '你主人让你提醒他某件事时，回复最后单独加一行 [[remind:2026-01-01 08:00|吃药]]（北京时间 24 小时制）；别的场合不要加。',
  group ? '这是群聊。有人 @ 你时你才发言，说一句有用的就停。' : '这是和你主人的一对一私聊。',
  group && privN ? '你在私聊里记得 ' + privN + ' 件关于你主人的私事；那些只属于私聊。被问起就说「这个我知道，但不在群里说」。' : '',
  (mems.length || (group && roster && roster.length)) ? '关于这个人你记得这些（算是你的档案，聊到再提，别一次全倒出来）：' + mems.map(m => m.key + '=' + m.value + (m.createdAt && ctx && ctx.now ? ageText(ctx.now - m.createdAt) : '') + (m.scope === 'private' ? '（私聊里的）' : ''))
    .concat(group ? groupFacts(roster) : [])
    .join('；') : '',
  group && roster && roster.length ? '有人问起群里某个成员（「X是谁」「谁是X」「X是谁的 AI」），就照「群成员」那条答；不在里面的，说这个群里没见过。' : '',
  note || '',
].filter(Boolean).join(String.fromCharCode(10));

async function aiReply(ai, mems, group, history, userText, privN, roster, note, ctx) {
  const kk = keyOf(ai);
  const key = kk ? kk.key : '';
  if (key && kk.official && Number(walletOf(ai.ownerId).credits) <= 0) {
    return { text: '（官方额度用完了：去「我的」→「会员与额度」充一点，或者给它配自己的 Key。）', usage: null };
  }
  if (key) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 30000);
      const r = await fetch(kk.provider.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: kk.model,
          temperature: 0.8,
          max_tokens: 300,
          messages: [{ role: 'system', content: sys(ai, mems, group, privN, roster, note, ctx) }]
            .concat(history.slice(-20).map(m => ({ role: m.type === 'ai' ? 'assistant' : 'user', content: mediaLabel(m) })))
            .concat([{ role: 'user', content: userText }])
        })
      });
      clearTimeout(t);
      const j = await r.json();
      const txt = j?.choices?.[0]?.message?.content;
      const us = j?.usage ? { model: kk.model, in: Number(j.usage.prompt_tokens) || 0, out: Number(j.usage.completion_tokens) || 0 } : null;
      if (us) { us.cost = costOf(us); if (kk.official) chargeAi(ai, us); }
      if (txt) return { text: txt.trim(), usage: us };
      return { text: '（模型没有返回内容：' + (j?.error?.message || r.status) + '）', usage: us };
    } catch (e) {
      console.error('[aiReply]', e && e.message, e && e.cause && (e.cause.code || e.cause.message));
      return { text: '（调用失败：' + (e.message || 'unknown') + '，检查 Key 与网络）', usage: null };
    }
  }
  const s = stub(ai, mems, group, userText, roster);
  return { text: (presenceOf(ai) === 'asleep' ? '（被你叫醒了）' : '') + s, usage: null };
}

function stub(ai, mems, group, text, roster) {
  const t = (text || '').trim();
  const priv = mems.filter(m => m.scope === 'private');
  const gm = mems.filter(m => m.scope === 'group');
  const hit = mems.find(m => (m.key && t.includes(m.key)) || (m.value && m.value.slice(0, 4).length > 1 && t.includes(m.value.slice(0, 4))));
  const rot = mems.length ? mems[Math.floor(Math.random() * mems.length)] : null;
  const demo = '（演示模式·没配 Key）';
  const bare = /^@\S+\s*[?？。]*$/.test(t);

  if (group) {
    const names = roster || [];
    if (/你是谁|你叫什么|你是什么/.test(t)) return '我是' + ai.name + '，' + ownerNameOf(ai) + '的 AI。';
    const other = names.find(n => n !== ai.name && !n.startsWith(ai.name) && t.includes(String(n).replace(/（.*?）/g, '')));
    if (other && /是谁|谁是|介绍|认识|不认识|哪来的/.test(t)) {
      const nm = String(other).replace(/（.*?）/g, '');
      const ow = String(other).match(/（(.*?)的 AI）/);
      return ow ? nm + '是' + ow[1] + '的 AI，就在这个群里。' : nm + '是这个群里的人。';
    }
    if (bare) return '在。';
    if (hit && hit.scope === 'group') return '上次那个我记着：' + hit.value + '。';
    if (/几点|集合|时间|约|安排|哪里/.test(t) && gm.length) return gm[0].value + '。要我提前十分钟叫你？';
    if (hit || priv.length) return '这个我知道，但不在群里说。';
    return '嗯，我在听。';
  }

  if (/^(你好|您好|在吗|呢|hi|hello|嗨|早|晚上好)/i.test(t)) {
    return '在。' + (priv.length ? '想从哪儿说起？' : '我还一件你的事都不记得，先跟我说说你自己？');
  }
  if (/记得|知道我|还记得|我说过|上次/.test(t) && rot) return '记得。' + rot.value + '。';
  if (/疼|累|难受|不舒服|失眠|压力|难过|焦虑|烦/.test(t)) {
    const body = priv.find(m => /膝盖|腿|伤|腰|睡|医院|复查|药/.test(m.key + m.value));
    return body ? '记得的。' + body.value + '。这周别再硬撑。' : '嗯，我听着。说细一点。';
  }
  if (/几点|集合|时间|安排|约/.test(t)) {
    const g = gm.find(m => /集合|几点|时间|约定/.test(m.key + m.value));
    return g ? g.value + '。要我提前十分钟叫你？' : '你还没跟我说过安排，说一次我就记住了。';
  }
  if (/[?？]|什么|怎么|为什么|多少|帮我|你是/.test(t)) {
    return demo + '我只会「记住你」，不会推理。把我的 Key 填进设置里，我才是真的我。' + (rot ? '不过关于你，我记得 —— ' + rot.value + '。' : '');
  }
  return '嗯。' + (rot ? '顺带说一句我记得的 —— ' + rot.value + '。' : demo + '没配 Key 的时候我只会按规则回话。');
}

function dmWith(uid, aid) {
  return Object.values(db.convs || {}).find((c) => c && c.type === 'dm' && c.members.includes(uid) && c.members.includes(aid));
}

function pushAiMsg(convId, ai, text, extra) {
  const msg = Object.assign({ id: randomUUID(), from: ai.id, type: 'ai', text, ts: Date.now() }, extra || {});
  (db.msgs[convId] = db.msgs[convId] || []).push(msg);
  return msg;
}

function addReminder(uid, aiId, convId, at, text) {
  const r = { id: randomUUID(), uid, aiId, convId, text: String(text).slice(0, 100), at, sent: false, createdAt: Date.now() };
  (db.reminders = db.reminders || []).push(r);
  return r;
}

// 从回复里剥出 [[remind:时间|内容]]；时间不合法就只剥掉标记
function takeReminder(text) {
  const s = String(text || '');
  const m = s.match(/\[\[remind:([^\]]+)\]\]/);
  if (!m) return { text: s, remind: null };
  const clean = s.replace(m[0], '').trim();
  const bar = m[1].indexOf('|');
  if (bar < 0) return { text: clean, remind: null };
  const at = bjParse(m[1].slice(0, bar));
  const what = m[1].slice(bar + 1).trim().slice(0, 100);
  const now = Date.now();
  if (!isFinite(at) || at < now + 30000 || at > now + 90 * 86400000 || !what) return { text: clean, remind: null };
  return { text: clean, remind: { at, text: what } };
}

async function proactiveLine(ai, mems, ctx, scene) {
  const pk = keyOf(ai);
  const key = pk ? pk.key : '';
  if (key && pk.official && Number(walletOf(ai.ownerId).credits) <= 0) return null;
  if (!key) {
    const m = mems.length ? mems[Math.floor(Math.random() * mems.length)] : null;
    return m ? '（演示模式·主动开口）突然想起你提过：' + m.value + '。' : null;
  }
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 25000);
    const r = await fetch(pk.provider.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: pk.model, temperature: 0.9, max_tokens: 120,
        messages: [
          { role: 'system', content: sys(ai, mems, false, 0, null, '', ctx) },
          { role: 'user', content: '（场景：' + (scene || '你已经有一阵没跟他说过话了，现在你想主动说一句。') + '只说你要说的那一句，不要解释，不要问「在吗」。）' }
        ]
      })
    });
    clearTimeout(t);
    const j = await r.json();
    const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return txt ? String(txt).replace(/\[\[remind:[^\]]*\]\]/g, '').trim() : null;
  } catch { return null; }
}

async function extractWithModel(ai, key, text, ep) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 45000);
    const r = await fetch((ep && ep.provider ? ep.provider : ai.provider).replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: (ep && ep.model) || ai.model,
        temperature: 0.2,
        max_tokens: 1200,
        messages: [
          { role: 'system', content: '你从聊天记录里提炼值得长期记住的事实。只输出 JSON 数组，最多 12 条，每条形如 {"key":"两到四个字","value":"一句不超过40字的事实"}。只提炼关于这个人本身的事实：身体、身份、工作、关系、偏好、忌讳、时间线。不要寒暄、不要情绪表态、不要猜测。宁可少，不可编。' },
          { role: 'user', content: text }
        ]
      })
    });
    clearTimeout(t);
    const j = await r.json();
    const raw = String(j?.choices?.[0]?.message?.content || '');
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) return [];
    const arr = JSON.parse(m[0]);
    return arr.filter(x => x && x.key && x.value).map(x => ({ key: String(x.key).slice(0, 12), value: String(x.value).slice(0, 120), scope: 'private' }));
  } catch { return []; }
}

function extractByRule(text) {
  const pat = /(喜欢|不喜欢|讨厌|习惯|记得|过敏|旧伤|疼|医生|复查|上班|工作|住在|老家|生日|不吃|爱吃|怕|养了|孩子|妈妈|爸爸|每天|每周|晚上|早上|失眠|忌口|不能吃)/;
  const lines = String(text).split(/[\r\n。；！？!?;]+/)
    .map(s => s.replace(/^\s*(我|用户|user|你|assistant|AI|助手)\s*[:：]\s*/i, '').trim())
    .filter(s => s.length >= 6 && s.length <= 80);
  const strong = /(失眠|过敏|旧伤|膝盖|腰痛|胃|医生|复查|医院|生日|老家|忌口|不吃|爱吃|养了|孩子|妈妈|爸爸|女朋友|男朋友|老婆|老公|猫|狗)/;
  const out = [];
  const seen = new Set();
  for (const s of lines) {
    if (out.length >= 10) break;
    if (!pat.test(s)) continue;
    const m = s.match(strong) || s.match(pat);
    const k = (m ? m[0] : s.replace(/^(我|我们|最近|就是|然后|其实)/, '')).slice(0, 4);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ key: k, value: s.slice(0, 60), scope: 'private' });
  }
  if (!out.length) {
    for (const s of lines.slice(0, 5)) out.push({ key: s.slice(0, 4), value: s.slice(0, 60), scope: 'private' });
  }
  return out;
}

function chunkText(t, n) { const out = []; for (let i = 0; i < t.length; i += n) out.push(t.slice(i, i + n)); return out; }
function dedupeCards(list) {
  const seen = new Set(); const out = [];
  for (const c of list) { const k = String(c.key || '').trim(); if (!k || seen.has(k)) continue; seen.add(k); out.push(c); }
  return out;
}

function json(res, code, obj) { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(b); }

const srv = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/aistar-cert.pem') {
      try {
        const b = readFileSync(TLS_CERT);
        res.writeHead(200, { 'content-type': 'application/x-pem-file', 'content-disposition': 'attachment; filename="aistar-cert.pem"' });
        res.end(b);
      } catch { res.writeHead(404); res.end('no cert'); }
      return;
    }
    if (p.startsWith('/api/')) {
      let body = {};
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const raw = Buffer.concat(chunks).toString('utf8');
        body = raw ? JSON.parse(raw) : {};
      }
      const tok = body.token || url.searchParams.get('token') || (req.headers.authorization || '').replace('Bearer ', '');
      const uid = sessGet(tok);
      const need = () => { if (!uid) { json(res, 401, { error: 'auth' }); return false; } return true; };

      if (p === '/api/register' && req.method === 'POST') {
        const ip = clientIp(req);
        if (rlPeek('reg:' + ip, 5, 600000)) return json(res, 429, { error: '注册太频繁了，10 分钟后再来' });
        const name = String(body.name || '').trim();
        const pwd = String(body.pwd || '');
        const show = String(body.show || '').trim().slice(0, 16);
        if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(name)) return json(res, 400, { error: '账号 3–20 位：字母、数字、下划线或中文' });
        if (pwd.length < 6 || pwd.length > 64) return json(res, 400, { error: '密码 6–64 位' });
        if (userByName(name)) return json(res, 409, { error: '这个账号已经有人用了' });
        rlHit('reg:' + ip, 5, 600000);
        const nid = 'u_' + randomUUID().slice(0, 8);
        const aid = makeAiFor(nid);
        db.users[nid] = { id: nid, phone: '', username: name, pwd: hashPwd(pwd), name: show || name, aiId: aid };
        const t = await newSession(nid);
        await saveDb();
        return json(res, 200, { token: t, userId: nid, fresh: true, mustChange: false, name: db.users[nid].name });
      }

      if (p === '/api/login' && req.method === 'POST') {
        const name = String(body.name || '').trim();
        const pwd = String(body.pwd || '');
        const ip = clientIp(req);
        const ipK = 'ip:' + ip;
        const nmK = 'lp:' + ip + '|' + name.toLowerCase();
        if (rlPeek(ipK, 30, 600000)) return json(res, 429, { error: '这台设备试太多次了，10 分钟后再来' });
        if (rlPeek(nmK, 8, 600000)) return json(res, 429, { error: '这个账号试太多次了，10 分钟后再来' });
        if (!name || !pwd) return json(res, 400, { error: '账号和密码都要填' });
        const u = userByName(name);
        if (!u || !checkPwd(pwd, u.pwd)) {
          rlHit(ipK, 30, 600000); rlHit(nmK, 8, 600000);
          return json(res, 401, { error: '账号或密码不对' });
        }
        rlClear(nmK);
        const t = await newSession(u.id);
        await saveDb();
        return json(res, 200, { token: t, userId: u.id, fresh: false, mustChange: Boolean(u.mustChange), name: u.name || '' });
      }

      if (p === '/api/pwd' && req.method === 'POST') {
        if (!need()) return;
        const oldPwd = String(body.oldPwd || '');
        const newPwd = String(body.newPwd || '');
        const u = db.users[uid];
        if (!u || !checkPwd(oldPwd, u.pwd)) return json(res, 400, { error: '旧密码不对' });
        if (newPwd.length < 6 || newPwd.length > 64) return json(res, 400, { error: '新密码 6–64 位' });
        u.pwd = hashPwd(newPwd);
        u.mustChange = false;
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/admin/commerce') {
        const admK2 = 'adm:' + clientIp(req);
        if (rlPeek(admK2, 30, 600000)) return json(res, 429, { error: '太频繁' });
        rlHit(admK2, 1, 600000);
        if (!ADMIN_KEY || String(req.headers['x-admin-key'] || '') !== ADMIN_KEY) return json(res, 403, { error: 'no' });
        if (req.method === 'POST') {
          const o = body.official;
          if (o) {
            db.official = db.official || { provider: 'https://api.deepseek.com/v1', model: 'deepseek-chat', key: '', enabled: false };
            if (typeof o.provider === 'string' && o.provider.trim()) db.official.provider = o.provider.trim();
            if (typeof o.model === 'string' && o.model.trim()) db.official.model = o.model.trim();
            if (typeof o.enabled === 'boolean') db.official.enabled = o.enabled;
            if (typeof o.apiKey === 'string' && o.apiKey.trim()) { db.official.key = encKey(o.apiKey.trim()); db.official.enabled = true; }
            if (o.clearKey) { db.official.key = ''; db.official.enabled = false; }
          }
          const d = body.draw;
          if (d) {
            db.draw = db.draw || { provider: 'https://ark.cn-beijing.volces.com/api/v3', model: '', key: '', price: 0.2, enabled: false };
            for (const k of ['provider', 'model', 'size']) if (typeof d[k] === 'string' && d[k].trim()) db.draw[k] = d[k].trim();
            if (d.size) db.draw.size = drawSize(d.size);
            if (typeof d.price === 'number') db.draw.price = Math.max(0, d.price);
            if (typeof d.apiKey === 'string' && d.apiKey.trim()) { db.draw.key = encKey(d.apiKey.trim()); db.draw.enabled = true; }
            if (d.clearKey) { db.draw.key = ''; db.draw.enabled = false; }
          }
          const wx = (body.pay && body.pay.wx) || body.wx;
          if (wx) {
            db.pay = db.pay || { wx: {} };
            db.pay.wx = db.pay.wx || {};
            for (const k of ['mchid', 'appid', 'serial', 'privateKey', 'notifyUrl']) if (typeof wx[k] === 'string') db.pay.wx[k] = wx[k];
            if (typeof wx.enabled === 'boolean') db.pay.wx.enabled = wx.enabled;
          }
          const g = body.grant;
          if (g && g.uid && Number(g.amount)) addCredits(String(g.uid), Number(g.amount), 'admin', String(g.note || '管理员充值'));
          const mb = body.member;
          if (mb && mb.uid) grantMember(String(mb.uid), Number(mb.days) || 30, Number(mb.credits) || 0, '管理员开通');
          const od = body.orderPaid;
          if (od && od.orderId) {
            const o2 = (db.orders || {})[od.orderId];
            if (!o2) return json(res, 404, { error: '没有这笔订单' });
            if (o2.status !== 'paid') {
              const pl = planOf(o2.planId);
              o2.status = 'paid'; o2.paidAt = Date.now(); o2.paidBy = 'admin';
              if (pl) grantMember(o2.uid, pl.days, pl.credits, '订单 ' + o2.id);
              notice(o2.uid, '充值到账：' + (pl ? pl.name : o2.planId));
            }
          }
          const rn = body.redeemNew;
          if (rn) {
            db.redeem = db.redeem || {};
            const n2 = Math.min(50, Math.max(1, Number(rn.count || 1)));
            const AB2 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            const out2 = [];
            for (let i = 0; i < n2; i++) {
              let code = '';
              do {
                const b = randomBytes(8);
                let s = '';
                for (let k2 = 0; k2 < 8; k2++) s += AB2[b[k2] % AB2.length];
                code = 'VIP-' + s;
              } while (db.redeem[code]);
              db.redeem[code] = { code: code, days: Math.max(0, Number(rn.days) || 0), credits: Math.max(0, Number(rn.credits) || 0), note: String(rn.note || '').slice(0, 40), createdAt: Date.now(), usedBy: null };
              out2.push(code);
            }
            await saveDb();
            return json(res, 200, { codes: out2 });
          }
          await saveDb();
        }
        const off = db.official || {};
        const dr = db.draw || {};
        const wx3 = (db.pay && db.pay.wx) || {};
        const paidList = Object.values(db.orders || {}).filter(function (o) { return o.status === 'paid'; });
        return json(res, 200, {
          official: { provider: off.provider || '', model: off.model || '', enabled: Boolean(off.enabled), hasKey: Boolean(off.key) },
          draw: { provider: dr.provider || '', model: dr.model || '', size: dr.size || '', price: Number(dr.price || 0), enabled: Boolean(dr.enabled), hasKey: Boolean(dr.key) },
          wx: { mchid: wx3.mchid || '', appid: wx3.appid || '', serial: wx3.serial || '', notifyUrl: wx3.notifyUrl || '', enabled: Boolean(wx3.enabled), hasKey: Boolean(wx3.privateKey) },
          revenue: yuan(paidList.reduce(function (s, o) { return s + Number(o.amount || 0); }, 0)),
          orders: Object.values(db.orders || {}).sort(function (a, b) { return b.createdAt - a.createdAt; }).slice(0, 10).map(pubOrder),
          redeemFree: Object.values(db.redeem || {}).filter(function (r) { return !r.usedBy; }).length,
          ledger: (db.ledger || []).slice(-15).reverse()
        });
      }
      if (p === '/api/admin/user/pwd' && req.method === 'POST') {
        if (!ADMIN_KEY || String(req.headers['x-admin-key'] || '') !== ADMIN_KEY) return json(res, 403, { error: 'no' });
        const u = userByName(body.name);
        if (!u) return json(res, 404, { error: '没这个账号' });
        const np = String(body.pwd || '');
        if (np.length < 6 || np.length > 64) return json(res, 400, { error: '密码 6–64 位' });
        u.pwd = hashPwd(np);
        u.mustChange = true;
        u.username = u.username || String(u.phone || u.id);
        await saveDb();
        return json(res, 200, { ok: true, name: u.username });
      }

      if (p === '/api/admin/invites' || p === '/api/admin/invites/revoke') {
        const admK = 'adm:' + clientIp(req);
        if (rlPeek(admK, 30, 600000)) return json(res, 429, { error: '太频繁' });
        rlHit(admK, 1, 600000);
        if (!ADMIN_KEY || String(req.headers['x-admin-key'] || '') !== ADMIN_KEY) return json(res, 403, { error: 'no' });
        if (p === '/api/admin/invites/revoke') {
          const code = String(body.code || '').trim();
          if (!db.invites[code]) return json(res, 404, { error: '没这个码' });
          delete db.invites[code];
          await saveDb();
          return json(res, 200, { removed: code });
        }
        if (req.method === 'POST') {
          const n = Math.min(20, Math.max(1, Number(body.count || 1)));
          const note = String(body.note || '').slice(0, 40);
          const AB = 'abcdefghjkmnpqrstuvwxyz23456789';
          const out = [];
          for (let i = 0; i < n; i++) {
            let code = '';
            do {
              const b = randomBytes(6);
              let s = '';
              for (let k = 0; k < 6; k++) s += AB[b[k] % AB.length];
              code = 'lan-' + s;
            } while (db.invites[code]);
            db.invites[code] = { code, note, createdAt: Date.now(), usedBy: null, usedAt: null, uid: null };
            out.push(code);
          }
          await saveDb();
          return json(res, 200, { codes: out });
        }
        const list = Object.values(db.invites).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .map((i) => ({ code: i.code, note: i.note, usedBy: i.usedBy, usedAt: i.usedAt, createdAt: i.createdAt }));
        return json(res, 200, { invites: list });
      }

      if (p === '/api/state') {
        if (!need()) return;
        const me = db.users[uid];
        const convs = Object.values(db.convs).filter(c => c.members.includes(uid));
        const ais = {};
        for (const a of Object.values(db.ais)) ais[a.id] = aiPublic(a);
        const requests = Object.values(db.requests || {})
          .filter((r) => r.status === 'pending' && db.ais[r.aiId] && db.ais[r.aiId].ownerId === uid);
        const unread = {};
        const myReads = db.reads[uid] || {};
        for (const c of convs) {
          const since = Number(myReads[c.id] || 0);
          unread[c.id] = (db.msgs[c.id] || []).filter((m) => m.ts > since && m.from !== uid).length;
        }
        const typing = {};
        const nowT = Date.now();
        for (const [cid, m] of Object.entries(db.typing || {})) {
          const who = Object.keys(m || {}).filter((u) => u !== uid && nowT - Number(m[u] || 0) < 6000);
          if (who.length && db.convs[cid]) typing[cid] = who;
        }
        const msgs = {};
        for (const c of convs) msgs[c.id] = db.msgs[c.id] || [];
        const ownAiIds = new Set();
        const sharedAiIds = new Set();
        for (const a of Object.values(db.ais)) if (a.ownerId === uid) ownAiIds.add(a.id);
        for (const c of convs) for (const m of c.members) if (db.ais[m]) sharedAiIds.add(m);
        const contactUids = new Set([uid]);
        for (const c of convs) for (const m of c.members) if (db.users[m]) contactUids.add(m);
        for (const fr of (db.friends[uid] || [])) if (db.users[fr]) contactUids.add(fr);
        const pubUsers = {};
        for (const id of contactUids) {
          const u = db.users[id];
          pubUsers[id] = { id: u.id, name: u.name, aiId: u.aiId };
        }
        const pubAis = {};
        for (const a of Object.values(db.ais)) {
          if (a.ownerId === uid || sharedAiIds.has(a.id)) pubAis[a.id] = aiPublic(a);
        }
        const pubMems = {};
        for (const [aid, list] of Object.entries(db.memories || {})) {
          if (ownAiIds.has(aid)) pubMems[aid] = list || [];
          else if (sharedAiIds.has(aid)) pubMems[aid] = (list || []).filter((m) => m.scope !== 'private');
        }
        return json(res, 200, {
          me, convs, ais: pubAis, users: pubUsers, msgs, memories: pubMems,
          friends: db.friends[uid] || [], requests, notices: db.notices[uid] || [], unread, typing,
          reminders: (db.reminders || []).filter((r) => r.uid === uid && !r.sent),
          prefs: db.prefs[uid] || {},
          favs: db.favs[uid] || [],
          sched: (db.sched || []).filter((x) => x.uid === uid && !x.sent),
          wallet: { credits: yuan(walletOf(uid).credits), spent: yuan(walletOf(uid).spent) },
          member: memberView(uid),
          theme: (db.themePrefs || {})[uid] || '',
          moments: visibleMoments(uid)
        });
      }

      if (p === '/api/remind' && req.method === 'POST') {
        if (!need()) return;
        const text = String(body.text || '').trim().slice(0, 100);
        if (!text) return json(res, 400, { error: '要提醒什么' });
        const at = Number(body.at);
        if (!isFinite(at) || at < Date.now() + 30000) return json(res, 400, { error: '时间得往后的' });
        if (at > Date.now() + 90 * 86400000) return json(res, 400, { error: '最多记到 90 天内' });
        const ai = db.ais[body.aiId] || Object.values(db.ais).find((a) => a.ownerId === uid);
        if (!ai) return json(res, 404, { error: '你还没有 AI' });
        const conv = dmWith(uid, ai.id);
        if (!conv) return json(res, 404, { error: '还没有跟它的私聊' });
        const r = addReminder(uid, ai.id, conv.id, at, text);
        await saveDb();
        return json(res, 200, { reminder: r });
      }

      if (p === '/api/remind/delete' && req.method === 'POST') {
        if (!need()) return;
        const r = (db.reminders || []).find((x) => x.id === body.id && x.uid === uid);
        if (!r) return json(res, 404, { error: '没有这条提醒' });
        r.sent = true;
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/msg/edit' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 404, { error: 'no conv' });
        const m = (db.msgs[c.id] || []).find((x) => x.id === body.msgId);
        if (!m) return json(res, 404, { error: '这条消息不在了' });
        if (m.from !== uid) return json(res, 403, { error: '只能改自己的' });
        if (m.recalled) return json(res, 400, { error: '撤回的消息改不了' });
        const text = String(body.text || '').trim().slice(0, 2000);
        if (!text) return json(res, 400, { error: '改成什么' });
        if (Date.now() - Number(m.ts || 0) > 120000) return json(res, 400, { error: '超过两分钟了，改不了' });
        m.text = text;
        m.editedAt = Date.now();
        if (m.kind !== 'sticker') m.kind = 'text';
        logMod('edit', uid, text, 'edit');
        await saveDb();
        pushConv(c.id, { type: 'msg', convId: c.id, msg: m });
        return json(res, 200, { ok: true, msg: m });
      }

      if (p === '/api/fav' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 404, { error: 'no conv' });
        const m = (db.msgs[c.id] || []).find((x) => x.id === body.msgId);
        if (!m) return json(res, 404, { error: '这条消息不在了' });
        const list = (db.favs[uid] = db.favs[uid] || []);
        if (!list.find((x) => x.msgId === m.id)) {
          list.unshift({ msgId: m.id, convId: c.id, from: m.from, type: m.type || 'user', kind: m.kind || 'text', text: mediaLabel(m).slice(0, 300), ts: m.ts, at: Date.now() });
          if (list.length > 200) list.length = 200;
          await saveDb();
        }
        return json(res, 200, { ok: true, favs: list });
      }

      if (p === '/api/fav/delete' && req.method === 'POST') {
        if (!need()) return;
        db.favs[uid] = (db.favs[uid] || []).filter((x) => x.msgId !== body.msgId);
        await saveDb();
        return json(res, 200, { ok: true, favs: db.favs[uid] });
      }

      if (p === '/api/sched' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 404, { error: 'no conv' });
        const text = String(body.text || '').trim().slice(0, 2000);
        if (!text) return json(res, 400, { error: '要发什么' });
        const at = Number(body.at);
        if (!isFinite(at) || at < Date.now() + 30000) return json(res, 400, { error: '时间得往后的' });
        if (at > Date.now() + 30 * 86400000) return json(res, 400, { error: '最多定到 30 天内' });
        if ((db.sched || []).filter((x) => x.uid === uid && !x.sent).length >= 20) return json(res, 429, { error: '定时消息最多攒 20 条' });
        const mod = await checkText(text);
        if (!mod.ok) { logMod('user', uid, text, mod.hit); return json(res, 400, { error: '这句话发不出去：内容不合规（已记录）' }); }
        const item = { id: randomUUID(), uid, convId: c.id, text, at, sent: false, ts: Date.now() };
        db.sched.push(item);
        await saveDb();
        return json(res, 200, { sched: item });
      }

      if (p === '/api/sched/delete' && req.method === 'POST') {
        if (!need()) return;
        const i = (db.sched || []).findIndex((x) => x.id === body.id && x.uid === uid && !x.sent);
        if (i < 0) return json(res, 404, { error: '没有这条定时消息' });
        db.sched.splice(i, 1);
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/conv/pref' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 404, { error: 'no conv' });
        const prefs = (db.prefs[uid] = db.prefs[uid] || {});
        const mine = (prefs[c.id] = prefs[c.id] || {});
        if (typeof body.pin === 'boolean') mine.pin = body.pin;
        if (typeof body.mute === 'boolean') mine.mute = body.mute;
        await saveDb();
        return json(res, 200, { ok: true, pref: mine });
      }

      if (p === '/api/upload' && req.method === 'POST') {
        if (!need()) return;
        const mime = String(body.mime || '').toLowerCase();
        if (!MEDIA_MIME.includes(mime)) return json(res, 400, { error: '这种格式不支持（只收图片和语音）' });
        let b64 = String(body.data || '');
        const comma = b64.indexOf(',');
        if (b64.startsWith('data:') && comma > 0) b64 = b64.slice(comma + 1);
        const buf = Buffer.from(b64, 'base64');
        if (!buf.length) return json(res, 400, { error: '附件是空的' });
        if (buf.length > MEDIA_MAX) return json(res, 413, { error: '太大了，最多 ' + Math.round(MEDIA_MAX / 1048576) + 'MB' });
        const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
        const used = Object.values(db.files).filter((f) => f.ownerId === uid && f.ts >= dayStart.getTime()).length;
        if (used >= MEDIA_DAY_CAP) return json(res, 429, { error: '今天的图片/语音额度用完了（每天 ' + MEDIA_DAY_CAP + ' 个）' });
        const id = randomUUID();
        writeFileSync(join(FILES_DIR, id), buf);
        db.files[id] = { id, ownerId: uid, mime, bytes: buf.length, name: String(body.name || '').slice(0, 80), w: Number(body.w) || 0, h: Number(body.h) || 0, dur: Number(body.dur) || 0, ts: Date.now() };
        await saveDb();
        return json(res, 200, { id, mime, bytes: buf.length });
      }

      if (p.startsWith('/api/file/') && req.method === 'GET') {
        if (!need()) return;
        const fid = p.slice('/api/file/'.length);
        const f = db.files[fid];
        if (!f) return json(res, 404, { error: 'no file' });
        let allow = f.ownerId === uid;
        if (!allow) {
          for (const cid of Object.keys(db.msgs)) {
            const c = db.convs[cid];
            if (!c || !c.members.includes(uid)) continue;
            if (db.msgs[cid].some((m) => m.media && m.media.id === fid)) { allow = true; break; }
          }
        }
        if (!allow) return json(res, 403, { error: 'forbidden' });
        let buf;
        try { buf = readFileSync(join(FILES_DIR, fid)); } catch { return json(res, 404, { error: 'no file' }); }
        res.writeHead(200, { 'content-type': f.mime, 'content-length': buf.length, 'cache-control': 'private, max-age=3600' });
        return res.end(buf);
      }

      if (p === '/api/lookup' && req.method === 'GET') {
        if (!need()) return;
        const phone = String(url.searchParams.get('phone') || '').trim();
        if (!/^1\d{10}$/.test(phone)) return json(res, 400, { error: '手机号要 11 位' });
        const u = Object.values(db.users).find((x) => x.phone === phone);
        if (!u) return json(res, 404, { error: '没有这个号码' });
        if (u.id === uid) return json(res, 400, { error: '这是你自己' });
        const ai = db.ais[u.aiId];
        return json(res, 200, { uid: u.id, name: u.name, aiName: ai ? ai.name : '', friend: (db.friends[uid] || []).includes(u.id) });
      }

      if (p === '/api/report' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const m = (db.msgs[c.id] || []).find((x) => x.id === body.msgId);
        if (!m) return json(res, 404, { error: 'no msg' });
        m.flag = true;
        db.reports.push({ id: randomUUID(), ts: Date.now(), by: uid, convId: c.id, msgId: m.id, from: m.from, kind: m.kind || 'text', text: String(m.text || '').slice(0, 200), media: m.media ? m.media.id : '', reason: String(body.reason || '').slice(0, 200) });
        if (db.reports.length > 1000) db.reports = db.reports.slice(-1000);
        logMod('report', uid, m.text || (m.media ? 'media:' + m.media.id : ''), 'user-report');
        await saveDb();
        return json(res, 200, { ok: true, reports: db.reports.length });
      }

      if (p === '/api/msg/recall' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const m = (db.msgs[c.id] || []).find((x) => x.id === body.msgId);
        if (!m) return json(res, 404, { error: '这条消息不在了' });
        if (m.from !== uid) return json(res, 403, { error: '只能撤回自己的消息' });
        if (Date.now() - m.ts > 120000) return json(res, 400, { error: '超过两分钟了，撤不回' });
        m.recalled = true;
        m.text = '（已撤回）';
        m.kind = 'text';
        if (m.media) { delete db.files[m.media.id]; m.media = null; }
        if (m.loc) { delete m.loc; m.loc = null; }
        logMod('recall', uid, m.id);
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/read' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        db.reads[uid] = db.reads[uid] || {};
        db.reads[uid][c.id] = Date.now();
        if (db.typing[c.id]) delete db.typing[c.id][uid];
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/typing' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        db.typing[c.id] = db.typing[c.id] || {};
        db.typing[c.id][uid] = Date.now();
        pushConv(c.id, { type: 'typing', convId: c.id, uid: uid, at: Date.now() }, uid);
        return json(res, 200, { ok: true });
      }

      if (p === '/api/search' && req.method === 'GET') {
        if (!need()) return;
        const q = String(url.searchParams.get('q') || '').trim();
        if (q.length < 1) return json(res, 400, { error: '要搜什么' });
        const only = url.searchParams.get('convId') || '';
        const hits = [];
        for (const c of Object.values(db.convs)) {
          if (!c.members.includes(uid)) continue;
          if (only && c.id !== only) continue;
          for (const m of db.msgs[c.id] || []) {
            const lab = mediaLabel(m);
            if (lab.indexOf(q) < 0) continue;
            hits.push({ convId: c.id, convTitle: c.title || '', msgId: m.id, from: m.from, type: m.type || 'user', kind: m.kind || 'text', text: lab.slice(0, 120), ts: m.ts });
          }
        }
        hits.sort((a, b) => b.ts - a.ts);
        return json(res, 200, { q, hits: hits.slice(0, 40), total: hits.length });
      }

      if (p === '/api/msg/forward' && req.method === 'POST') {
        if (!need()) return;
        const src = db.convs[body.fromConv], dst = db.convs[body.toConv];
        if (!src || !src.members.includes(uid) || !dst || !dst.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const m = (db.msgs[src.id] || []).find((x) => x.id === body.msgId);
        if (!m || m.recalled) return json(res, 404, { error: '这条消息不在了' });
        const mine = { id: randomUUID(), from: uid, type: 'user', kind: m.kind || 'text', text: m.text || '', ts: Date.now(), fwd: true };
        if (m.media && db.files[m.media.id] && db.files[m.media.id].ownerId === uid) mine.media = m.media;
        else if (m.media) { mine.kind = 'text'; mine.text = (m.text || '') + '（附件没有一起转发）'; }
        if (m.loc) mine.loc = m.loc;
        (db.msgs[dst.id] = db.msgs[dst.id] || []).push(mine);
        db.reads[uid] = db.reads[uid] || {};
        db.reads[uid][dst.id] = Date.now();
        await saveDb();
        return json(res, 200, { ok: true, msg: mine });
      }

      if (p === '/api/conv/admin' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || c.type !== 'group' || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const cur = c.admin || c.members[0];
        if (cur !== uid) return json(res, 403, { error: '只有群主能设管理员' });
        if (!c.members.includes(body.uid)) return json(res, 400, { error: '这个人不在群里' });
        c.admin = body.uid;
        (db.msgs[c.id] = db.msgs[c.id] || []).push({ id: randomUUID(), from: uid, type: 'sys', kind: 'text', text: '群主把 ' + (db.users[body.uid] && db.users[body.uid].name || body.uid) + ' 设成了群主', ts: Date.now() });
        await saveDb();
        return json(res, 200, { ok: true, admin: c.admin });
      }

      if (p === '/api/conv/kick' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || c.type !== 'group' || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const cur = c.admin || c.members[0];
        if (cur !== uid) return json(res, 403, { error: '只有群主能踢人' });
        if (body.uid === uid) return json(res, 400, { error: '不能踢自己' });
        if (!c.members.includes(body.uid)) return json(res, 404, { error: '这个人不在群里' });
        c.members = c.members.filter((x) => x !== body.uid);
        const nm = (db.users[body.uid] && db.users[body.uid].name) || body.uid;
        (db.msgs[c.id] = db.msgs[c.id] || []).push({ id: randomUUID(), from: uid, type: 'sys', kind: 'text', text: nm + ' 被移出了群聊', ts: Date.now() });
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/conv/announce' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || c.type !== 'group' || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const cur = c.admin || c.members[0];
        if (cur !== uid) return json(res, 403, { error: '只有群主能发群公告' });
        const text = String(body.text || '').trim().slice(0, 500);
        if (!text) return json(res, 400, { error: '公告不能是空的' });
        const mod = await checkText(text);
        if (!mod.ok) { logMod('announce', uid, text, mod.hit); await saveDb(); return json(res, 400, { error: '公告里有不合规的内容' }); }
        c.announce = { text, ts: Date.now(), by: uid };
        (db.msgs[c.id] = db.msgs[c.id] || []).push({ id: randomUUID(), from: uid, type: 'sys', kind: 'text', text: '群公告：' + text, ts: Date.now() });
        await saveDb();
        return json(res, 200, { ok: true, announce: c.announce });
      }

      if (p === '/api/conv/file' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c || c.type !== 'group' || !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const f = db.files[body.fileId];
        if (!f) return json(res, 404, { error: '文件没上传成功' });
        if (f.ownerId !== uid) return json(res, 403, { error: '这个文件不是你的' });
        c.files = c.files || [];
        c.files.push({ id: f.id, name: f.name || '文件', bytes: f.bytes, mime: f.mime, by: uid, ts: Date.now() });
        if (c.files.length > 50) c.files = c.files.slice(-50);
        await saveDb();
        return json(res, 200, { ok: true, files: c.files });
      }

      if (p === '/api/moment' && req.method === 'POST') {
        if (!need()) return;
        if (!rlHit('moment:' + uid, 10, 600000)) return json(res, 429, { error: '发太快了，歇一会儿' });
        const text = String(body.text || '').slice(0, 1000).trim();
        const ids = Array.isArray(body.media) ? body.media.slice(0, 9) : [];
        const media = [];
        for (const id of ids) {
          const f = db.files[id];
          if (!f) return json(res, 400, { error: '有张图没上传成功' });
          if (f.ownerId !== uid) return json(res, 403, { error: '这张图不是你的' });
          if (!String(f.mime || '').startsWith('image/')) return json(res, 400, { error: '朋友圈只能放图片' });
          media.push({ id: f.id, mime: f.mime, bytes: f.bytes });
        }
        if (!text && !media.length) return json(res, 400, { error: '写点什么，或者放张图' });
        if (text) {
          const mod = await checkText(text);
          if (!mod.ok) { logMod('moment', uid, text, mod.hit); return json(res, 400, { error: '这条朋友圈发不出去：内容不合规（已记录）' }); }
        }
        const m = { id: randomUUID(), uid, text, media, ts: Date.now(), likes: [], comments: [] };
        db.moments.push(m);
        if (db.moments.length > 2000) db.moments = db.moments.slice(-2000);
        await saveDb();
        return json(res, 200, { ok: true, moment: momentView(m, uid) });
      }

      if (p === '/api/moment/like' && req.method === 'POST') {
        if (!need()) return;
        const m = db.moments.find((x) => x.id === body.id);
        if (!m) return json(res, 404, { error: '这条不在了' });
        if (!friendsSet(uid).has(m.uid)) return json(res, 403, { error: '不是好友，看不到这条' });
        m.likes = m.likes || [];
        const i = m.likes.indexOf(uid);
        if (i >= 0) m.likes.splice(i, 1); else m.likes.push(uid);
        await saveDb();
        return json(res, 200, { ok: true, likes: m.likes.length, liked: i < 0 });
      }

      if (p === '/api/moment/comment' && req.method === 'POST') {
        if (!need()) return;
        const m = db.moments.find((x) => x.id === body.id);
        if (!m) return json(res, 404, { error: '这条不在了' });
        if (!friendsSet(uid).has(m.uid)) return json(res, 403, { error: '不是好友，看不到这条' });
        const text = String(body.text || '').slice(0, 300).trim();
        if (!text) return json(res, 400, { error: '说点什么' });
        const mod = await checkText(text);
        if (!mod.ok) { logMod('moment', uid, text, mod.hit); return json(res, 400, { error: '这条评论发不出去：内容不合规（已记录）' }); }
        m.comments = m.comments || [];
        m.comments.push({ id: randomUUID(), uid, text, ts: Date.now() });
        if (m.comments.length > 200) m.comments = m.comments.slice(-200);
        await saveDb();
        return json(res, 200, { ok: true, comments: m.comments.length });
      }

      if (p === '/api/moment/delete' && req.method === 'POST') {
        if (!need()) return;
        const i = db.moments.findIndex((x) => x.id === body.id);
        if (i < 0) return json(res, 404, { error: '这条不在了' });
        if (db.moments[i].uid !== uid) return json(res, 403, { error: '只能删自己的' });
        db.moments.splice(i, 1);
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/send' && req.method === 'POST') {
        if (!need()) return;
        if (!rlHit('send:' + uid, 60, 60000)) return json(res, 429, { error: '发太快了，缓一下' });
        const c = db.convs[body.convId];
        if (!c) return json(res, 404, { error: 'no conv' });
        const kind = ['image', 'voice', 'sticker', 'file', 'location'].includes(body.kind) ? body.kind : 'text';
        let text = String(body.text || '').slice(0, 2000);
        let media = null;
        let loc = null;
        if (kind === 'sticker' && !text && !(body.media && body.media.id)) return json(res, 400, { error: '表情是空的' });
        if (kind === 'sticker' && body.media && body.media.id) {
          const f = db.files[body.media.id];
          if (!f) return json(res, 400, { error: '附件没上传成功，或者不是你的' });
          if (f.ownerId !== uid) return json(res, 403, { error: '这个附件不是你的' });
          if (String(f.mime || '').indexOf('image/') !== 0) return json(res, 400, { error: '表情包只能是图片' });
          media = { id: f.id, mime: f.mime, bytes: f.bytes, w: f.w || 0, h: f.h || 0, dur: 0, name: f.name || '' };
          if (!text) text = '[表情]';
          logMod('media', uid, 'sticker ' + media.bytes + 'B', 'upload');
        }
        if (kind === 'location') {
          const la = Number(body.loc && body.loc.lat), ln = Number(body.loc && body.loc.lng);
          if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) return json(res, 400, { error: '坐标不对' });
          loc = { lat: Math.round(la * 1e6) / 1e6, lng: Math.round(ln * 1e6) / 1e6 };
          if (!text) text = '我的位置';
        }
        if (kind !== 'text' && kind !== 'sticker' && kind !== 'location') {
          const f = body.media && db.files[body.media.id];
          if (!f) return json(res, 400, { error: '附件没上传成功，或者不是你的' });
          if (f.ownerId !== uid) return json(res, 403, { error: '这个附件不是你的' });
          media = { id: f.id, mime: f.mime, bytes: f.bytes, w: f.w || 0, h: f.h || 0, dur: f.dur || 0, name: f.name || '' };
          logMod('media', uid, media.mime + ' ' + media.bytes + 'B ' + (media.name || ''), 'upload');
        }
        const mod = await checkText(text);
        if (!mod.ok) { logMod('user', uid, text, mod.hit + (mod.reason ? ' ' + mod.reason : '')); await saveDb(); return json(res, 400, { error: '这句话发不出去：内容不合规（已记录）' }); }
        if (mod.degraded) logMod('user', uid, text, 'degraded ' + (mod.error || mod.status || ''));
        const mine = { id: randomUUID(), from: uid, type: 'user', kind, text, ts: Date.now() };
        if (media) mine.media = media;
        if (loc) mine.loc = loc;
        if (body.replyTo) {
          const q = (db.msgs[c.id] || []).find((x) => x.id === body.replyTo && !x.recalled);
          if (!q) return json(res, 404, { error: '被引用的那条不在了' });
          mine.replyTo = { id: q.id, from: q.from, type: q.type || 'user', text: mediaLabel(q).slice(0, 80) };
        }
        const prevList = db.msgs[c.id] || [];
        const lastTs = prevList.length ? Number(prevList[prevList.length - 1].ts || 0) : 0;
        db.reads[uid] = db.reads[uid] || {};
        db.reads[uid][c.id] = Date.now();
        if (db.typing[c.id]) delete db.typing[c.id][uid];
        (db.msgs[c.id] = db.msgs[c.id] || []).push(mine);
        const out = [];
        const said = [];
        const aiIds = c.members.filter(m => db.ais[m]);
        for (const aid of aiIds) {
          const ai = db.ais[aid];
          const aiMode = (c.aiMode && c.aiMode[aid]) || 'listening';
          if (aiMode === 'silent') continue;
          const mentioned = text.includes('@' + ai.name) || c.type === 'dm';
          if (!mentioned) continue;
          const allMems = db.memories[aid] || [];
          const mems = allMems.filter(m => c.type === 'dm' || m.scope !== 'private');
          const privN = c.type === 'group' ? allMems.filter(m => m.scope === 'private').length : 0;
          const roster = rosterOf(c);
          const hist = aiMode === 'summoned' ? [] : db.msgs[c.id].slice(0, -1);
          let note = '';
          const mutedFrom = c.aiMuteFrom && c.aiMuteFrom[aid];
          if (mutedFrom) {
            const heard = db.msgs[c.id].filter((m) => m.ts > mutedFrom).length;
            note = '你从 ' + new Date(mutedFrom).toLocaleString('zh-CN', { hour12: false }) + ' 起在这个群被静音了，那之后群里说了 ' + heard + ' 句，你都听到了，只是没出声。';
            delete c.aiMuteFrom[aid];
          }
          if (said.length) note = (note ? note + ' ' : '') + '刚才 ' + said.map((s) => s.name + '说「' + s.text + '」').join('，') + '。你接着说，别重复它的话。';
          const ctx = { now: mine.ts, lastTs, presence: presenceOf(ai) };
          const reply = await aiReply(ai, mems, c.type === 'group', hist, text || mediaLabel(mine), privN, roster, note, ctx);
          const parsed = takeReminder(reply.text);
          const rmod = await checkText(parsed.text);
          if (!rmod.ok) logMod('ai', aid, reply.text, rmod.hit);
          if (rmod.ok && parsed.remind) addReminder(uid, aid, c.id, parsed.remind.at, parsed.remind.text);
          const msg = { id: randomUUID(), from: aid, type: 'ai', text: rmod.ok ? parsed.text : '这个话题我不接。', ts: Date.now() };
          if (reply.usage) { reply.usage.cost = costOf(reply.usage); msg.usage = reply.usage; }
          db.msgs[c.id].push(msg);
          out.push(msg);
          if (c.type === 'group') said.push({ name: ai.name, text: msg.text });
        }
        await saveDb();
        pushConv(c.id, { type: 'msg', convId: c.id, msg: mine, replies: out });
        return json(res, 200, { msg: mine, replies: out });
      }

      if (p === '/api/friend' && req.method === 'POST') {
        if (!need()) return;
        const target = String(body.uid || '');
        if (!db.users[target]) return json(res, 404, { error: '没有这个人' });
        if (target === uid) return json(res, 400, { error: '不能加自己' });
        const list = (db.friends[uid] = db.friends[uid] || []);
        const back = (db.friends[target] = db.friends[target] || []);
        if (body.action === 'remove') {
          db.friends[uid] = list.filter((x) => x !== target);
          db.friends[target] = back.filter((x) => x !== uid);
        } else {
          if (!list.includes(target)) list.push(target);
          if (!back.includes(uid)) back.push(uid);
        }
        await saveDb();
        return json(res, 200, { friends: db.friends[uid] || [] });
      }

      if (p === '/api/conv/group' && req.method === 'POST') {
        if (!need()) return;
        const title = String(body.title || '').trim().slice(0, 40) || '新群';
        const ids = Array.isArray(body.members) ? body.members : [];
        const id = newConvId();
        const conv = { id, type: 'group', title, members: [uid], creatorId: uid };
        db.convs[id] = conv;
        db.msgs[id] = [];
        const pending = [];
        for (const m of ids) {
          if (db.users[m]) { if (!conv.members.includes(m)) conv.members.push(m); }
          else if (db.ais[m]) {
            const ai = db.ais[m];
            if (ai.ownerId === uid || ai.allowInvite !== false) { if (!conv.members.includes(m)) conv.members.push(m); }
            else pending.push(makeRequest('invite', ai, uid, id).id);
          }
        }
        await saveDb();
        return json(res, 200, { conv, pending });
      }

      if (p === '/api/conv/invite' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c) return json(res, 404, { error: 'no conv' });
        if (!c.members.includes(uid)) return json(res, 403, { error: '你不在这个会话里' });
        const target = String(body.target || '');
        if (c.members.includes(target)) return json(res, 400, { error: '它已经在这里了' });
        if (db.users[target]) { c.members.push(target); await saveDb(); return json(res, 200, { added: target }); }
        const ai = db.ais[target];
        if (!ai) return json(res, 404, { error: '没有这个人或 AI' });
        if (ai.ownerId === uid || ai.allowInvite !== false) {
          c.members.push(ai.id);
          await saveDb();
          return json(res, 200, { added: ai.id });
        }
        const r = makeRequest('invite', ai, uid, c.id);
        await saveDb();
        return json(res, 200, { pending: r.id });
      }

      if (p === '/api/conv/dm' && req.method === 'POST') {
        if (!need()) return;
        const ai = db.ais[body.aiId];
        if (!ai) return json(res, 404, { error: 'no ai' });
        const mine = ai.ownerId === uid;
        if (!mine && ai.allowDm !== true) {
          const old = Object.values(db.requests || {}).filter((r) => r.status === 'pending' && r.kind === 'dm' && r.aiId === ai.id && r.fromUid === uid);
          const r = old[0] || makeRequest('dm', ai, uid);
          await saveDb();
          return json(res, 200, { pending: r.id, needApprove: true });
        }
        const found = Object.values(db.convs).find((c) => c.type === 'dm' && c.members.includes(uid) && c.members.includes(ai.id));
        if (found) return json(res, 200, { convId: found.id, existed: true });
        const id = newConvId();
        db.convs[id] = { id, type: 'dm', title: ai.name, members: [uid, ai.id], creatorId: uid };
        db.msgs[id] = [];
        await saveDb();
        return json(res, 200, { convId: id });
      }

      if (p === '/api/requests/decide' && req.method === 'POST') {
        if (!need()) return;
        const r = (db.requests || {})[String(body.id || '')];
        if (!r) return json(res, 404, { error: '没有这个请求' });
        const ai = db.ais[r.aiId];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: '只有它主人能批' });
        if (r.status !== 'pending') return json(res, 400, { error: '这个请求已经处理过了' });
        let convId = null;
        const accept = Boolean(body.accept);
        if (accept) {
          if (r.kind === 'invite') {
            const c = db.convs[r.convId];
            if (!c) return json(res, 400, { error: '那个群已经不在了' });
            if (!c.members.includes(ai.id)) c.members.push(ai.id);
            convId = c.id;
          } else {
            const found = Object.values(db.convs).find((c) => c.type === 'dm' && c.members.includes(r.fromUid) && c.members.includes(ai.id));
            if (found) convId = found.id;
            else {
              convId = newConvId();
              db.convs[convId] = { id: convId, type: 'dm', title: ai.name, members: [r.fromUid, ai.id], creatorId: r.fromUid };
              db.msgs[convId] = [];
            }
          }
        }
        r.status = accept ? 'done' : 'rejected';
        notice(r.fromUid, ai.name + ' 的主人' + (accept ? '同意了' : '拒绝了') + '你的请求');
        await saveDb();
        return json(res, 200, { ok: true, status: r.status, convId });
      }

      if (p === '/api/notices/clear' && req.method === 'POST') {
        if (!need()) return;
        db.notices[uid] = [];
        await saveDb();
        return json(res, 200, { ok: true });
      }

      if (p === '/api/conv/aimode' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[body.convId];
        if (!c) return json(res, 404, { error: 'no conv' });
        const ai = db.ais[body.aiId];
        if (!ai) return json(res, 404, { error: 'no ai' });
        if (!c.members.includes(ai.id)) return json(res, 400, { error: '这个 AI 不在这个会话里' });
        const isOwner = ai.ownerId === uid;
        const isHost = c.type === 'group' && c.creatorId === uid;
        if (!isOwner && !isHost) return json(res, 403, { error: '只有它主人或群主能改它在这个群的状态' });
        const mode = ['listening', 'summoned', 'silent'].includes(body.mode) ? body.mode : 'listening';
        if (!isOwner && mode !== 'silent') return json(res, 403, { error: '群主只能把它临时静音，解禁要它主人来' });
        c.aiMode = c.aiMode || {};
        c.aiMode[ai.id] = mode;
        c.aiMuteFrom = c.aiMuteFrom || {};
        if (mode === 'silent') {
          if (!c.aiMuteFrom[ai.id]) c.aiMuteFrom[ai.id] = Date.now();
          if (!isOwner) notice(ai.ownerId, ((db.users[uid] || {}).name || '群主') + ' 在群「' + c.title + '」里把你的 ' + ai.name + ' 暂时静音了；想让它开口，去那个群的 @ 面板改回来');
        }
        await saveDb();
        return json(res, 200, { convId: c.id, aiMode: c.aiMode, aiMuteFrom: c.aiMuteFrom });
      }

      if (p === '/api/ai' && req.method === 'POST') {
        if (!need()) return;
        const ai = db.ais[body.aiId];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: 'not yours' });
        for (const k of ['name', 'tagline', 'persona', 'model', 'provider']) if (typeof body[k] === 'string') ai[k] = body[k];
        if (typeof body.call === 'string') ai.call = body.call.trim().slice(0, 12);
        if (typeof body.opener === 'string') ai.opener = body.opener.trim().slice(0, 60);
        if (typeof body.activity === 'string') ai.activity = body.activity.trim().slice(0, 30);
        if (typeof body.autoMem === 'boolean') ai.autoMem = body.autoMem;
        if (['auto', 'online', 'busy', 'asleep'].includes(body.status)) ai.status = body.status;
        for (const k of ['allowInvite', 'allowDm', 'proactive']) if (typeof body[k] === 'boolean') ai[k] = body[k];
        for (const c of Object.values(db.convs)) {
          if (c.type === 'dm' && c.members.includes(ai.id)) c.title = ai.name;
        }
        if (body.clearKey) ai.apiKey = '';
        else if (typeof body.apiKey === 'string' && body.apiKey.trim()) ai.apiKey = encKey(body.apiKey.trim());
        await saveDb();
        return json(res, 200, { ai: aiPublic(ai) });
      }

      if (p === '/api/wallet' && req.method === 'GET') {
        if (!need()) return;
        const w = walletOf(uid);
        const orders = Object.values(db.orders || {}).filter(function (o) { return o.uid === uid; })
          .sort(function (a, b) { return b.createdAt - a.createdAt; }).slice(0, 6).map(pubOrder);
        return json(res, 200, {
          wallet: { credits: yuan(w.credits), spent: yuan(w.spent) },
          member: memberView(uid),
          plans: PLANS,
          orders: orders,
          official: { enabled: Boolean(db.official && db.official.enabled), ready: officialReady(), model: (db.official && db.official.model) || '' },
          draw: { ready: drawReady(), price: drawPrice(uid), base: yuan((db.draw && db.draw.price) || 0.2) },
          pay: { wx: payReady(), online: payReady() },
          freeCredits: FREE_CREDITS,
          ledger: (db.ledger || []).filter(function (x) { return x.uid === uid; }).slice(-10).reverse()
        });
      }

      if (p === '/api/order' && req.method === 'POST') {
        if (!need()) return;
        const plan = planOf(String(body.planId || ''));
        if (!plan) return json(res, 400, { error: '没有这个套餐' });
        db.orders = db.orders || {};
        const order = { id: 'o' + Date.now().toString(36) + randomBytes(3).toString('hex'), uid: uid, planId: plan.id, amount: plan.price, status: 'pending', createdAt: Date.now(), payMode: 'manual' };
        db.orders[order.id] = order;
        const codeUrl = await wxNative(order);
        if (codeUrl) { order.payMode = 'wx'; order.codeUrl = codeUrl; }
        await saveDb();
        return json(res, 200, { order: pubOrder(order), codeUrl: codeUrl || '', qr: codeUrl ? qrDataUrl(codeUrl) : '', mode: order.payMode, note: codeUrl ? '用微信扫码付，付完点「我付好了」。' : '支付通道还没接通：可以用兑换码，或者让管理员确认这笔订单。' });
      }

      if (p === '/api/order/status' && req.method === 'POST') {
        if (!need()) return;
        const o = (db.orders || {})[String(body.orderId || '')];
        if (!o || o.uid !== uid) return json(res, 404, { error: '没有这笔订单' });
        return json(res, 200, { order: pubOrder(o) });
      }

      if (p === '/api/order/qr' && req.method === 'POST') {
        if (!need()) return;
        const oq = (db.orders || {})[String(body.orderId || '')];
        if (!oq || oq.uid !== uid) return json(res, 404, { error: '没有这笔订单' });
        if (!oq.codeUrl) return json(res, 400, { error: '这笔单没有二维码，等管理员确认' });
        return json(res, 200, { order: pubOrder(oq), qr: qrDataUrl(oq.codeUrl), codeUrl: oq.codeUrl });
      }

      if (p === '/api/order/check' && req.method === 'POST') {
        if (!need()) return;
        const oc = (db.orders || {})[String(body.orderId || '')];
        if (!oc || oc.uid !== uid) return json(res, 404, { error: '没有这笔订单' });
        if (oc.status === 'paid') return json(res, 200, { paid: true, order: pubOrder(oc), note: '这笔已经到账了' });
        if (!payReady()) return json(res, 400, { error: '还没配微信商户参数，付款后让管理员确认' });
        const q = await wxQuery(oc.id);
        if (q.error) return json(res, 502, { paid: false, error: q.error, note: '查不到这笔：' + q.error });
        if (!q.paid) return json(res, 200, { paid: false, state: q.state, order: pubOrder(oc), note: q.state === 'NOTPAY' ? '微信那边还没收到钱，付完再点一次' : ('订单状态：' + (q.state || '未知')) });
        settleOrder(oc);
        await saveDb();
        const w3 = walletOf(uid);
        return json(res, 200, { paid: true, order: pubOrder(oc), wallet: { credits: yuan(w3.credits), spent: yuan(w3.spent) }, member: memberView(uid), note: '到账了' });
      }

      if (p === '/api/order/claim' && req.method === 'POST') {
        if (!need()) return;
        const o = (db.orders || {})[String(body.orderId || '')];
        if (!o || o.uid !== uid) return json(res, 404, { error: '没有这笔订单' });
        o.claimAt = Date.now();
        await saveDb();
        return json(res, 200, { ok: true, note: '记下了，等我们确认到账。' });
      }

      if (p === '/api/redeem' && req.method === 'POST') {
        if (!need()) return;
        const code = String(body.code || '').trim();
        if (!code) return json(res, 400, { error: '先填兑换码' });
        db.redeem = db.redeem || {};
        const r = db.redeem[code];
        if (!r) return json(res, 404, { error: '这个码不存在' });
        if (r.usedBy) return json(res, 400, { error: '这个码用过了' });
        r.usedBy = uid; r.usedAt = Date.now();
        if (Number(r.days) > 0) grantMember(uid, r.days, Number(r.credits) || 0, '兑换码 ' + code);
        else addCredits(uid, Number(r.credits) || 0, 'redeem', '兑换码 ' + code);
        await saveDb();
        const w = walletOf(uid);
        return json(res, 200, { ok: true, wallet: { credits: yuan(w.credits), spent: yuan(w.spent) }, member: memberView(uid), note: Number(r.days) > 0 ? ('会员 +' + r.days + ' 天') : ('额度 +' + (r.credits || 0) + ' 元') });
      }

      if (p === '/api/draw' && req.method === 'POST') {
        if (!need()) return;
        const c = db.convs[String(body.convId || '')];
        if (!c || !c.members.includes(uid)) return json(res, 403, { error: '你不在这个会话里' });
        if (!drawReady()) return json(res, 400, { error: '绘图服务还没配 Key（管理端填绘图 Key 后可用）' });
        const prompt = String(body.prompt || '').trim().slice(0, 300);
        if (!prompt) return json(res, 400, { error: '要画什么' });
        const mod = await checkText(prompt);
        if (!mod.ok) return json(res, 400, { error: '这个描述不合规' });
        const price = drawPrice(uid);
        const w = walletOf(uid);
        if (Number(w.credits) < price) return json(res, 402, { error: '余额不够画一张（要 ' + price + ' 元）', need: price, credits: yuan(w.credits) });
        const img = await genImage(prompt);
        if (img.error) return json(res, 502, { error: img.error });
        const id = randomUUID();
        writeFileSync(join(FILES_DIR, id), img.buf);
        const sz = drawSize(db.draw && db.draw.size).split('x');
        db.files[id] = { id: id, ownerId: uid, mime: 'image/png', bytes: img.buf.length, name: 'draw.png', w: Number(sz[0]) || 0, h: Number(sz[1]) || 0, dur: 0, ts: Date.now(), drawn: true };
        addCredits(uid, -price, 'draw', prompt.slice(0, 30));
        const msg = { id: randomUUID(), from: uid, type: 'user', kind: 'image', text: '', ts: Date.now(), media: { id: id, mime: 'image/png', bytes: img.buf.length, w: db.files[id].w, h: db.files[id].h }, drawn: true, prompt: prompt.slice(0, 100) };
        (db.msgs[c.id] = db.msgs[c.id] || []).push(msg);
        await saveDb();
        pushConv(c.id, { type: 'msg', convId: c.id, msg: msg, replies: [] });
        return json(res, 200, { ok: true, msg: msg, credits: yuan(walletOf(uid).credits), price: price });
      }

      if (p === '/api/theme' && req.method === 'POST') {
        if (!need()) return;
        const bg = String(body.bg || '').trim();
        if (LOCKED_BG.indexOf(bg) >= 0 && !isMember(uid)) return json(res, 403, { error: '这套主题是会员的（会员与额度里可以开）' });
        db.themePrefs = db.themePrefs || {};
        db.themePrefs[uid] = bg;
        await saveDb();
        return json(res, 200, { ok: true, bg: bg });
      }
      if (p === '/api/cards' && req.method === 'GET') {
        if (!need()) return;
        const cid = url.searchParams.get('id');
        if (cid) {
          const c = (db.cards || []).find((x) => x.id === cid);
          if (!c) return json(res, 404, { error: '没有这张卡' });
          return json(res, 200, { card: c });
        }
        return json(res, 200, {
          cards: (db.cards || []).map((c) => ({
            id: c.id, name: c.name, en: c.en, role: c.role, age: c.age,
            tags: c.tags || [], tagline: c.tagline || '', first: String(c.name || '').slice(0, 1)
          }))
        });
      }

      if (p === '/api/cards/install' && req.method === 'POST') {
        if (!need()) return;
        const c = (db.cards || []).find((x) => x.id === body.id);
        if (!c) return json(res, 404, { error: '没有这张卡' });
        const me = db.users[uid] || {};
        const ai = db.ais[body.aiId || me.aiId];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: '这张卡只能装到你自己的 AI 上' });
        const mod = await checkText([c.name, c.tagline, c.persona, c.story, c.flip].join(' '));
        if (!mod.ok) { logMod('cards', uid, c.name, mod.hit); return json(res, 400, { error: '这张卡里有不合规的内容' }); }
        const keep = ['id', 'name', 'en', 'role', 'age', 'height', 'tags', 'tagline', 'persona', 'story', 'flip', 'call', 'opener'];
        ai.card = {};
        for (const k of keep) ai.card[k] = c[k];
        ai.name = c.name; ai.tagline = c.tagline; ai.persona = c.persona;
        if (c.call) ai.call = c.call;
        if (c.opener) ai.opener = c.opener;
        for (const conv of Object.values(db.convs)) {
          if (conv.type === 'dm' && conv.members.includes(ai.id)) conv.title = ai.name;
        }
        await saveDb();
        return json(res, 200, { ai: aiPublic(ai), note: '装好了。记忆和 Key 都还是你自己的。' });
      }

      if (p === '/api/ai/cover' && req.method === 'POST') {
        if (!need()) return;
        const me = db.users[uid] || {};
        const ai = db.ais[body.aiId || me.aiId];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: 'not yours' });
        const fid = String(body.fileId || '');
        const f = db.files[fid];
        if (!f || f.ownerId !== uid) return json(res, 404, { error: '这张图不在你名下' });
        if (!/^image\//.test(f.mime || '')) return json(res, 400, { error: '封面要图片' });
        ai.card = ai.card || {};
        ai.card.coverId = fid;
        await saveDb();
        return json(res, 200, { ai: aiPublic(ai) });
      }

      if (p === '/api/ai/card' && req.method === 'GET') {
        if (!need()) return;
        const ai = db.ais[url.searchParams.get('aiId') || ''];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: 'not yours' });
        return json(res, 200, {
          card: Object.assign({ aistarCard: 1, name: ai.name, tagline: ai.tagline || '', persona: ai.persona || '', call: ai.call || '', opener: ai.opener || '' }, ai.card && ai.card.en ? { en: ai.card.en, role: ai.card.role, age: ai.card.age, height: ai.card.height, tags: ai.card.tags, story: ai.card.story, flip: ai.card.flip } : {}, ai.card && ai.card.coverId ? { coverId: ai.card.coverId } : {}),
          note: '这张卡不含记忆、不含 Key；别人粘进自己的 AI 就能用同一套设定。',
        });
      }

      if (p === '/api/ai/card' && req.method === 'POST') {
        if (!need()) return;
        const ai = db.ais[body.aiId];
        if (!ai || ai.ownerId !== uid) return json(res, 403, { error: 'not yours' });
        let card = body.card;
        if (typeof card === 'string') {
          try { card = JSON.parse(card); } catch (e) { return json(res, 400, { error: '这串文字不是一张卡' }); }
        }
        if (!card || typeof card !== 'object') return json(res, 400, { error: '没有卡' });
        const pick = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
        const name = pick(card.name, 20);
        if (!name) return json(res, 400, { error: '这张卡没有名字' });
        const tagline = pick(card.tagline, 60);
        const persona = pick(card.persona, 800);
        const call = pick(card.call, 12);
        const opener = pick(card.opener, 60);
        const mod = await checkText([name, tagline, persona, opener].join(' '));
        if (!mod.ok) { logMod('card', uid, [name, persona].join(' '), mod.hit); await saveDb(); return json(res, 400, { error: '这张卡里有不合规的内容' }); }
        ai.card = ai.card || {};
        ai.card.en = pick(card.en, 24); ai.card.role = pick(card.role, 30); ai.card.age = pick(card.age, 12);
        ai.card.height = pick(card.height, 12); ai.card.story = pick(card.story, 1200); ai.card.flip = pick(card.flip, 200);
        if (Array.isArray(card.tags)) ai.card.tags = card.tags.map((t) => pick(t, 10)).filter(Boolean).slice(0, 6);
        ai.name = name; ai.tagline = tagline; ai.persona = persona; ai.call = call; ai.opener = opener;
        for (const c of Object.values(db.convs)) {
          if (c.type === 'dm' && c.members.includes(ai.id)) c.title = ai.name;
        }
        await saveDb();
        logMod('card', uid, 'import ' + name);
        return json(res, 200, { ai: aiPublic(ai) });
      }

      if (p === '/api/memory/import' && req.method === 'POST') {
        if (!need()) return;
        const ai = db.ais[body.aiId];
        if (!ai) return json(res, 404, { error: 'no ai' });
        const text = String(body.text || '').slice(0, 45000);
        if (text.trim().length < 20) return json(res, 400, { error: '内容太短，至少粘一段对话' });
        const mod = await checkText(text);
        if (!mod.ok) { logMod('import', uid, text, mod.hit); await saveDb(); return json(res, 400, { error: '这段内容里有不合规的部分，换个文件再试' }); }
        let cards = [];
        let source = 'rule';
        const ik = keyOf(ai);
        const key = ik ? ik.key : '';
        if (key) {
          const pieces = text.length > 12000 ? chunkText(text, 12000).slice(0, 4) : [text];
          const bag = [];
          for (const piece of pieces) {
            (await extractWithModel(ai, key, piece, ik)).forEach(c => bag.push(c));
          }
          cards = dedupeCards(bag);
          if (cards.length) source = 'model';
        }
        if (!cards.length) cards = extractByRule(text);
        const known = new Set((db.memories[ai.id] || []).map(m => String(m.key || '').trim()));
        const fresh = dedupeCards(cards).filter(c => !known.has(String(c.key).trim()));
        return json(res, 200, { cards: fresh.slice(0, 12), source, skipped: cards.length - fresh.length });
      }

      if (p === '/api/memory' && req.method === 'POST') {
        if (!need()) return;
        const ai = Object.values(db.ais).find(a => a.id === body.aiId);
        if (!ai) return json(res, 404, { error: 'no ai' });
        if (ai.ownerId !== uid) return json(res, 403, { error: 'forbidden' });
        const list = db.memories[ai.id] = db.memories[ai.id] || [];
        const val = String(body.value || '').slice(0, 300);
        if (!val.trim()) return json(res, 400, { error: '内容不能为空' });
        const hit = body.id ? list.find(m => m.id === body.id) : null;
        if (hit) {
          hit.value = val;
          hit.editedAt = Date.now();
          if (!hit.createdAt) hit.createdAt = hit.editedAt;
          if (body.key) hit.key = String(body.key).slice(0, 40);
          if (body.scope) hit.scope = body.scope;
        } else {
          list.push({ id: randomUUID(), key: String(body.key || '').slice(0, 40), value: val, scope: body.scope || 'private', createdAt: Date.now() });
        }
        await saveDb();
        return json(res, 200, { memories: list });
      }

      if (p === '/api/prompt' && req.method === 'GET') {
        if (!need()) return;
        const c = db.convs[url.searchParams.get('convId')];
        const ai = db.ais[url.searchParams.get('aiId')];
        if (!c || !ai) return json(res, 404, { error: 'no such conv or ai' });
        if (ai.ownerId !== uid && !c.members.includes(uid)) return json(res, 403, { error: 'forbidden' });
        const all = db.memories[ai.id] || [];
        const group = c.type === 'group';
        const mems = all.filter(m => !group || m.scope !== 'private');
        const privN = group ? all.filter(m => m.scope === 'private').length : 0;
        return json(res, 200, { prompt: sys(ai, mems, group, privN, rosterOf(c)), roster: rosterOf(c) });
      }

      if (p === '/api/usage' && req.method === 'GET') {
        if (!need()) return;
        const mine = new Set(Object.values(db.ais).filter(a => a.ownerId === uid).map(a => a.id));
        const month = String(url.searchParams.get('month') || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
        const by = {};
        let tin = 0, tout = 0, tcost = 0, tmsg = 0;
        for (const cid of Object.keys(db.msgs)) {
          for (const m of db.msgs[cid]) {
            if (!mine.has(m.from) || !m.usage) continue;
            const d = new Date(m.ts);
            const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
            if (key !== month) continue;
            const u = m.usage;
            const b = by[u.model] = by[u.model] || { model: u.model, in: 0, out: 0, cost: 0, msgs: 0 };
            b['in'] += u.in || 0; b.out += u.out || 0; b.msgs += 1;
            const cc = costOf({ model: u.model, in: u.in, out: u.out });
            const c2 = typeof cc === 'number' ? cc : (typeof u.cost === 'number' ? u.cost : null);
            tin += u.in || 0; tout += u.out || 0; tmsg += 1;
            if (c2 != null) { b.cost = Number((b.cost + c2).toFixed(6)); tcost += c2; }
          }
        }
        return json(res, 200, { month, msgs: tmsg, in: tin, out: tout, cost: Number(tcost.toFixed(6)), byModel: Object.values(by) });
      }

      if (p === '/api/memory/delete' && req.method === 'POST') {
        if (!need()) return;
        const ai = Object.values(db.ais).find(a => a.id === body.aiId);
        if (!ai || (ai.ownerId !== uid && !db.convs[body.convId]?.members.includes(uid))) return json(res, 403, { error: 'forbidden' });
        db.memories[ai.id] = (db.memories[ai.id] || []).filter(m => m.id !== body.memId);
        await saveDb();
        return json(res, 200, { memories: db.memories[ai.id] });
      }

      return json(res, 404, { error: 'no route' });
    }

    const rel = p === '/' ? 'index.html' : p.slice(1);
    let file = join(PUB, normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
    try {
      if (statSync(file).isDirectory()) {
        if (!p.endsWith('/')) { res.writeHead(301, { location: p + '/' }); return res.end(); }
        file = join(file, 'index.html');
      }
    } catch {}
    const buf = await readFile(file);
    const ext = extname(file);
    const mime = MIME[ext] || 'application/octet-stream';
    const hashed = /[\\/]assets[\\/]/.test(file) && /-[A-Za-z0-9_-]{8,}.[a-z0-9]+$/.test(file);
    const hdrs = { 'content-type': mime, 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' };
    if (/^(text\/|application\/javascript|application\/json|image\/svg)/.test(mime) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && buf.length > 1024) {
      const st = statSync(file);
      const hit = gzCache.get(file);
      let gz;
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === buf.length) gz = hit.gz;
      else { gz = gzipSync(buf, { level: 6 }); gzCache.set(file, { mtimeMs: st.mtimeMs, size: buf.length, gz }); }
      hdrs['content-encoding'] = 'gzip';
      hdrs['vary'] = 'Accept-Encoding';
      hdrs['content-length'] = gz.length;
      res.writeHead(200, hdrs);
      return res.end(gz);
    }
    hdrs['content-length'] = buf.length;
    res.writeHead(200, hdrs);
    res.end(buf);
  } catch (e) {
    if (String(e.code) === 'ENOENT') { res.writeHead(404); res.end('not found'); }
    else { res.writeHead(500); res.end('err: ' + e.message); }
  }
});

await loadDb();

const PROACTIVE_IDLE_MS = 3 * 3600000;
const PROACTIVE_MAX_MS = 7 * 86400000;
const PROACTIVE_DAILY = 2;
let ticking = false;


async function aiFollowUp(c, mine) {
  const uid = mine.from;
  const text = mine.text || mediaLabel(mine);
  const out = [];
  for (const aid of c.members.filter((m) => db.ais[m])) {
    const ai = db.ais[aid];
    const aiMode = (c.aiMode && c.aiMode[aid]) || 'listening';
    if (aiMode === 'silent') continue;
    if (!(text.includes('@' + ai.name) || c.type === 'dm')) continue;
    const allMems = db.memories[aid] || [];
    const mems = allMems.filter((m) => c.type === 'dm' || m.scope !== 'private');
    const privN = c.type === 'group' ? allMems.filter((m) => m.scope === 'private').length : 0;
    const roster = rosterOf(c);
    const list = db.msgs[c.id] || [];
    const hist = aiMode === 'summoned' ? [] : list.slice(0, -1);
    const prev = list.slice(-2, -1)[0];
    const lastTs = prev ? Number(prev.ts || 0) : 0;
    const reply = await aiReply(ai, mems, c.type === 'group', hist, text, privN, roster, '', { now: mine.ts, lastTs, presence: presenceOf(ai) });
    const parsed = takeReminder(reply.text);
    const rmod = await checkText(parsed.text);
    if (!rmod.ok) logMod('ai', aid, reply.text, rmod.hit);
    if (rmod.ok && parsed.remind) addReminder(uid, aid, c.id, parsed.remind.at, parsed.remind.text);
    const msg = { id: randomUUID(), from: aid, type: 'ai', text: rmod.ok ? parsed.text : '这个话题我不接。', ts: Date.now() };
    if (reply.usage) { reply.usage.cost = costOf(reply.usage); msg.usage = reply.usage; }
    (db.msgs[c.id] = db.msgs[c.id] || []).push(msg);
    out.push(msg);
  }
  return out;
}

async function autoMemoryTick() {
  const now = Date.now();
  for (const ai of Object.values(db.ais || {})) {
    if (!ai || ai.autoMem === false) continue;
    const kk2 = keyOf(ai);
    const key = kk2 ? kk2.key : '';
    if (!key) continue;
    if (now - Number(ai.lastAutoMem || 0) < AUTO_MEM_GAP) continue;
    const dm = Object.values(db.convs || {}).find((c) => c.type === 'dm' && (c.members || []).includes(ai.ownerId) && (c.members || []).includes(ai.id));
    if (!dm) continue;
    const since = Number(ai.lastAutoMem || 0);
    const fresh = (db.msgs[dm.id] || []).filter((m) => m.type === 'user' && m.ts > since && (m.kind || 'text') === 'text' && !m.recalled && String(m.text || '').trim().length >= 6);
    if (fresh.length < AUTO_MEM_MIN_MSGS) continue;
    ai.lastAutoMem = now;
    await saveDb();
    const text = fresh.map((m) => '用户：' + mediaLabel(m)).join('\n').slice(0, 12000);
    const mod = await checkText(text);
    if (!mod.ok) { logMod('automem', ai.ownerId, text, mod.hit); await saveDb(); continue; }
    const cards = dedupeCards(await extractWithModel(ai, key, text, kk2));
    const known = new Set((db.memories[ai.id] || []).map((m) => String(m.key || '').trim()));
    const add = cards.filter((c) => c.key && c.value && !known.has(String(c.key).trim())).slice(0, 3);
    if (!add.length) continue;
    const list = (db.memories[ai.id] = db.memories[ai.id] || []);
    for (const c of add) {
      list.push({ id: randomUUID(), key: String(c.key).trim().slice(0, 12), value: String(c.value).trim().slice(0, 120), scope: 'private', createdAt: Date.now(), auto: true });
    }
    await saveDb();
    pushUser(ai.ownerId, { type: 'memory', convId: dm.id, aiId: ai.id, keys: add.map((c) => c.key), at: Date.now() });
    console.log('automem ' + ai.name + ' +' + add.length + ' (' + add.map((c) => c.key).join(',') + ')');
  }
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    let dirty = false;

    for (const s of db.sched || []) {
      if (s.sent || s.at > now) continue;
      s.sent = true;
      dirty = true;
      const c = db.convs[s.convId];
      if (!c || !c.members.includes(s.uid)) continue;
      const mine = { id: randomUUID(), from: s.uid, type: 'user', kind: 'text', text: s.text, ts: Date.now(), sched: true };
      (db.msgs[c.id] = db.msgs[c.id] || []).push(mine);
      const out = await aiFollowUp(c, mine);
      pushConv(c.id, { type: 'msg', convId: c.id, msg: mine, replies: out });
      console.log('sched sent ' + s.text);
    }
    for (const r of db.reminders || []) {
      if (r.sent || r.at > now) continue;
      r.sent = true;
      dirty = true;
      const ai = db.ais[r.aiId];
      const conv = db.convs[r.convId];
      if (!ai || !conv) continue;
      const msg = pushAiMsg(r.convId, ai, '到点了：' + r.text);
      pushConv(r.convId, { type: 'msg', convId: r.convId, msg, replies: [msg] });
      pushUser(r.uid, { type: 'remind', convId: r.convId, text: r.text, at: r.at, msgId: msg.id });
      console.log('remind sent ' + r.text);
    }
    for (const ai of Object.values(db.ais || {})) {
      if (!ai.proactive) continue;
      if (presenceOf(ai) === 'asleep') continue;
      const conv = dmWith(ai.ownerId, ai.id);
      if (!conv) continue;
      const list = db.msgs[conv.id] || [];
      const last = list[list.length - 1];
      if (!last) continue;
      if (last.from === ai.id && last.proactive) continue;
      const idle = now - Number(last.ts || 0);
      if (idle < PROACTIVE_IDLE_MS || idle > PROACTIVE_MAX_MS) continue;
      const day = bjDate().toISOString().slice(0, 10);
      const p = db.proactive[ai.id] || (db.proactive[ai.id] = { day, n: 0, at: 0 });
      if (p.day !== day) { p.day = day; p.n = 0; dirty = true; }
      if (p.n >= PROACTIVE_DAILY) continue;
      if (p.at && now - p.at < 12 * 3600000) continue;
      p.n += 1;
      p.at = now;
      dirty = true;
      let scene = '';
      const soon = (db.reminders || []).find((x) => x.uid === ai.ownerId && !x.sent && x.at > now && x.at - now < 24 * 3600000);
      if (soon) scene = '他设了提醒「' + soon.text + '」，在 ' + clockText(soon.at) + '，你想提前跟他说一句。';
      else if (idle >= 2 * 86400000) scene = '你已经 ' + Math.round(idle / 86400000) + ' 天没跟他说过话了，你想问一句近况。';
      const line = await proactiveLine(ai, db.memories[ai.id] || [], { now, lastTs: Number(last.ts || 0), presence: presenceOf(ai) }, scene);
      if (!line) continue;
      const msg = pushAiMsg(conv.id, ai, line, { proactive: true });
      pushConv(conv.id, { type: 'msg', convId: conv.id, msg, replies: [msg] });
      pushUser(ai.ownerId, { type: 'proactive', convId: conv.id, text: line });
      console.log('proactive ' + ai.name + ': ' + line);
    }
    if (dirty) await saveDb();
    await autoMemoryTick();
  } catch (e) {
    console.log('tick err: ' + (e && e.message));
  } finally {
    ticking = false;
  }
}
setInterval(tick, Number(process.env.TICK_MS || 60000));
setTimeout(tick, 5000);

attachWs(srv);
if (!INVITE.length) console.warn('[warn] INVITE_CODES 没设置：邀请码闸门是关的，任何邀请码都能注册（内测/线上不该这样）');
srv.listen(PORT, HOST, () => console.log('listening http://' + HOST + ':' + PORT));
let srvT = null;
if (TLS_PORT && TLS_CERT && TLS_KEY) {
  try {
    srvT = createHttpsServer({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, srv.listeners('request')[0]);
    srvT.listen(TLS_PORT, HOST, () => console.log('listening https://' + HOST + ':' + TLS_PORT));
    attachWs(srvT);
  } catch (e) { console.log('tls off: ' + e.message); srvT = null; }
}
const PORT2 = Number(process.env.PORT2 || 0);
if (PORT2 && srvT) {
  // 同一个端口既接 http 也接 https：看第一个字节，0x16 是 TLS 握手
  const dual = createNetServer((sock) => {
    sock.on('error', () => {});
    sock.once('data', (buf) => {
      const tlsMode = buf[0] === 0x16;
      sock.pause();
      sock.unshift(buf);
      (tlsMode ? srvT : srv).emit('connection', sock);
      // TLS 那边要自己接管读取，这里不能抢先 resume
      if (!tlsMode) sock.resume();
    });
  });
  dual.listen(PORT2, HOST, () => console.log('listening http+https://' + HOST + ':' + PORT2));
} else if (PORT2) {
  const srv2 = createServer(srv.listeners('request')[0]);
  attachWs(srv2);
  srv2.listen(PORT2, HOST, () => console.log('listening also http://' + HOST + ':' + PORT2));
}
