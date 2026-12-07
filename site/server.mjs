import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8100);
const STATE = path.resolve(process.env.STATE_DIR || path.join(ROOT, '..', 'state'));
const USERS_FILE = path.join(STATE, 'users.json');
const SESSIONS_FILE = path.join(STATE, 'sessions.json');
const STATS_FILE = path.join(STATE, 'stats.jsonl');
const SYNC_DIR = path.join(STATE, 'sync');
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const DATASETS = new Set(['children', 'records', 'wrongbook', 'finals', 'english', 'activity']);
const STAT_EVENTS = new Set(['pageview', 'pwa_launch', 'return_visit', 'appinstalled', 'child_added', 'goods_click']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8'
};

for (const dir of [STATE, SYNC_DIR]) {
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch {}
}

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function saveJson(file, obj) {
  const tmp = file + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

function now() { return new Date().toISOString(); }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit = 256 * 1024) {
  const raw = await readBody(req, limit);
  try { return JSON.parse(raw); } catch { throw new Error('bad_json'); }
}

function sendJson(res, status, data, extraHeaders) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders || {}));
  res.end(JSON.stringify(data));
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64);
}

function issueToken(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const sessions = loadJson(SESSIONS_FILE, {});
  const t = Date.now();
  for (const k of Object.keys(sessions)) if (Number(sessions[k].exp) < t) delete sessions[k];
  const exp = t + SESSION_MS;
  sessions[token] = { userId, exp };
  saveJson(SESSIONS_FILE, sessions);
  return { token, exp };
}

function currentUser(req) {
  const h = req.headers.authorization || '';
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return null;
  const token = h.slice(7);
  const sessions = loadJson(SESSIONS_FILE, {});
  const s = sessions[token];
  if (!s || Number(s.exp) < Date.now()) return null;
  const users = loadJson(USERS_FILE, []);
  return users.find((u) => u.id === s.userId) || null;
}

function syncFile(userId) { return path.join(SYNC_DIR, userId + '.json'); }

async function handleApi(req, res, url) {
  const p = url.pathname;

  if (p === '/collect' && req.method === 'POST') {
    let ev;
    try { ev = await readJsonBody(req, 8192); } catch { return sendJson(res, 400, { ok: false }); }
    if (!ev || typeof ev.event !== 'string' || !STAT_EVENTS.has(ev.event)) return sendJson(res, 400, { ok: false });
    const row = {
      event: ev.event,
      source: ev.source === 'pwa' ? 'pwa' : 'web',
      path: typeof ev.path === 'string' ? ev.path.slice(0, 200) : '',
      ts: typeof ev.ts === 'string' ? ev.ts.slice(0, 40) : now(),
      received_at: now()
    };
    if (typeof ev.visit_days === 'number') row.visit_days = ev.visit_days;
    if (typeof ev.days_since_first === 'number') row.days_since_first = ev.days_since_first;
    try { fs.appendFileSync(STATS_FILE, JSON.stringify(row) + '\n', { encoding: 'utf8', mode: 0o600 }); } catch {}
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('ok');
  }

  if (p === '/api/auth/register' && req.method === 'POST') {
    let b;
    try { b = await readJsonBody(req, 4096); } catch { return sendJson(res, 400, { error: 'bad_request' }); }
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    if (!/^[\w\u4e00-\u9fa5]{2,32}$/.test(username)) {
      return sendJson(res, 400, { error: 'bad_username', message: '用户名需 2-32 位字母、数字、下划线或中文' });
    }
    if (password.length < 8) return sendJson(res, 400, { error: 'weak_password', message: '密码至少 8 位' });
    const users = loadJson(USERS_FILE, []);
    if (users.some((u) => u.username === username)) {
      return sendJson(res, 409, { error: 'taken', message: '用户名已被占用' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const user = { id: crypto.randomUUID(), username, salt, hash: hashPassword(password, salt).toString('hex'), createdAt: now() };
    users.push(user);
    saveJson(USERS_FILE, users);
    const s = issueToken(user.id);
    return sendJson(res, 200, { token: s.token, username, email: username, expires_at: s.exp },
      { 'X-Session-Expires': String(s.exp) });
  }

  if (p === '/api/auth/login' && req.method === 'POST') {
    let b;
    try { b = await readJsonBody(req, 4096); } catch { return sendJson(res, 400, { error: 'bad_request' }); }
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    const users = loadJson(USERS_FILE, []);
    const user = users.find((u) => u.username === username);
    if (!user) return sendJson(res, 401, { error: 'bad_credentials', message: '用户名或密码错误' });
    const got = hashPassword(password, user.salt);
    const want = Buffer.from(user.hash, 'hex');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) {
      return sendJson(res, 401, { error: 'bad_credentials', message: '用户名或密码错误' });
    }
    const s = issueToken(user.id);
    return sendJson(res, 200, { token: s.token, username, email: username, expires_at: s.exp },
      { 'X-Session-Expires': String(s.exp) });
  }

  if (p === '/api/auth/logout' && req.method === 'POST') {
    const h = req.headers.authorization || '';
    if (typeof h === 'string' && h.startsWith('Bearer ')) {
      const sessions = loadJson(SESSIONS_FILE, {});
      if (delete sessions[h.slice(7)]) saveJson(SESSIONS_FILE, sessions);
    }
    return sendJson(res, 200, { ok: true });
  }

  const user = currentUser(req);

  if (p === '/api/me' && req.method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });
    return sendJson(res, 200, { username: user.username });
  }

  if (p === '/api/sync' && req.method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });
    const data = loadJson(syncFile(user.id), { datasets: {} });
    return sendJson(res, 200, { datasets: data.datasets || {} });
  }

  const m = /^\/api\/sync\/([a-z]+)$/.exec(p);
  if (m && req.method === 'PUT') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });
    const name = m[1];
    if (!DATASETS.has(name)) return sendJson(res, 400, { error: 'bad_dataset' });
    let b;
    try { b = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'bad_request' }); }
    if (typeof b.payload !== 'string' || b.payload.length > 2 * 1024 * 1024) {
      return sendJson(res, 400, { error: 'bad_payload' });
    }
    const file = syncFile(user.id);
    const data = loadJson(file, { datasets: {} });
    if (!data.datasets || typeof data.datasets !== 'object') data.datasets = {};
    const cur = data.datasets[name];
    const curAt = cur && typeof cur.updated_at === 'number' ? cur.updated_at : null;
    const base = b.base_updated_at == null ? null : Number(b.base_updated_at);
    if (base !== curAt) {
      return sendJson(res, 409, { payload: cur ? cur.payload : null, updated_at: curAt });
    }
    const at = Date.now();
    data.datasets[name] = { payload: b.payload, updated_at: at };
    saveJson(file, data);
    return sendJson(res, 200, { updated_at: at });
  }

  if (p === '/api/stats' && req.method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });
    const events = [];
    try {
      for (const line of fs.readFileSync(STATS_FILE, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line)); } catch {}
      }
    } catch {}
    const byEvent = {}, bySource = {}, byPath = {}, byDay = {};
    for (const e of events) {
      byEvent[e.event] = (byEvent[e.event] || 0) + 1;
      bySource[e.source] = (bySource[e.source] || 0) + 1;
      if (e.path) byPath[e.path] = (byPath[e.path] || 0) + 1;
      const day = String(e.received_at || e.ts || '').slice(0, 10);
      if (day) byDay[day] = (byDay[day] || 0) + 1;
    }
    const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ name: k, count: v }));
    const days = Object.entries(byDay).sort((a, b) => a[0].localeCompare(b[0])).slice(-30).map(([day, count]) => ({ day, count }));
    return sendJson(res, 200, {
      total: events.length,
      byEvent: top(byEvent, 20),
      bySource: top(bySource, 10),
      byPath: top(byPath, 20),
      byDay: days,
      recent: events.slice(-20).reverse()
    });
  }

  return sendJson(res, 404, { error: 'not_found' });
}

