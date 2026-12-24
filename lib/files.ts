import { scanEvidence, rebuildEvidence } from "./screenFile";
import { createHmac } from "node:crypto";
import { local, sha } from "./core";
import { writeBlob } from "./blob";
import { randomUUID } from "node:crypto";
import { z } from "zod";
export const types = ["REGISTRATION_CERTIFICATE", "DEGREE", "GOV_ID", "SELFIE"];
export const ticket = (id: string, user: string, end: number) =>
  createHmac("sha256", process.env.FILE_TICKET_SECRET || local("files"))
    .update(JSON.stringify([id, user, end]))
    .digest("hex");
export function link(id: string, user: string) {
  const end = Date.now() + 300000;
  return "/api/files/" + id + "?end=" + end + "&sig=" + ticket(id, user, end);
}
export async function upload(input: unknown, type: string, doctorId: string) {
  const f = z
    .file()
    .min(8)
    .max(10485760)
    .mime(["image/png", "image/jpeg", "application/pdf"])
    .parse(input);
  let b: Buffer = Buffer.from(await f.arrayBuffer());
  const ext =
    f.type === "image/png" ? "png" : f.type === "image/jpeg" ? "jpg" : "pdf";
  if (
    !b
      .subarray(0, 8)
      .toString("hex")
      .startsWith(
        { png: "89504e470d0a1a0a", jpg: "ffd8ff", pdf: "255044462d" }[ext],
      ) ||
    /<(?:!doctype|html|script|svg)/i.test(b.toString("latin1")) ||
    (type === "SELFIE" && ext === "pdf")
  )
    throw Error("Invalid file");
  if (process.env.VERCEL) b = await rebuildEvidence(b, ext);
  const scanStatus = process.env.VERCEL
    ? "SANITIZED"
    : await scanEvidence(b, ext);
  const storagePath = randomUUID();
  await writeBlob(storagePath, b);
  return {
    doctorId,
    type,
    fileName: type + "." + ext,
    mime: f.type,
    size: b.length,
    sha256: sha(b),
    storagePath,
    scanStatus,
  };
}
