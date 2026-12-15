// Starts the MYTHOS server.
//   pnpm start          builds the app and serves it on your Wi-Fi (phones open the address it prints)
//   pnpm server         API only, on this computer (for development with `pnpm web`)
//
//   MYTHOS_DB           database file (default: ./mythos.db)
//   MYTHOS_BACKUPS      backup folder (default: ./backups); a copy is made at start and every 24 hours, newest 14 kept
//   PORT / HOST         where to listen (default: 3000; 127.0.0.1, or every network with --lan)
//   MYTHOS_INTERPRETER  "claude" for the live AI (billed; needs `ant auth login` or ANTHROPIC_API_KEY),
//                       otherwise the free offline helper
//   MYTHOS_SECURE_COOKIES=1 when served over HTTPS
import { networkInterfaces } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ClaudeInterpreter, MockInterpreter } from "@mythos/interpreter";
import { buildApp } from "./app.js";
import { backupDb, openDb } from "./db.js";

const lan = process.argv.includes("--lan");
const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "../../web/dist");
const dbPath = process.env.MYTHOS_DB ?? "mythos.db";
const backups = process.env.MYTHOS_BACKUPS ?? "backups";

const db = openDb(dbPath);
const interpreter = process.env.MYTHOS_INTERPRETER === "claude" ? new ClaudeInterpreter() : new MockInterpreter();
const app = buildApp({ db, interpreter, webRoot, logger: !lan, secureCookies: process.env.MYTHOS_SECURE_COOKIES === "1" });
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? (lan ? "0.0.0.0" : "127.0.0.1");

const backup = () => {
  try {
    backupDb(db, backups);
  } catch (e) {
    console.error(`Backup failed: ${(e as Error).message}`);
  }
};
backup();
setInterval(backup, 24 * 60 * 60 * 1000).unref();

await app.listen({ port, host });

const addresses = host === "0.0.0.0"
  ? Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n!.address)
  : [host];
console.log(`
  MYTHOS is running.
  On this computer:  http://localhost:${port}
${lan ? addresses.map((a) => `  On phones (same Wi-Fi):  http://${a}:${port}`).join("\n") : "  (Only this computer can reach it. Use `pnpm start` to open it to your Wi-Fi.)"}
  Abilities are proposed by: ${interpreter.name}
  Data: ${resolve(dbPath)}   Backups: ${resolve(backups)}
  Leave this window open while you play. Press Ctrl+C to stop.
`);