/* ---- 静态资源：gzip + ETag 协商缓存 ----
 * 数据 JSON 单次几 MB，公网传输慢会导致前端长时间停在「正在加载…」。
 * 对文本类资源预生成 gzip 并按 mtime+size 缓存；浏览器带 If-None-Match
 * 时返回 304 不重传。ETag 用文件内容 hash 保证数据更新后能立刻失效。 */
const bodyCache = new Map(); // abs path -> { etag, raw, gz }
const COMPRESSIBLE = /\/(json|javascript|xml|plain)|text\/|\+json|svg\+xml/;

function compressible(ct) { return COMPRESSIBLE.test(ct) || ct.startsWith('text/'); }

function cachedBody(file, st, ct) {
  const hit = bodyCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.ct === ct) return hit;
  const raw = fs.readFileSync(file);
  const etag = '"' + crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 24) + '"';
  const entry = {
    mtimeMs: st.mtimeMs, size: st.size, ct, etag, raw,
    gz: compressible(ct) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null
  };
  bodyCache.set(file, entry);
  return entry;
}

function safeResolve(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  const abs = path.resolve(ROOT, '.' + p);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

function pickFile(abs) {
  try {
    let st = fs.statSync(abs);
    if (st.isDirectory()) {
      for (const idx of ['index.html', 'index.htm']) {
        const f = path.join(abs, idx);
        if (fs.existsSync(f)) return f;
      }
      return null;
    }
    if (st.isFile()) return abs;
  } catch {}
  for (const candidate of [abs + '.html', path.join(abs, 'index.html')]) {
    try { if (fs.statSync(candidate).isFile()) return candidate; } catch {}
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url || '/', 'http://localhost'); } catch {
    res.writeHead(400); return res.end('bad url');
  }
  if (url.pathname === '/collect' || url.pathname.startsWith('/api/')) {
    try { return await handleApi(req, res, url); } catch (e) {
      if (!res.headersSent) return sendJson(res, 500, { error: 'server_error', message: e.message });
      return res.end();
    }
  }
  const abs = safeResolve(req.url || '/');
  if (!abs) { res.writeHead(400); return res.end('bad path'); }
  const file = pickFile(abs);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 Not Found: ' + req.url);
  }
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end('404'); }
  const ext = path.extname(file).toLowerCase();
  const ct = MIME[ext] || 'application/octet-stream';
  const entry = cachedBody(file, st, ct);
  const headers = {
    'Content-Type': ct,
    'Cache-Control': 'no-cache',           // 每次协商，数据更新即生效；304 不重传正文
    'ETag': entry.etag,
    'Vary': 'Accept-Encoding'
  };
  if (req.headers['if-none-match'] === entry.etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const gzipOK = /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
  if (gzipOK && entry.gz) {
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = entry.gz.length;
    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : entry.gz);
  }
  headers['Content-Length'] = entry.raw.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : entry.raw);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`site server on http://0.0.0.0:${PORT}  root=${ROOT}  state=${STATE}`);
});
