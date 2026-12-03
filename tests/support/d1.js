// Shared test doubles: an in-memory D1 for the Worker, built on Node's own
// SQLite so the real schema and real SQL run in tests.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const schemaPath = path.join(__dirname, '..', '..', 'server', 'schema.sql');

function createD1() {
  const fs = require('node:fs');
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
  const prepare = (sql) => {
    let values = [];
    const statement = {
      bind(...args) { values = args; return statement; },
      async first(column) {
        const row = db.prepare(sql).get(...values);
        if (!row) return null;
        return column ? row[column] : { ...row };
      },
      async all() {
        return { results: db.prepare(sql).all(...values).map((row) => ({ ...row })) };
      },
      async run() {
        const info = db.prepare(sql).run(...values);
        return { success: true, meta: { changes: info.changes } };
      },
    };
    return statement;
  };
  return { prepare, db };
}

let workerPromise = null;
function getWorker() {
  if (!workerPromise) {
    const file = pathToFileURL(path.join(__dirname, '..', '..', 'server', 'worker.mjs')).href;
    workerPromise = import(file);
  }
  return workerPromise;
}

// A fetch() that runs the real Worker in-process, so client and server are
// exercised together without any network.
function createCloudFetch(env, ip = '203.0.113.10') {
  return async (url, options = {}) => {
    const { route } = await getWorker();
    const request = new Request(url, {
      method: options.method || 'GET',
      headers: { ...(options.headers || {}), 'cf-connecting-ip': ip },
      body: options.body,
    });
    return route(request, env);
  };
}

module.exports = { createD1, createCloudFetch };
