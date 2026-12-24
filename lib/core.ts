import {
  createHash,
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey,
  randomBytes,
} from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { CompactSign, compactVerify } from "jose";
export const sha = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export function local(
  name: string,
  make = () => randomBytes(40).toString("hex"),
) {
  mkdirSync(".keys", { recursive: true });
  const path = ".keys/" + name;
  try {
    return readFileSync(path, "utf8");
  } catch {
    try {
      writeFileSync(path, make(), { flag: "wx", mode: 0o600 });
    } catch {}
    return readFileSync(path, "utf8");
  }
}
const key = () =>
  createPrivateKey(
    process.env.SIGNING_PRIVATE_KEY?.replaceAll("\\n", "\n") ||
      local("ed.pem", () =>
        generateKeyPairSync("ed25519")
          .privateKey.export({ format: "pem", type: "pkcs8" })
          .toString(),
      ),
  );
export const pub = () => createPublicKey(key());
export const sign = (data: unknown) =>
  new CompactSign(Buffer.from(JSON.stringify(data)))
    .setProtectedHeader({ alg: "EdDSA" })
    .sign(key());
export async function valid(token: string, data: unknown) {
  try {
    return (
      canonical(
        JSON.parse(
          Buffer.from(
            (await compactVerify(token, pub(), { algorithms: ["EdDSA"] }))
              .payload,
          ).toString(),
        ),
      ) === canonical(data)
    );
  } catch {
    return false;
  }
}
export function canonical(x: unknown): string {
  return JSON.stringify(x, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
}
export function digest(entry: { prevHash: string }) {
  return sha(entry.prevHash + canonical(entry));
}
export function intact(
  rows: { id: string; prevHash: string; hash: string; seq: number }[],
) {
  let last = "";
  return rows.every(
    ({ id, hash, ...entry }, i) =>
      Boolean(id) &&
      entry.seq === i + 1 &&
      entry.prevHash === last &&
      (last = digest(entry)) === hash,
  );
}
export const staff = (role: string) => ["ADMIN", "REVIEWER"].includes(role);
export const access = (role: string, id: string, owner: string) =>
  staff(role) || (role === "DOCTOR" && id === owner);
export function live(
  status: string,
  doctor: string,
  expires: Date,
  ok: boolean,
) {
  return status === "REVOKED"
    ? "REVOKED"
    : doctor !== "VERIFIED"
      ? doctor
      : !ok
        ? "INVALID"
        : expires <= new Date()
          ? "EXPIRED"
          : "VERIFIED";
}
const buckets = new Map<string, { time: number; n: number }>();
export function allow(key: string, max = 10) {
  const time = Date.now(),
    b = buckets.get(key) ?? { time, n: max };
  const n = Math.min(max, b.n + ((time - b.time) * max) / 60000);
  if (buckets.size > 10000)
    for (const [k, v] of buckets) if (time - v.time > 60000) buckets.delete(k);
  buckets.set(key, { time, n: n >= 1 ? n - 1 : n });
  return n >= 1;
}
