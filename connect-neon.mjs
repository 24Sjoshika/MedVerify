import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PrismaClient, Prisma } from "@medverify/online";
import { parse } from "dotenv";
const origin = "http://127.0.0.1:5587";
const token = randomBytes(24).toString("hex");
async function connect(value) {
  const match = value
    .trim()
    .match(/^(?:psql\s+)?['"]?(postgres(?:ql)?:\/\/[^\s'"]+)['"]?$/);
  if (!match)
    return "Paste the PostgreSQL connection string from Connect in Neon.";
  const u = new URL(match[1]);
  if (
    !/^[a-z0-9.-]+\.neon\.tech$/.test(u.hostname) ||
    !u.username ||
    !u.password ||
    !/^\/[\w-]+$/.test(u.pathname) ||
    (u.port && u.port !== "5432")
  )
    return "Check the Neon endpoint, username, password and database.";
  u.search = "?sslmode=require&sslaccept=strict&connect_timeout=12";
  u.hash = "";
  const db = new PrismaClient({ datasourceUrl: u.href });
  try {
    const rows = await db.$queryRawUnsafe(
      "SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public'",
    );
    const tables = Object.values(Prisma.ModelName);
    if (
      rows.some((x) => !tables.includes(x.tablename)) ||
      (rows.length && rows.length !== tables.length)
    )
      return "Unexpected database schema. No changes made.";
    if (rows.length) {
      for (const name of tables)
        if (await db[name[0].toLowerCase() + name.slice(1)].count())
          return "Database contains records. No changes made.";
    } else {
      await promisify(execFile)(
        process.execPath,
        [
          "node_modules/prisma/build/index.js",
          "db",
          "push",
          "--skip-generate",
          "--schema",
          "prisma/online.prisma",
        ],
        {
          env: { ...process.env, MEDVERIFY_POSTGRES_URL: u.href },
          timeout: 65000,
          windowsHide: true,
        },
      );
    }
    if ((await db.user.count()) !== 0) throw Error();
    const env = parse(await readFile(".env.neon", "utf8").catch(() => ""));
    const data = {
      MEDVERIFY_POSTGRES_URL: u.href,
      BASE_URL: "http://127.0.0.1:3011",
      AUTH_URL: "http://127.0.0.1:3011",
      AUTH_SECRET: env.AUTH_SECRET || randomBytes(48).toString("hex"),
      BLOB_KEY: env.BLOB_KEY || randomBytes(32).toString("hex"),
      VERIFICATION_PROVIDER: "manual",
    };
    const tmp = ".env.neon." + randomBytes(10).toString("hex");
    await writeFile(
      tmp,
      Object.entries(data)
        .map(([k, v]) => k + "=" + JSON.stringify(v))
        .join("\n") + "\n",
      { mode: 0o600, flag: "wx" },
    );
    await rename(tmp, ".env.neon");
    return "Connected to an empty Neon database. No local accounts or files were copied.";
  } finally {
    await db.$disconnect();
  }
}
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (req.headers.host !== "127.0.0.1:5587" || req.url !== "/") {
    res.writeHead(403);
    return res.end();
  }
  const page = (msg) =>
    res.end(
      '<main style="margin:10vh auto;max-width:580px;color:#103c37;font:18px/1.6 system-ui"><strong>MedVerify · Local setup</strong><h1>Connect Neon</h1>' +
        msg +
        "</main>",
    );
  if (req.method === "GET")
    return page(
      '<p>Use an empty MedVerify database. Existing local registrations stay on this computer.</p><form method="post" autocomplete="off"><input type="hidden" name="token" value="' +
        token +
        '"><label>Neon connection string<input style="display:block;width:100%;padding:14px" name="url" type="password" required maxlength="1500" autocomplete="new-password"></label><button style="margin-block:20px;padding:14px;background:#08675b;color:white;border:0">Check and connect</button></form>',
    );
  if (
    req.method !== "POST" ||
    req.headers.origin !== origin ||
    busy ||
    !(Number(req.headers["content-length"]) <= 6000)
  ) {
    res.writeHead(403);
    return res.end();
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const form = new URLSearchParams(body);
  if (form.get("token") !== token || busy) {
    res.writeHead(403);
    return res.end();
  }
  busy = true;
  try {
    const status = await connect(form.get("url") || "");
    page(status);
    console.log(status);
    if (status.startsWith("Connected")) server.close();
  } catch {
    page(
      "Connection could not be verified. Check the database credentials and network access.",
    );
  } finally {
    busy = false;
  }
});
server.listen(5587, "127.0.0.1", () => console.log(origin));
setTimeout(() => server.close(), 900000).unref();
