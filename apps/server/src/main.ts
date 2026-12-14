// Starts the MYTHOS server.
//   MYTHOS_DB           database file (default: ./mythos.db)
//   PORT / HOST         where to listen (default: 3000 on 127.0.0.1)
//   MYTHOS_INTERPRETER  "claude" for the live AI (needs `ant auth login` or ANTHROPIC_API_KEY), otherwise the offline mock
//   MYTHOS_SECURE_COOKIES=1 when served over HTTPS
import { ClaudeInterpreter, MockInterpreter } from "@mythos/interpreter";
import { buildApp } from "./app.js";
import { openDb } from "./db.js";

const db = openDb(process.env.MYTHOS_DB ?? "mythos.db");
const interpreter = process.env.MYTHOS_INTERPRETER === "claude" ? new ClaudeInterpreter() : new MockInterpreter();
const app = buildApp({ db, interpreter, logger: true, secureCookies: process.env.MYTHOS_SECURE_COOKIES === "1" });
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: process.env.HOST ?? "127.0.0.1" });
app.log.info(`Interpreter: ${interpreter.name}`);
