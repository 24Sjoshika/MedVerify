import {scanEvidence} from "../../../lib/screenFile";
import { readBlob } from "../../../lib/blob";
import { z } from "zod";
import { NextResponse } from "next/server";
import { requireRole } from "../../../lib/auth";
import { db, base, audit } from "../../../lib/db";
import { allow, sha } from "../../../lib/core";
import { binding } from "../../../lib/face";
import { evaluate } from "../../../lib/vision";

export async function POST(req: Request) {
  if (req.headers.get("origin") !== base())
    return new Response(null, { status: 403 });
  const user = await requireRole("ADMIN", "REVIEWER");
  if (!allow("issuer:" + user.id, 8))
    return new Response(null, { status: 429 });
  const size = Number(req.headers.get("content-length"));
  if (!size || size > 3250000)
    return new Response("Maximum image size is 3 MB.", { status: 413 });
  const go = (s: string) =>
    NextResponse.redirect(new URL("/admin" + s, base()), 303);
  let path = "";
  try {
    const f = await req.formData();
    const requestId = z.cuid().parse(f.get("requestId"));
    const { doctorId } = await db.verificationRequest.findFirstOrThrow({
      where: { id: requestId, status: "UNDER_REVIEW" },
    });
    path = "/" + doctorId;
    z.literal("on").parse(f.get("authorized"));
    const source = z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[a-zA-Z0-9 _-]+$/)
      .refine((s) => !/(?:\d[ -]?){12}/.test(s))
      .parse(f.get("source"));
    const image = z
      .file()
      .max(3145728)
      .mime(["image/jpeg", "image/png"])
      .parse(f.get("image"));
    const d = await db.doctor.findUniqueOrThrow({ where: { id: doctorId } });
    const docs = await db.document.findMany({ where: { doctorId } });
    const selfie = docs.find((x) => x.type === "SELFIE");
    const hash = sha(Buffer.from(await image.arrayBuffer()));
    if (!selfie || docs.some((x) => x.sha256 === hash)) throw Error();
    const ref = await readBlob(z.uuid().parse(selfie.storagePath));
    if (sha(ref) !== selfie.sha256) throw Error();
    if(selfie.scanStatus!=="CLEAN")await scanEvidence(ref,selfie.fileName.split(".").pop()||"");
    await scanEvidence(Buffer.from(await image.arrayBuffer()),image.type==="image/png"?"png":"jpg");
    const outcome = await evaluate([], [image], ref);
    if (!("issuerMatch" in outcome)) throw Error();
    const result = outcome.issuerMatch ? "PASS" : "FAIL";
    await db.$transaction(async (t) => {
      await t.verificationRequest.findFirstOrThrow({
        where: { id: requestId, status: "UNDER_REVIEW" },
      });
      if (
        await t.verificationCheck.count({
          where: { requestId, provider: "issuer-photo" },
        })
      )
        throw Error();
      await t.verificationCheck.create({
        data: {
          requestId,
          provider: "issuer-photo",
          checkType: "Independent portrait",
          result,
          checkedBy: user.id,
          detail: {
            binding: binding(d, docs),
            source,
            authorized: true,
            message: "Reviewer-supplied source · " + source,
          },
        },
      });
      await audit(t, user, "ISSUER_PHOTO_COMPARISON", doctorId, {
        requestId,
        result,
        source,
      });
    });
    return go(path);
  } catch {
    return go(path + "?portrait=1");
  }
}
