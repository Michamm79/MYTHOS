import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { backupDb, buildApp, openDb } from "../src/index.js";

describe("hosting", () => {
  it("delivers the web app next to the API", async () => {
    const web = mkdtempSync(join(tmpdir(), "mythos-web-"));
    writeFileSync(join(web, "index.html"), "<!doctype html><title>MYTHOS</title>");
    mkdirSync(join(web, "assets"));
    writeFileSync(join(web, "assets", "app-abc123.js"), "console.log(1)");
    const app = buildApp({ db: openDb(":memory:"), webRoot: web });

    const page = await app.inject("/");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("MYTHOS");
    expect(page.headers["cache-control"]).toBe("no-cache");
    const asset = await app.inject("/assets/app-abc123.js");
    expect(asset.headers["cache-control"]).toContain("immutable");

    expect((await app.inject("/api/config")).json()).toHaveProperty("interpreter");
    const missing = await app.inject("/api/nope");
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("not-found");
  });

  it("makes readable backups and keeps only the newest ones", () => {
    const dir = mkdtempSync(join(tmpdir(), "mythos-backup-"));
    const db = openDb(join(dir, "live.db"));
    db.exec("INSERT INTO users (id, username, password_hash, created_at) VALUES ('u1', 'kael', 'x', '2026-01-01')");
    const out = join(dir, "backups");
    for (let d = 1; d <= 4; d++) backupDb(db, out, 3, new Date(Date.UTC(2026, 0, d)));
    const files = readdirSync(out).sort();
    expect(files).toHaveLength(3);
    expect(files[0]).toContain("2026-01-02");
    const copy = new DatabaseSync(join(out, files[2]!));
    expect(copy.prepare("SELECT username FROM users").get()).toEqual({ username: "kael" });
  });
});
