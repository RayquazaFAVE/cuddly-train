/**
 * Mining Simulator accounts — Cloudflare Worker + D1.
 *
 * Deploy steps are in server/README.md. The game talks to this worker over
 * fetch() with a bearer token; nothing here needs a paid plan:
 *   Workers free plan: 100,000 requests/day
 *   D1 free plan:      5 GB storage, millions of rows read/day
 *
 * Security notes:
 * - Passwords are hashed with PBKDF2-HMAC-SHA256 (100,000 iterations, random
 *   per-account salt). The iteration count is stored per row so it can be
 *   raised later without invalidating old accounts.
 * - Session tokens are 256-bit random values. Only their SHA-256 hash is
 *   stored, so a dump of the sessions table cannot be replayed.
 * - Sign-in failures are rate limited per account (lockout) and per IP.
 * - Errors from sign-in are deliberately generic: they never reveal whether a
 *   username exists.
 * - Responses are never cached. CORS is restricted to ALLOWED_ORIGINS when set.
 */

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const PBKDF2_ITERATIONS = 100000;
const SESSION_DAYS = 30;
const MAX_FAILED_ATTEMPTS = 8;
const LOCK_MINUTES = 5;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_ATTEMPTS = 40;
const MAX_BODY_BYTES = 8 * 1024;
// Three save slots per account. Saves are JSON text of a few tens of KB; this
// cap keeps every row well under D1's per-row limit.
const MAX_SAVE_CHARS = 900 * 1024;
const SAVE_SLOTS = 3;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------------ utils */

const encoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex).replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function safeEqualHex(a, b) {
  const left = String(a);
  const right = String(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function isoIn(ms) {
  return new Date(Date.now() + ms).toISOString();
}

function publicUser(row) {
  return { id: row.id, username: row.username, createdAt: row.created_at || row.createdAt };
}

/* ------------------------------------------------------------- transports */

function corsHeaders(env, request) {
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',').map((entry) => entry.trim()).filter(Boolean);
  const origin = request.headers.get('origin') || '';
  const allowOrigin = allowed.length === 0 ? '*' : (allowed.includes(origin) ? origin : allowed[0]);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function readJson(request, limit = MAX_BODY_BYTES) {
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, 'That request is too large.');
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch (err) {
    throw new HttpError(400, 'Send a JSON object.');
  }
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
}

function cleanUsername(value) {
  return String(value == null ? '' : value).trim();
}

/* ------------------------------------------------------------------- auth */

async function checkIpRate(env, request, bucket) {
  const windowStart = Math.floor(Date.now() / IP_WINDOW_MS) * IP_WINDOW_MS;
  const key = `${bucket}:${clientIp(request)}:${windowStart}`;
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE key = ?').bind(key).first();
  if (row && row.count >= IP_MAX_ATTEMPTS) {
    throw new HttpError(429, 'Too many attempts from this network. Wait a few minutes and try again.');
  }
  await env.DB.prepare(
    'INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ' +
    'ON CONFLICT(key) DO UPDATE SET count = count + 1',
  ).bind(key, windowStart).run();
  // Opportunistic cleanup keeps the table tiny on the free plan.
  await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?')
    .bind(windowStart - 24 * 60 * 60 * 1000).run();
}

async function createSession(env, accountId) {
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).bind(tokenHash, accountId, new Date().toISOString(), isoIn(SESSION_DAYS * 24 * 60 * 60 * 1000)).run();
  return token;
}

async function requireSession(request, env) {
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'Sign in first.');
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    'SELECT s.expires_at, a.id, a.username, a.created_at FROM sessions s ' +
    'JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?',
  ).bind(tokenHash).first();
  if (!row) throw new HttpError(401, 'Your session has expired. Sign in again.');
  if (row.expires_at <= new Date().toISOString()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    throw new HttpError(401, 'Your session has expired. Sign in again.');
  }
  await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
    .bind(isoIn(SESSION_DAYS * 24 * 60 * 60 * 1000), tokenHash).run();
  return { account: publicUser(row), tokenHash };
}

/* --------------------------------------------------------------- endpoints */

