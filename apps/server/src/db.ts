// SQLite storage (Node's built-in driver). Characters and their live state are stored as JSON
// documents validated by the shared schemas; everything relational (users, campaigns, roles) is in tables.
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     username TEXT NOT NULL UNIQUE COLLATE NOCASE,
     password_hash TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TEXT NOT NULL
   );
   CREATE TABLE campaigns (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     join_code TEXT NOT NULL UNIQUE,
     -- null means the built-in rules; the DM rules editor stores a full copy here.
     ruleset_json TEXT,
     created_at TEXT NOT NULL
   );
   CREATE TABLE members (
     campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('dm', 'player')),
     PRIMARY KEY (campaign_id, user_id)
   );
   -- Affinities proposed by players or added by the DM, on top of the campaign's rules.
   CREATE TABLE campaign_affinities (
     campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
     id TEXT NOT NULL,
     data_json TEXT NOT NULL,
     PRIMARY KEY (campaign_id, id)
   );
   CREATE TABLE characters (
     id TEXT PRIMARY KEY,
     campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
     owner_id TEXT NOT NULL REFERENCES users(id),
     data_json TEXT NOT NULL,
     state_json TEXT NOT NULL,
     version INTEGER NOT NULL DEFAULT 1,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX characters_by_campaign ON characters(campaign_id);
   -- A running log of what happened to each character (actions, reviews, evolutions).
   CREATE TABLE history (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
     character_id TEXT,
     user_id TEXT,
     kind TEXT NOT NULL,
     message TEXT NOT NULL,
     at TEXT NOT NULL
   );
   CREATE INDEX history_by_character ON history(character_id, id);`,
  // Changes that couldn't be saved because someone else saved first, kept so nothing is lost.
  `CREATE TABLE conflict_drafts (
     id TEXT PRIMARY KEY,
     character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL CHECK (kind IN ('character', 'ability')),
     payload_json TEXT NOT NULL,
     base_version INTEGER NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX conflict_drafts_by_character ON conflict_drafts(character_id, user_id);`,
];

export type Db = DatabaseSync;

/** Opens (or creates) the database and brings its tables up to date. Use ":memory:" for tests. */
export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return db;
}

/** Runs `fn` in a transaction. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Writes a consistent copy of the database into `dir` (safe while the server runs) and keeps the newest `keep`.
 * Returns the new file's path.
 */
export function backupDb(db: Db, dir: string, keep = 14, at: Date = new Date()): string {
  mkdirSync(dir, { recursive: true });
  const stamp = at.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const file = join(dir, `mythos-${stamp}.db`);
  if (!existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = readdirSync(dir).filter((f) => /^mythos-.*\.db$/.test(f)).sort().slice(0, -keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}
