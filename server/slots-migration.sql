CREATE TABLE IF NOT EXISTS save_slots (account_id TEXT NOT NULL, slot INTEGER NOT NULL, save_text TEXT NOT NULL, saved_at TEXT NOT NULL, PRIMARY KEY (account_id, slot));
INSERT OR IGNORE INTO save_slots (account_id, slot, save_text, saved_at) SELECT account_id, 1, save_text, saved_at FROM saves;