async function signup(request, env, headers) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, 'Use 3–16 letters, numbers or underscores for the username.');
  }
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    throw new HttpError(400, `Passwords need ${MIN_PASSWORD}–${MAX_PASSWORD} characters.`);
  }
  await checkIpRate(env, request, 'signup');

  const taken = await env.DB.prepare('SELECT id FROM accounts WHERE username_lower = ?')
    .bind(username.toLowerCase()).first();
  if (taken) throw new HttpError(409, 'That username is already taken.');

  const id = crypto.randomUUID();
  const salt = randomHex(16);
  const hash = await hashPassword(password, salt, PBKDF2_ITERATIONS);
  const createdAt = new Date().toISOString();
  try {
    await env.DB.prepare(
      'INSERT INTO accounts (id, username, username_lower, salt, hash, iterations, created_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(id, username, username.toLowerCase(), salt, hash, PBKDF2_ITERATIONS, createdAt).run();
  } catch (err) {
    if (/unique/i.test(String(err && err.message))) throw new HttpError(409, 'That username is already taken.');
    throw err;
  }
  const token = await createSession(env, id);
  return json({ token, user: { id, username, createdAt } }, 201, headers);
}

async function login(request, env, headers) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) throw new HttpError(400, 'Enter your username and password.');
  await checkIpRate(env, request, 'login');

  const row = await env.DB.prepare('SELECT * FROM accounts WHERE username_lower = ?')
    .bind(username.toLowerCase()).first();
  if (!row) {
    // Spend the same time as a real check so missing accounts are not obvious.
    await hashPassword(password, '00'.repeat(16), PBKDF2_ITERATIONS);
    throw new HttpError(401, 'Incorrect username or password.');
  }
  if (row.locked_until && row.locked_until > new Date().toISOString()) {
    throw new HttpError(429, `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`);
  }
  const attempt = await hashPassword(password, row.salt, row.iterations || PBKDF2_ITERATIONS);
  if (!safeEqualHex(attempt, row.hash)) {
    const failures = (row.failed_attempts || 0) + 1;
    if (failures >= MAX_FAILED_ATTEMPTS) {
      await env.DB.prepare('UPDATE accounts SET failed_attempts = 0, locked_until = ? WHERE id = ?')
        .bind(isoIn(LOCK_MINUTES * 60 * 1000), row.id).run();
    } else {
      await env.DB.prepare('UPDATE accounts SET failed_attempts = ? WHERE id = ?')
        .bind(failures, row.id).run();
    }
    throw new HttpError(401, 'Incorrect username or password.');
  }

  await env.DB.prepare('UPDATE accounts SET failed_attempts = 0, locked_until = NULL WHERE id = ?')
    .bind(row.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(new Date().toISOString()).run();
  const token = await createSession(env, row.id);
  return json({ token, user: publicUser(row) }, 200, headers);
}

async function logout(request, env, headers) {
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (token) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return new Response(null, { status: 204, headers });
}

async function me(request, env, headers) {
  const { account } = await requireSession(request, env);
  return json({ user: account }, 200, headers);
}

async function renameMe(request, env, headers) {
  const { account } = await requireSession(request, env);
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, 'Use 3–16 letters, numbers or underscores.');
  }
  const clash = await env.DB.prepare('SELECT id FROM accounts WHERE username_lower = ?')
    .bind(username.toLowerCase()).first();
  if (clash && clash.id !== account.id) throw new HttpError(409, 'That username is already taken.');
  await env.DB.prepare('UPDATE accounts SET username = ?, username_lower = ? WHERE id = ?')
    .bind(username, username.toLowerCase(), account.id).run();
  return json({ user: { ...account, username } }, 200, headers);
}

async function deleteMe(request, env, headers) {
  const { account } = await requireSession(request, env);
  const body = await readJson(request);
  const password = typeof body.password === 'string' ? body.password : '';
  const row = await env.DB.prepare('SELECT salt, hash, iterations FROM accounts WHERE id = ?')
    .bind(account.id).first();
  if (!row) throw new HttpError(404, 'That account no longer exists.');
  const attempt = await hashPassword(password, row.salt, row.iterations || PBKDF2_ITERATIONS);
  if (!safeEqualHex(attempt, row.hash)) throw new HttpError(403, 'That password does not match.');

  await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(account.id).run();
  await env.DB.prepare('DELETE FROM saves WHERE account_id = ?').bind(account.id).run();
  await env.DB.prepare('DELETE FROM save_slots WHERE account_id = ?').bind(account.id).run();
  await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(account.id).run();
  return new Response(null, { status: 204, headers });
}

