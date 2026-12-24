import { current } from "../../../lib/auth";
import { db, base, audit } from "../../../lib/db";
import { upload } from "../../../lib/files";
import { deleteBlob } from "../../../lib/blob";
import { createHmac } from "node:crypto";
import { allow, local, sha } from "../../../lib/core";
import { metadata } from "../../../lib/face";
import { evaluate } from "../../../lib/vision";
import { rebuildEvidence, scanEvidence, EvidenceError } from "../../../lib/screenFile";
import { z } from "zod";
const fail = (error: string, status = 422) =>
  Response.json({ error }, { status });
export async function POST(req: Request) {
  if (req.headers.get("origin") !== base())
    return fail("Refresh this page and try again.", 403);
  const u = await current();
  if (u?.role !== "DOCTOR")
    return fail("Sign in again to replace your selfie.", 403);
  const size = Number(req.headers.get("content-length"));
  if (!size || size > 2600000)
    return fail("Retake both views at a lower resolution.", 413);
  if (!allow("selfie:" + u.id, 16))
    return fail("Wait one minute before trying again.", 429);
  const d = await db.doctor.findUnique({ where: { userId: u.id } });
  if (!d || d.status !== "PENDING")
    return fail("Only a draft application can be changed.", 409);
  const where = { doctorId: d.id, type: "SELFIE" };
  const previous = await db.document.findFirst({ where });
  let pending: string | undefined;
  try {
    const form = await req.formData();
    if (form.get("consent") !== "yes")
      return fail("Confirm camera consent first.", 400);
    const stage = z.enum(["face", "eyes"]).parse(form.get("stage"));
    const frame = z.file().mime("image/jpeg").min(8).max(1250000);
    const f = frame.parse(form.get("face"));
    const face = Buffer.from(await f.arrayBuffer());
    const eyes = stage === "eyes" ? frame.parse(form.get("eyes")) : null;
    const tokenFor = (expiry: number) =>
      createHmac("sha256", process.env.AUTH_SECRET || local("camera-pair"))
        .update(
          JSON.stringify([d.id, d.updatedAt.toISOString(), sha(face), expiry]),
        )
        .digest("hex");
    if (eyes) {
      const expiry = Number(form.get("expiry"));
      if (
        !Number.isSafeInteger(expiry) ||
        expiry < Date.now() ||
        form.get("proof") !== tokenFor(expiry)
      )
        return fail(
          "Face check expired or changed. Select Retake face to restart.",
          409,
        );
    }
    let reference: Buffer = face;
    let view = eyes;
    if (process.env.VERCEL) {
      reference = await rebuildEvidence(face, "jpg");
      if (eyes) {
        const pixels = await rebuildEvidence(Buffer.from(await eyes.arrayBuffer()), "jpg");
        view = new File([new Uint8Array(pixels)], "eyes.jpg", { type: "image/jpeg" });
      }
    } else {
      await scanEvidence(eyes ? Buffer.from(await eyes.arrayBuffer()) : face, "jpg");
    }
    const data = eyes ? await upload(f, "SELFIE", d.id) : null;
    pending = data?.storagePath;
    const result = await evaluate(
      [eyes ? "guideEyes" : "guideFace"],
      view ? [view] : [],
      reference,
    );
    if ("error" in result)
      return fail(
        result.error.replace(/^Selfie: (.)/, (_, letter) =>
          letter.toUpperCase(),
        ),
      );
    if (!("referenceReady" in result))
      return fail("Selfie screening unavailable. Try again.");
    if (!data) {
      const expiry = Date.now() + 300000;
      return Response.json({ ready: true, expiry, proof: tokenFor(expiry) });
    }
    const draft = metadata(d.draft);
    draft.cameraReference = data.sha256;
    delete draft.face;
    delete draft.challenge;
    const saved = await db.$transaction(async (t) => {
      await t.doctor.update({
        where: {
          id: d.id,
          userId: u.id,
          status: "PENDING",
          updatedAt: d.updatedAt,
        },
        data: { draft },
      });
      const removed = await t.document.deleteMany({
        where: { ...where, id: previous?.id ?? "missing" },
      });
      if (
        removed.count !== Number(!!previous) ||
        (await t.document.count({ where }))
      )
        throw Error("Changed");
      const savedDoc = await t.document.create({ data });
      await audit(t, u, "CAMERA_REFERENCE_SAVED", d.id, {
        consent: true,
        eyeAlignment: true,
      });
      return savedDoc.id;
    });
    pending = undefined;
    if (previous)
      await deleteBlob(previous.storagePath).catch(() =>
        console.warn("Previous selfie cleanup pending"),
      );
    return Response.json({ saved: true, id: saved });
  } catch (e) {
    if (e instanceof EvidenceError)
      return fail("File screening failed. Retake the camera photo.");
    if (e instanceof z.ZodError)
      return fail("Start the camera and capture both views.");
    return fail("Could not save the selfie. Refresh and try again.", 409);
  } finally {
    if (pending)
      await deleteBlob(pending).catch(() =>
        console.warn("Selfie cleanup pending"),
      );
  }
}
