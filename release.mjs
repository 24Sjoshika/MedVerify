import { execFileSync, spawn } from "node:child_process";
import { PrismaClient } from "@medverify/online";
import { createPrivateKey } from "node:crypto";
import { existsSync } from "node:fs";
const e = process.env;
const failures = [];
for (const key of [
  "AUTH_SECRET",
  "CRON_SECRET",
  "BLOB_KEY",
  "BASE_URL",
  "AUTH_URL",
  "SIGNING_PRIVATE_KEY",
  "MEDVERIFY_POSTGRES_URL",
])
  if (!e[key]) failures.push(key);
if (
  e.AUTH_SECRET?.length < 32 ||
  e.CRON_SECRET?.length < 32 ||
  e.AUTH_SECRET === e.CRON_SECRET
)
  failures.push("separate high-entropy secrets");
if (!/^[a-f0-9]{64}$/.test(e.BLOB_KEY || ""))
  failures.push("32-byte evidence key");
if (
  e.OTP_MODE !== "live" ||
  !(
    (e.MV_GMAIL && e.MV_GMAIL_PASS) ||
    (e.RESEND_API_KEY && e.OTP_FROM && !e.OTP_FROM.includes("resend.dev"))
  )
)
  failures.push("live email sender");
if (!["manual", "authority"].includes(e.VERIFICATION_PROVIDER))
  failures.push("disable mock registry");
if (
  e.VERIFICATION_PROVIDER === "authority" &&
  (!e.AUTHORITY_URL?.startsWith("https://") ||
    !e.AUTHORITY_TOKEN ||
    !e.AUTHORITY_PUBLIC_KEY)
)
  failures.push("authority credentials");
try {
  const url = new URL(e.BASE_URL);
  if (
    url.origin !== e.BASE_URL ||
    url.protocol !== "https:" ||
    e.AUTH_URL !== url.origin
  )
    throw Error();
} catch {
  failures.push("matching HTTPS application origins");
}
try {
  const url = new URL(e.MEDVERIFY_POSTGRES_URL);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.searchParams.get("sslmode") !== "require" ||
    url.searchParams.get("sslaccept") !== "strict"
  )
    throw Error();
} catch {
  failures.push("TLS PostgreSQL");
}
try {
  if (
    createPrivateKey(e.SIGNING_PRIVATE_KEY.replaceAll("\\n", "\n"))
      .asymmetricKeyType !== "ed25519"
  )
    throw Error();
} catch {
  failures.push("Ed25519 signing key");
}
if (!existsSync(".next-release/BUILD_ID")) failures.push("production build");
if (failures.length) {
  console.error("Release blocked. Configure " + failures.join(", "));
  process.exit(1);
}
const db = new PrismaClient();
try {
  await db.user.count();
  await db.privateBlob.count();
  if (await db.user.count({ where: { email: { endsWith: "@example.com" } } }))
    throw Error();
  execFileSync(e.FACE_PYTHON || "python", ["vision/evaluate.py", "--test"], {
    timeout: 60000,
  });
  if (process.platform === "win32")
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "if(!(Get-MpComputerStatus).AntivirusEnabled){exit 1}",
      ],
      { timeout: 20000 },
    );
  else execFileSync("clamscan", ["--version"], { timeout: 10000 });
} catch {
  console.error(
    "Release blocked. Check database schema, seeded users, malware scanner and vision service.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
if (!process.exitCode) {
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      e.PORT || "3000",
    ],
    { stdio: "inherit" },
  );
  child.on("exit", (code) => (process.exitCode = code ?? 1));
}