// ------------------------------------------------------------ achievements
// Progress is only ever added to: unlocks and cosmetics are unions, and the
// earliest unlock time wins. Equipped cosmetics are the one thing a player can
// change, and only to something they own.
const PROGRESS_LIMIT = 100;
const PROGRESS_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const COSMETIC_SLOTS = ['head', 'face', 'outfit'];

function emptyProgress() {
  return { unlocked: {}, cosmetics: [], equipped: {} };
}

// Checks the shape of an incoming progress object. Equipped values are checked
// against the merged cosmetics later, in mergeProgress.
function cleanProgress(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Progress must be an object.');
  const out = emptyProgress();
  const unlocked = raw.unlocked === undefined ? {} : raw.unlocked;
  if (!unlocked || typeof unlocked !== 'object' || Array.isArray(unlocked)) throw new HttpError(400, 'Achievements must be a list.');
  for (const [id, when] of Object.entries(unlocked)) {
    if (!PROGRESS_ID.test(id) || typeof when !== 'string' || !Number.isFinite(Date.parse(when))) {
      throw new HttpError(400, 'That achievement record is not valid.');
    }
    out.unlocked[id] = when;
  }
  const cosmetics = raw.cosmetics === undefined ? [] : raw.cosmetics;
  if (!Array.isArray(cosmetics)) throw new HttpError(400, 'Cosmetics must be a list.');
  for (const id of cosmetics) {
    if (typeof id !== 'string' || !PROGRESS_ID.test(id)) throw new HttpError(400, 'That cosmetic is not valid.');
    if (!out.cosmetics.includes(id)) out.cosmetics.push(id);
  }
  const equipped = raw.equipped === undefined ? {} : raw.equipped;
  if (!equipped || typeof equipped !== 'object' || Array.isArray(equipped)) throw new HttpError(400, 'Equipped items must be an object.');
  for (const [slot, id] of Object.entries(equipped)) {
    if (!COSMETIC_SLOTS.includes(slot)) throw new HttpError(400, 'Unknown cosmetic slot.');
    if (id !== null && (typeof id !== 'string' || !PROGRESS_ID.test(id))) throw new HttpError(400, 'That cosmetic is not valid.');
    out.equipped[slot] = id;
  }
  return out;
}

function mergeProgress(stored, incoming) {
  const unlocked = { ...stored.unlocked };
  for (const [id, when] of Object.entries(incoming.unlocked)) {
    if (!unlocked[id] || Date.parse(when) < Date.parse(unlocked[id])) unlocked[id] = when;
  }
  const cosmetics = [...new Set([...stored.cosmetics, ...incoming.cosmetics])];
  if (Object.keys(unlocked).length > PROGRESS_LIMIT || cosmetics.length > PROGRESS_LIMIT) {
    throw new HttpError(400, 'Too many achievements or cosmetics.');
  }
  const equipped = {};
  for (const slot of COSMETIC_SLOTS) {
    const pick = Object.hasOwn(incoming.equipped, slot) ? incoming.equipped[slot] : stored.equipped[slot];
    if (pick === undefined || pick === null) continue;
    if (!cosmetics.includes(pick)) throw new HttpError(400, 'You can only wear cosmetics you own.');
    equipped[slot] = pick;
  }
  return { unlocked, cosmetics, equipped };
}

function parseStoredProgress(text) {
  try {
    return cleanProgress(JSON.parse(text || '{}'));
  } catch (err) {
    return emptyProgress();
  }
}

async function getProgress(request, env, headers) {
  const { account } = await requireSession(request, env);
  const row = await env.DB.prepare('SELECT progress FROM accounts WHERE id = ?').bind(account.id).first();
  return json({ progress: parseStoredProgress(row && row.progress) }, 200, headers);
}

async function putProgress(request, env, headers) {
  const { account } = await requireSession(request, env);
  const body = await readJson(request);
  const row = await env.DB.prepare('SELECT progress FROM accounts WHERE id = ?').bind(account.id).first();
  if (!row) throw new HttpError(404, 'That account no longer exists.');
  const merged = mergeProgress(parseStoredProgress(row.progress), cleanProgress(body.progress));
  await env.DB.prepare('UPDATE accounts SET progress = ? WHERE id = ?').bind(JSON.stringify(merged), account.id).run();
  return json({ progress: merged }, 200, headers);
}

