import { scanEvidence } from "../../../lib/screenFile";
import { claims, comparePages } from "../../../lib/verification/screen";

import { current } from "../../../lib/auth";
import { db, base } from "../../../lib/db";
import { readBlob } from "../../../lib/blob";
import { allow, sha } from "../../../lib/core";
import { z } from "zod";
const reply = (message: string) =>
  Response.json({ message }, { headers: { "Cache-Control": "no-store" } });
export async function POST(req: Request) {
  if (req.headers.get("origin") !== base())
    return new Response(null, { status: 403 });
  const u = await current();
  if (u?.role !== "DOCTOR" || !allow("ocr:" + u.id, 8))
    return reply("Sign in or wait a minute before trying again.");
  try {
    const id = z.cuid().parse(new URL(req.url).searchParams.get("id"));
    const d = await db.doctor.findUniqueOrThrow({ where: { userId: u.id } });
    const where = { doctorId: d.id };
    const f = await db.document.findFirstOrThrow({
      where: {
        ...where,
        id,
        type: { in: ["GOV_ID", "DEGREE", "REGISTRATION_CERTIFICATE"] },
      },
    });
    const b = await readBlob(f.storagePath);
    if (sha(b) !== f.sha256)
      return reply("File integrity check failed. Replace this file.");
    if ((f.scanStatus!=="CLEAN" && !(process.env.VERCEL && f.scanStatus==="SANITIZED"))) {
      try {
        await scanEvidence(b, f.fileName.split(".").pop() || "");
      } catch {
        return reply("File screening failed. Replace this upload.");
      }
    }
    const snapshot = await claims(db, d.id);
    if (!snapshot.docs.some((x) => x.id === id && x.sha256 === f.sha256))
      return reply("File changed. Please retry.");
    const row = await comparePages(b, f, snapshot);
    return reply(row.detail.message);
  } catch {
    return reply("Document unavailable. Check the file and try again.");
  }
}
