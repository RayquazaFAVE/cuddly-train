-- Mining Simulator accounts — Cloudflare D1 schema.
-- Paste this whole file into the D1 console (server/README.md, step 4).

CREATE TABLE IF NOT EXISTS accounts (
  id              TEXT PRIMARY KEY,
  username        TEXT NOT NULL,
  username_lower  TEXT NOT NULL UNIQUE,
  salt            TEXT NOT NULL,
  hash            TEXT NOT NULL,
  iterations      INTEGER NOT NULL,
  created_at      TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

-- Cloud saves: one save slot per account (added with the Save and Exit feature).
CREATE TABLE IF NOT EXISTS saves (
  account_id  TEXT PRIMARY KEY,
  save_text   TEXT NOT NULL,
  saved_at    TEXT NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