// Slot numbers arrive as 1, 2 or 3. Anything else is a bad request, never a
// silent write into some other slot.
function parseSlot(value) {
  if (value === undefined || value === null || value === '') return 1;
  const slot = Number(value);
  if (!Number.isInteger(slot) || slot < 1 || slot > SAVE_SLOTS) {
    throw new HttpError(400, `Choose save slot 1 to ${SAVE_SLOTS}.`);
  }
  return slot;
}

async function getSave(request, env, headers) {
  const { account } = await requireSession(request, env);
  const slot = parseSlot(new URL(request.url).searchParams.get('slot'));
  const row = await env.DB.prepare(
    'SELECT save_text, saved_at FROM save_slots WHERE account_id = ? AND slot = ?',
  ).bind(account.id, slot).first();
  const save = row ? { text: row.save_text, savedAt: row.saved_at } : null;
  return json({ save }, 200, headers);
}

// Every slot at once, in order: [slot1, slot2, slot3], each a save or null.
async function getSaves(request, env, headers) {
  const { account } = await requireSession(request, env);
  const rows = await env.DB.prepare(
    'SELECT slot, save_text, saved_at FROM save_slots WHERE account_id = ?',
  ).bind(account.id).all();
  const saves = Array.from({ length: SAVE_SLOTS }, () => null);
  for (const row of rows.results || []) {
    saves[row.slot - 1] = { text: row.save_text, savedAt: row.saved_at };
  }
  return json({ saves }, 200, headers);
}

async function putSave(request, env, headers) {
  const { account } = await requireSession(request, env);
  const body = await readJson(request, MAX_SAVE_CHARS + 1024);
  const slot = parseSlot(body.slot);
  const text = typeof body.text === 'string' ? body.text : '';
  if (!text) throw new HttpError(400, 'Send the save text.');
  if (text.length > MAX_SAVE_CHARS) throw new HttpError(413, 'That save is too large to store.');
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (err) { parsed = null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'That save is not readable.');
  }
  const savedAt = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO save_slots (account_id, slot, save_text, saved_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(account_id, slot) DO UPDATE SET save_text = excluded.save_text, saved_at = excluded.saved_at',
  ).bind(account.id, slot, text, savedAt).run();
  return json({ save: { text, savedAt }, slot }, 200, headers);
}

async function deleteSave(request, env, headers) {
  const { account } = await requireSession(request, env);
  const slot = parseSlot(new URL(request.url).searchParams.get('slot'));
  await env.DB.prepare('DELETE FROM save_slots WHERE account_id = ? AND slot = ?').bind(account.id, slot).run();
  return new Response(null, { status: 204, headers });
}

/* ------------------------------------------------------------------ router */

async function route(request, env) {
  const url = new URL(request.url);
  const path = (url.pathname.replace(/^\/api(?=\/|$)/, '') || '/').replace(/\/+$/, '') || '/';
  const headers = corsHeaders(env, request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  try {
    if (path === '/health' && request.method === 'GET') {
      return json({ ok: true, service: 'mining-simulator-accounts' }, 200, headers);
    }
    if (path === '/signup' && request.method === 'POST') return await signup(request, env, headers);
    if (path === '/login' && request.method === 'POST') return await login(request, env, headers);
    if (path === '/logout' && request.method === 'POST') return await logout(request, env, headers);
    if (path === '/me' && request.method === 'GET') return await me(request, env, headers);
    if (path === '/me' && request.method === 'PATCH') return await renameMe(request, env, headers);
    if (path === '/me' && request.method === 'DELETE') return await deleteMe(request, env, headers);
    if (path === '/progress' && request.method === 'GET') return await getProgress(request, env, headers);
    if (path === '/progress' && request.method === 'PUT') return await putProgress(request, env, headers);
    if (path === '/save' && request.method === 'GET') return await getSave(request, env, headers);
    if (path === '/save' && request.method === 'PUT') return await putSave(request, env, headers);
    if (path === '/save' && request.method === 'DELETE') return await deleteSave(request, env, headers);
    if (path === '/saves' && request.method === 'GET') return await getSaves(request, env, headers);
    return json({ error: 'Not found.' }, 404, headers);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status, headers);
    console.error('account worker error', err && err.stack ? err.stack : err);
    return json({ error: 'The account server had a problem. Try again in a moment.' }, 500, headers);
  }
}

export default {
  fetch(request, env) {
    return route(request, env);
  },
};

export { HttpError, route };
