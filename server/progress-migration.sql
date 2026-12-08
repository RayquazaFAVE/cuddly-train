-- Achievements and cosmetics for existing databases. Run this once in the D1
-- console (server/README.md). New databases get the column from schema.sql, so
-- do not run this on a database that was created from the current schema.sql.
ALTER TABLE accounts ADD COLUMN progress TEXT NOT NULL DEFAULT '{}';
