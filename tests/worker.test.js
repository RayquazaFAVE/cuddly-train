// Tests for the Cloudflare Worker account server (server/worker.mjs).
// Node's built-in SQLite backs a stand-in for D1, so the real schema and the
// real SQL run here — only Cloudflare's hosting is mocked out.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createD1 } = require('./support/d1');
const workerPromise = import('../server/worker.mjs');

async function createApp(options = {}) {
  const { route } = await workerPromise;
  const d1 = createD1();
  const env = { DB: d1, ALLOWED_ORIGINS: options.allowedOrigins || '' };
  let ipCounter = 0;
  const call = async (method, path, body, token, extra = {}) => {
    const headers = {
      'content-type': 'application/json',
      'cf-connecting-ip': extra.ip || '203.0.113.7',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(extra.origin ? { origin: extra.origin } : {}),
    };
    const request = new Request(`https://accounts.test${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const response = await route(request, env);
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (err) { data = text; }
    }
    return { status: response.status, data, headers: response.headers };
  };
  const freshIp = () => `198.51.100.${++ipCounter % 250}`;
  return { call, env, d1, freshIp };
}

const signup = (app, username, password, ip) =>
  app.call('POST', '/signup', { username, password }, null, { ip: ip || app.freshIp() });

test('the worker answers its health check and CORS preflight without touching accounts', async () => {
  const app = await createApp();
  const health = await app.call('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  const preflight = await app.call('OPTIONS', '/signup', undefined, null, { origin: 'https://game.test' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-methods'), /PATCH/);
});

test('signup creates a real account, hashes the password, and rejects duplicates', async () => {
  const app = await createApp();
  const created = await signup(app, 'MinerMeg', 'goldpickle9');
  assert.equal(created.status, 201);
  assert.equal(created.data.user.username, 'MinerMeg');
  assert.ok(created.data.token.length >= 40);

  const row = app.d1.db.prepare('SELECT * FROM accounts').get();
  assert.ok(!JSON.stringify(row).includes('goldpickle9'), 'password must not be stored as text');
  assert.match(row.salt, /^[0-9a-f]{32}$/);
  assert.match(row.hash, /^[0-9a-f]{64}$/);
  assert.equal(row.iterations, 100000);

  // Only the hash of the session token is stored, never the token itself.
  const session = app.d1.db.prepare('SELECT * FROM sessions').get();
  assert.notEqual(session.token_hash, created.data.token);

  const duplicate = await signup(app, 'minermeg', 'anotherpass');
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error, /already taken/i);
});

test('signup validates usernames and passwords', async () => {
  const app = await createApp();
  const cases = [
    ['ab', 'goldpickle9', /username/i],
    ['Miner Meg', 'goldpickle9', /username/i],
    ['MinerMeg', 'short', /password/i],
    ['MinerMeg', 'x'.repeat(129), /password/i],
  ];
  for (const [username, password, expected] of cases) {
    const result = await signup(app, username, password);
    assert.equal(result.status, 400, `${username} / ${password.length} chars`);
    assert.match(result.data.error, expected);
  }
});

test('login issues a session, and every failure looks the same', async () => {
  const app = await createApp();
  await signup(app, 'MinerMeg', 'goldpickle9');

  const ok = await app.call('POST', '/login', { username: 'minermeg', password: 'goldpickle9' }, null, { ip: app.freshIp() });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.username, 'MinerMeg');

  const wrong = await app.call('POST', '/login', { username: 'MinerMeg', password: 'nope-nope' }, null, { ip: app.freshIp() });
  const missing = await app.call('POST', '/login', { username: 'NobodyHere', password: 'nope-nope' }, null, { ip: app.freshIp() });
  assert.equal(wrong.status, 401);
  assert.equal(missing.status, 401);
  assert.equal(wrong.data.error, missing.data.error);
});

test('sessions carry the profile: read it, rename it, and sign out', async () => {
  const app = await createApp();
  const { token } = (await signup(app, 'MinerMeg', 'goldpickle9')).data;

  const who = await app.call('GET', '/me', undefined, token);
  assert.equal(who.status, 200);
  assert.equal(who.data.user.username, 'MinerMeg');

  const renamed = await app.call('PATCH', '/me', { username: 'Meg_02' }, token);
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.user.username, 'Meg_02');

  const again = await app.call('GET', '/me', undefined, token);
  assert.equal(again.data.user.username, 'Meg_02');

  assert.equal((await app.call('POST', '/logout', undefined, token)).status, 204);
  const after = await app.call('GET', '/me', undefined, token);
  assert.equal(after.status, 401);
});

test('renaming cannot steal another account name', async () => {
  const app = await createApp();
  const meg = (await signup(app, 'MinerMeg', 'goldpickle9')).data;
  const sam = (await signup(app, 'Sam', 'pickaxes44')).data;

  const stolen = await app.call('PATCH', '/me', { username: 'minermeg' }, sam.token);
  assert.equal(stolen.status, 409);
  assert.match(stolen.data.error, /taken/i);

  const kept = await app.call('GET', '/me', undefined, sam.token);
  assert.equal(kept.data.user.username, 'Sam');
  assert.equal((await app.call('GET', '/me', undefined, meg.token)).data.user.username, 'MinerMeg');
});

test('eight bad passwords lock the account for a few minutes', async () => {
  const app = await createApp();
  await signup(app, 'MinerMeg', 'goldpickle9');
  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await app.call('POST', '/login', { username: 'MinerMeg', password: 'wrong-password' }, null, { ip: app.freshIp() });
    assert.equal(result.status, 401);
  }
  const locked = await app.call('POST', '/login', { username: 'MinerMeg', password: 'goldpickle9' }, null, { ip: app.freshIp() });
  assert.equal(locked.status, 429);
  assert.match(locked.data.error, /too many failed attempts/i);
});

test('deleting an account needs the password and removes every session', async () => {
  const app = await createApp();
  const { token } = (await signup(app, 'MinerMeg', 'goldpickle9')).data;
  const second = (await app.call('POST', '/login', { username: 'MinerMeg', password: 'goldpickle9' }, null, { ip: app.freshIp() })).data.token;

  const refused = await app.call('DELETE', '/me', { password: 'nope-nope' }, token);
  assert.equal(refused.status, 403);

  const removed = await app.call('DELETE', '/me', { password: 'goldpickle9' }, token);
  assert.equal(removed.status, 204);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.equal((await app.call('GET', '/me', undefined, second)).status, 401);
  assert.equal((await app.call('POST', '/login', { username: 'MinerMeg', password: 'goldpickle9' }, null, { ip: app.freshIp() })).status, 401);
});

test('expired sessions stop working and are cleaned up', async () => {
  const app = await createApp();
  const { token } = (await signup(app, 'MinerMeg', 'goldpickle9')).data;
  app.d1.db.prepare('UPDATE sessions SET expires_at = ?').run('2020-01-01T00:00:00.000Z');
  const result = await app.call('GET', '/me', undefined, token);
  assert.equal(result.status, 401);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

test('a single network address is throttled', async () => {
  const app = await createApp();
  const ip = '192.0.2.44';
  let last = null;
  // Short usernames fail validation before the limiter, so send full logins.
  for (let attempt = 0; attempt < 41; attempt++) {
    last = await app.call('POST', '/login', { username: `player${attempt}`, password: 'whatever1' }, null, { ip });
  }
  assert.equal(last.status, 429);
  assert.match(last.data.error, /too many attempts/i);
});

test('an origin allowlist is enforced when configured', async () => {
  const app = await createApp({ allowedOrigins: 'https://game.test' });
  const good = await app.call('GET', '/health', undefined, null, { origin: 'https://game.test' });
  const bad = await app.call('GET', '/health', undefined, null, { origin: 'https://evil.test' });
  assert.equal(good.headers.get('access-control-allow-origin'), 'https://game.test');
  assert.equal(bad.headers.get('access-control-allow-origin'), 'https://game.test');
});

test('malformed requests are rejected without a crash', async () => {
  const app = await createApp();
  const request = new Request('https://accounts.test/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.9' },
    body: 'not json',
  });
  const { route } = await workerPromise;
  const response = await route(request, app.env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /JSON/i);

  const unknown = await app.call('GET', '/nope');
  assert.equal(unknown.status, 404);
});

test('browsers may send every method the game uses (CORS preflight covers PUT)', async () => {
  const { route } = await workerPromise;
  const d1 = createD1();
  const env = { DB: d1, ALLOWED_ORIGINS: '' };
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const preflight = await route(new Request('https://accounts.test/save', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://game.example',
        'access-control-request-method': method,
        'access-control-request-headers': 'authorization, content-type',
      },
    }), env);
    const allowed = preflight.headers.get('access-control-allow-methods').split(',').map((m) => m.trim());
    assert.ok(allowed.includes(method), `${method} must be allowed by CORS`);
    assert.ok(preflight.headers.get('access-control-allow-headers').includes('authorization'));
  }
});

test('cloud saves: one slot per account, private to its owner, removed with the account', async () => {
  const app = await createApp();
  const alice = (await signup(app, 'SaveAlice', 'castle-keep-1')).data.token;
  const bob = (await signup(app, 'SaveBob', 'castle-keep-2')).data.token;
  const sample = JSON.stringify({ format: 'mining-simulator-save', version: 14, currentLevel: 'stage1', state: { time: 42 } });

  // Nothing saved yet, and saves need a session.
  assert.deepEqual((await app.call('GET', '/save', undefined, alice)).data, { save: null });
  assert.equal((await app.call('GET', '/save')).status, 401);
  assert.equal((await app.call('PUT', '/save', { text: sample })).status, 401);

  const put = await app.call('PUT', '/save', { text: sample }, alice);
  assert.equal(put.status, 200);
  assert.equal(put.data.save.text, sample);
  assert.ok(Number.isFinite(Date.parse(put.data.save.savedAt)));

  // A second save replaces the first instead of piling up.
  const newer = sample.replace('"time":42', '"time":420');
  await app.call('PUT', '/save', { text: newer }, alice);
  const got = await app.call('GET', '/save', undefined, alice);
  assert.equal(got.data.save.text, newer);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots').get().n, 1);

  // Bob never sees Alice's save.
  assert.deepEqual((await app.call('GET', '/save', undefined, bob)).data, { save: null });

  // Bad input is refused before it is stored.
  assert.equal((await app.call('PUT', '/save', { text: 'not json' }, alice)).status, 400);
  assert.equal((await app.call('PUT', '/save', { text: '[1,2]' }, alice)).status, 400);
  assert.equal((await app.call('PUT', '/save', {}, alice)).status, 400);
  assert.equal((await app.call('PUT', '/save', { text: `{"pad":"${'x'.repeat(950 * 1024)}"}` }, alice)).status, 413);
  assert.deepEqual((await app.call('GET', '/save', undefined, alice)).data.save.text, newer);

  // Deleting the account removes its save too.
  await app.call('DELETE', '/me', { password: 'castle-keep-1' }, alice);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots').get().n, 0, 'Alice was the only account with a save');
});

test('cloud save slots: three per account, deleted one at a time, and an old single save lands in slot 1', async () => {
  const app = await createApp();
  const alice = (await signup(app, 'SlotAlice', 'castle-keep-1')).data.token;
  const sample = (time) => JSON.stringify({ format: 'mining-simulator-save', version: 15, currentLevel: 'stage1', state: { time } });

  assert.deepEqual((await app.call('GET', '/saves', undefined, alice)).data, { saves: [null, null, null] });
  assert.equal((await app.call('PUT', '/save', { text: sample(1), slot: 2 }, alice)).status, 200);
  assert.equal((await app.call('PUT', '/save', { text: sample(3), slot: 3 }, alice)).status, 200);
  const listed = (await app.call('GET', '/saves', undefined, alice)).data.saves;
  assert.equal(listed[0], null);
  assert.equal(listed[1].text, sample(1));
  assert.equal(listed[2].text, sample(3));
  assert.equal((await app.call('GET', '/save?slot=2', undefined, alice)).data.save.text, sample(1));

  // Slots outside 1–3 are refused, never written somewhere else.
  for (const bad of [0, 4, 'two', 1.5]) {
    assert.equal((await app.call('PUT', '/save', { text: sample(9), slot: bad }, alice)).status, 400);
  }
  assert.equal((await app.call('GET', '/save?slot=9', undefined, alice)).status, 400);

  // Deleting one slot leaves the others alone.
  assert.equal((await app.call('DELETE', '/save?slot=2', undefined, alice)).status, 204);
  const after = (await app.call('GET', '/saves', undefined, alice)).data.saves;
  assert.equal(after[1], null);
  assert.equal(after[2].text, sample(3));

  // The migration moves a pre-slots save into slot 1, and running it twice adds nothing.
  const bob = (await signup(app, 'SlotBob', 'castle-keep-2')).data.token;
  const bobId = app.d1.db.prepare("SELECT id FROM accounts WHERE username_lower = 'slotbob'").get().id;
  app.d1.db.prepare('INSERT INTO saves (account_id, save_text, saved_at) VALUES (?, ?, ?)')
    .run(bobId, sample(7), '2026-11-30T12:00:00.000Z');
  const migration = `INSERT OR IGNORE INTO save_slots (account_id, slot, save_text, saved_at)
    SELECT account_id, 1, save_text, saved_at FROM saves`;
  app.d1.db.exec(migration);
  app.d1.db.exec(migration);
  const migrated = (await app.call('GET', '/saves', undefined, bob)).data.saves;
  assert.equal(migrated[0].text, sample(7));
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots WHERE account_id = ?').get(bobId).n, 1);

  // Deleting the account removes every slot.
  assert.equal((await app.call('DELETE', '/me', { password: 'castle-keep-2' }, bob)).status, 204);
  assert.equal(app.d1.db.prepare('SELECT COUNT(*) AS n FROM save_slots WHERE account_id = ?').get(bobId).n, 0);
});

test('achievement progress is private to its account, starts empty, and only grows', async () => {
  const app = await createApp();
  const alice = (await signup(app, 'AchAlice', 'castle-keep-1')).data.token;
  const bob = (await signup(app, 'AchBob', 'castle-keep-2')).data.token;

  assert.equal((await app.call('GET', '/progress')).status, 401);
  assert.equal((await app.call('PUT', '/progress', { progress: {} })).status, 401);
  assert.deepEqual((await app.call('GET', '/progress', undefined, alice)).data, { progress: { unlocked: {}, cosmetics: [], equipped: {} } });

  const first = await app.call('PUT', '/progress', {
    progress: { unlocked: { 'first-pickaxe': '2026-12-01T10:00:00.000Z' }, cosmetics: [] },
  }, alice);
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.data.progress.unlocked), ['first-pickaxe']);

  // A later send adds unlocks and keeps the earliest time for an unlock it sees twice.
  const second = await app.call('PUT', '/progress', {
    progress: { unlocked: { 'first-pickaxe': '2026-12-05T10:00:00.000Z', 'hot-feet': '2026-12-06T10:00:00.000Z' }, cosmetics: ['cowboy-hat'] },
  }, alice);
  assert.equal(second.data.progress.unlocked['first-pickaxe'], '2026-12-01T10:00:00.000Z');
  assert.equal(second.data.progress.unlocked['hot-feet'], '2026-12-06T10:00:00.000Z');
  assert.deepEqual(second.data.progress.cosmetics, ['cowboy-hat']);

  // A send with nothing new cannot take anything back.
  const empty = await app.call('PUT', '/progress', { progress: { unlocked: {}, cosmetics: [] } }, alice);
  assert.equal(Object.keys(empty.data.progress.unlocked).length, 2);
  assert.deepEqual(empty.data.progress.cosmetics, ['cowboy-hat']);

  // Bob sees none of Alice's progress.
  assert.deepEqual((await app.call('GET', '/progress', undefined, bob)).data.progress.unlocked, {});
});

test('only owned cosmetics can be worn, in the three fixed slots', async () => {
  const app = await createApp();
  const token = (await signup(app, 'WearMe', 'castle-keep-1')).data.token;
  assert.equal((await app.call('PUT', '/progress', { progress: { equipped: { head: 'cowboy-hat' } } }, token)).status, 400);
  assert.equal((await app.call('PUT', '/progress', { progress: { equipped: { hat: 'cowboy-hat' } } }, token)).status, 400);
  assert.equal((await app.call('PUT', '/progress', { progress: { cosmetics: ['Bad Id!'] } }, token)).status, 400);

  const worn = await app.call('PUT', '/progress', {
    progress: { cosmetics: ['cowboy-hat', 'mafia-shades'], equipped: { head: 'cowboy-hat', face: 'mafia-shades' } },
  }, token);
  assert.equal(worn.status, 200);
  assert.deepEqual(worn.data.progress.equipped, { head: 'cowboy-hat', face: 'mafia-shades' });

  // Taking a cosmetic off is allowed; wearing one the account lacks is not.
  const off = await app.call('PUT', '/progress', { progress: { equipped: { head: null } } }, token);
  assert.equal(off.data.progress.equipped.head, undefined);
  assert.equal(off.data.progress.equipped.face, 'mafia-shades');
  assert.equal((await app.call('PUT', '/progress', { progress: { equipped: { outfit: 'ghostbuster-uniform' } } }, token)).status, 400);
});

