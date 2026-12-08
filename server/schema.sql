-- Mining Simulator accounts - Cloudflare D1 schema.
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
  locked_until    TEXT,
  progress        TEXT NOT NULL DEFAULT '{}'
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

-- Three save slots per account. Existing single saves move into slot 1 (the
-- INSERT is safe to run twice: OR IGNORE skips slots that already exist).
CREATE TABLE IF NOT EXISTS save_slots (
  account_id  TEXT NOT NULL,
  slot        INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 3),
  save_text   TEXT NOT NULL,
  saved_at    TEXT NOT NULL,
  PRIMARY KEY (account_id, slot),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO save_slots (account_id, slot, save_text, saved_at)
  SELECT account_id, 1, save_text, saved_at FROM saves;
