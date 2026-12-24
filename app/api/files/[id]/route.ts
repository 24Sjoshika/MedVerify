import { scanEvidence } from "../../../../lib/screenFile";
import { current } from "../../../../lib/auth";
import { access, sha } from "../../../../lib/core";
import { audit, db } from "../../../../lib/db";
import { ticket } from "../../../../lib/files";
import { readBlob } from "../../../../lib/blob";
import { z } from "zod";
export async function GET(
  req: Request,
  c: { params: Promise<{ id: string }> },
) {
  const u = await current(),
    q = new URL(req.url).searchParams,
    end = Number(q.get("end")),
    id = z.cuid().safeParse((await c.params).id);
  const deny = () => new Response(null, { status: 403 });
  if (
    !u ||
    !id.success ||
    !(end > Date.now()) ||
    ticket(id.data, u.id, end) !== q.get("sig")
  )
    return deny();
  const f = await db.document.findUnique({ where: { id: id.data } });
  if (!f) return deny();
  const d = await db.doctor.findUniqueOrThrow({ where: { id: f.doctorId } });
  if (!access(u.role, u.id, d.userId)) return deny();
  const b = await readBlob(z.uuid().parse(f.storagePath));
  if (sha(b) !== f.sha256) return deny();
    if((f.scanStatus!=="CLEAN" && !(process.env.VERCEL && f.scanStatus==="SANITIZED"))){try{await scanEvidence(b,f.fileName.split(".").pop()||"")}catch{return deny()}}
  await db.$transaction((t) => audit(t, u, "DOWNLOAD", f.id, {}, "Document"));
  return new Response(new Uint8Array(b), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": 'attachment; filename="' + f.fileName + '"',
      "Cache-Control": "private, no-store",
    },
  });
}
