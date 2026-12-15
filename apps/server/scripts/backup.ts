// Makes a backup copy of the MYTHOS database now: `pnpm backup`. Safe while the server is running.
import { resolve } from "node:path";
import { backupDb, openDb } from "../src/db.js";

const file = backupDb(openDb(process.env.MYTHOS_DB ?? "mythos.db"), process.env.MYTHOS_BACKUPS ?? "backups");
console.log(`Backed up to ${resolve(file)}`);
