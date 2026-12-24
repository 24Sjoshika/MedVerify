import { local } from "./core";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { z } from "zod";
import { pg } from "./db";
const marker = Buffer.from("MVFILE01");
const key = () =>
  !pg
    ? Buffer.from(
        local("local-evidence", () => randomBytes(32).toString("hex")),
        "hex",
      )
    : Buffer.from(
        z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .parse(process.env.BLOB_KEY),
        "hex",
      );
export async function writeBlob(id: string, b: Buffer) {
  z.uuid().parse(id);
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([
    iv,
    cipher.update(b),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  if (!pg) {
    await mkdir("storage", { recursive: true });
    return writeFile("storage/" + id, Buffer.concat([marker, data]), {
      flag: "wx",
      mode: 0o600,
    });
  }
  await pg.privateBlob.create({ data: { id, data }, select: { id: true } });
}
export async function readBlob(id: string) {
  z.uuid().parse(id);
  const source = pg
    ? (await pg.privateBlob.findUniqueOrThrow({ where: { id } })).data
    : await readFile("storage/" + id);
  if (!pg && !Buffer.from(source.subarray(0, marker.length)).equals(marker))
    return Buffer.from(source);
  const data = pg ? source : source.subarray(marker.length);
  const cipher = createDecipheriv("aes-256-gcm", key(), data.slice(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(data.slice(-16));
  return Buffer.concat([cipher.update(data.slice(12, -16)), cipher.final()]);
}
export async function deleteBlob(id: string) {
  z.uuid().parse(id);
  if (!pg) return rm("storage/" + id, { force: true });
  await pg.privateBlob.deleteMany({ where: { id } });
}
