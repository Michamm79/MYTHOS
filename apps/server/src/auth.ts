// Accounts and sign-in: username + password (scrypt-hashed), and a random session token kept in an
// http-only cookie. Only the token's hash is stored, so a leaked database doesn't leak sessions.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.js";

export const SESSION_COOKIE = "mythos_session";
const SESSION_DAYS = 30;

export interface User {
  id: string;
  username: string;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = scryptSync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function createUser(db: Db, username: string, password: string, now: Date): User | null {
  const exists = db.prepare("SELECT 1 FROM users WHERE username = ?").get(username);
  if (exists) return null;
  const user = { id: randomUUID(), username };
  db.prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)")
    .run(user.id, username, hashPassword(password), now.toISOString());
  return user;
}

export function checkLogin(db: Db, username: string, password: string): User | null {
  const row = db.prepare("SELECT id, username, password_hash FROM users WHERE username = ?").get(username) as
    | { id: string; username: string; password_hash: string }
    | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return { id: row.id, username: row.username };
}

/** Starts a session; returns the token to put in the cookie. */
export function startSession(db: Db, userId: string, now: Date): { token: string; expires: Date } {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(token), userId, expires.toISOString());
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now.toISOString());
  return { token, expires };
}

export function userForSession(db: Db, token: string | undefined, now: Date): User | null {
  if (!token) return null;
  const row = db.prepare(
    "SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
  ).get(sha256(token), now.toISOString()) as User | undefined;
  return row ? { id: row.id, username: row.username } : null;
}

export function endSession(db: Db, token: string | undefined): void {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}
