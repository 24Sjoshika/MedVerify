import { scanEvidence } from "../../../lib/screenFile";
import { upload } from "../../../lib/files";
import { deleteBlob, readBlob } from "../../../lib/blob";
import { z } from "zod";
import { current } from "../../../lib/auth";
import { db, base, audit } from "../../../lib/db";
import { allow, sha } from "../../../lib/core";
import {
  binding,
  createChallenge,
  metadata,
  validChallenge,
  faceSummary,
  clearSignals,
  currentFace,
} from "../../../lib/face";
import { evaluate } from "../../../lib/vision";
export const runtime = "nodejs";
const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(req: Request) {
  if (req.headers.get("origin") !== base())
    return reply({ error: "Invalid origin" }, 403);
  const user = await current();
  if (!user || user.role !== "DOCTOR")
    return reply({ error: "Doctor sign-in required." }, 403);
  const size = Number(req.headers.get("content-length"));
  if (!size || size > 5500000)
    return reply({ error: "Use a smaller capture." }, 413);
  if (!allow("face:" + user.id, 12))
    return reply({ error: "Wait a minute before trying again." }, 429);
  try {
    const form = await req.formData();
    const op = z
      .enum(["start", "finish", "clear", "pose", "attach"])
      .parse(form.get("op"));
    const where = { userId: user.id };
    const d = await db.doctor.findUniqueOrThrow({ where });
    const review =
      d.status === "UNDER_REVIEW"
        ? await db.verificationRequest.findFirst({
            where: { doctorId: d.id, status: "UNDER_REVIEW" },
            orderBy: { submittedAt: "desc" },
          })
        : null;
    const prior = review
      ? await db.verificationCheck.findFirst({
          where: { requestId: review.id, provider: "local-vision" },
          orderBy: { checkedAt: "desc" },
        })
      : null;
    if (
      d.status !== "PENDING" &&
      (!review || prior?.result !== "MANUAL_REVIEW")
    )
      return reply(
        { error: "Only editable applications can run this check." },
        409,
      );
    const prev = metadata(d.draft);
    const save = async (draft: typeof prev, action: string) => {
      await db.$transaction(async (t) => {
        await t.doctor.update({
          where: { id: d.id, status: d.status, updatedAt: d.updatedAt },
          data: { draft },
        });
        await audit(t, user, action, d.id);
      });
    };
    if (op === "clear") {
      delete prev.face;
      delete prev.challenge;
      await save(prev, "FACE_CLEAR");
      return reply({ cleared: true });
    }
    if (form.get("consent") !== "yes")
      return reply({ error: "Consent is required." }, 400);
    const docs = await db.document.findMany({ where: { doctorId: d.id } });
    const ref = docs.find((x) => x.type === "SELFIE");
    if (
      !ref &&
      (review ||
        !["REGISTRATION_CERTIFICATE", "DEGREE", "GOV_ID"].every((type) =>
          docs.some((doc) => doc.type === type),
        ))
    )
      return reply(
        { error: "Complete the three documents in Step 4 first." },
        400,
      );
    if (ref && !review && prev.cameraReference !== ref.sha256)
      return reply(
        {
          error:
            "Your saved selfie needs a new camera capture. Capture your face first, then align both eyes.",
        },
        422,
      );
    const baseKey = binding(d, docs);
    const key = review ? baseKey + ":" + review.id : baseKey;
    if (op === "attach") {
      const screen = currentFace(prev, key);
      if (!review || !screen || !clearSignals(screen.signals))
        return reply({ error: "A fresh passing retest is required." }, 409);
      delete prev.face;
      await db.$transaction(async (t) => {
        await t.doctor.update({
          where: { id: d.id, status: "UNDER_REVIEW", updatedAt: d.updatedAt },
          data: { draft: prev },
        });
        await t.verificationRequest.findFirstOrThrow({
          where: { id: review.id, status: "UNDER_REVIEW", doctorId: d.id },
        });
        await t.verificationCheck.create({
          data: {
            requestId: review.id,
            provider: "local-vision",
            checkType: "Face comparison",
            checkedBy: "local-vision",
            result: "PASS",
            detail: {
              message: faceSummary(screen.signals),
              signals: screen.signals,
              consent: true,
              binding: baseKey,
            },
          },
        });
        await audit(t, user, "FACE_RETEST_ATTACHED", d.id, {
          requestId: review.id,
        });
      });
      return reply({ attached: true });
    }
    let bytes: Buffer | undefined;
    if (ref) {
      bytes = await readBlob(z.uuid().parse(ref.storagePath));
      if (sha(bytes) !== ref.sha256)
        return reply({ error: "Replace the saved selfie." }, 409);
      if ((ref.scanStatus!=="CLEAN" && !(process.env.VERCEL && ref.scanStatus==="SANITIZED"))) {
        try {
          await scanEvidence(bytes, ref.fileName.split(".").pop() || "");
        } catch {
          return reply(
            { error: "File screening failed. Replace your selfie." },
            409,
          );
        }
      }
    }
    if (op === "start") {
      if (bytes) {
        const check = await evaluate([], [], bytes);
        if ("error" in check)
          return reply(
            {
              error:
                "Saved selfie — " +
                check.error.replace(/^Selfie: (.)/, (_, letter) =>
                  letter.toUpperCase(),
                ),
            },
            422,
          );
        if (!("referenceReady" in check)) throw Error();
      }
      const challenge = createChallenge(key);
      delete prev.face;
      await save({ ...prev, challenge }, "FACE_CONSENT");
      return reply({
        token: challenge.token,
        poses: challenge.poses,
      });
    }
    const step = op === "pose";
    const frames = z
      .array(z.file().mime("image/jpeg").max(1000000))
      .min(2)
      .max(8)
      .parse(form.getAll("frame"));
    const plan = validChallenge(
      prev.challenge,
      z.uuid().parse(form.get("token")),
      key,
      step,
    );
    if (!plan)
      return reply(
        { error: "Capture expired or the application changed. Start again." },
        409,
      );
    const hashes = await Promise.all(
      frames.map(async (f) => sha(Buffer.from(await f.arrayBuffer()))),
    );
    const accepted = plan.approved;
    if (step) {
      const index = accepted.length / 2;
      if (
        index >= plan.poses.length ||
        Number(form.get("index")) !== index ||
        frames.length !== (index ? 4 : 2) ||
        (index && hashes.slice(0, 2).some((h, i) => h !== accepted[i]))
      )
        return reply({ error: "Step changed. Restart the camera." }, 409);
      const pair = hashes.slice(-2);
      if (pair[0] === pair[1] || pair.some((h) => accepted.includes(h)))
        return reply(
          { error: "Repeated frames. Check the camera and retry." },
          422,
        );
      if (!bytes && index !== 0)
        return reply({ error: "Restart the camera check." }, 409);
      const checked = await evaluate(
        [plan.poses[index]],
        frames,
        bytes ?? Buffer.from(await frames[1].arrayBuffer()),
      );
      if ("error" in checked) return reply(checked, 422);
      if (!("accepted" in checked) || !checked.accepted) throw Error();
      if (!ref) {
        const data = await upload(frames[1], "SELFIE", d.id);
        try {
          await db.$transaction(async (t) => {
            const saved = await t.document.create({ data });
            const nextKey = binding(d, [...docs, saved]);
            await t.doctor.update({
              where: { id: d.id, status: "PENDING", updatedAt: d.updatedAt },
              data: {
                draft: {
                  ...prev,
                  cameraReference: saved.sha256,
                  challenge: { ...plan, binding: nextKey, approved: pair },
                },
              },
            });
            await audit(t, user, "CAMERA_REFERENCE_SAVED", d.id, {
              consent: true,
            });
          });
        } catch (error) {
          await deleteBlob(data.storagePath);
          throw error;
        }
        return reply(checked);
      }
      await db.doctor.update({
        where: { id: d.id, status: d.status, updatedAt: d.updatedAt },
        data: {
          draft: {
            ...prev,
            challenge: { ...plan, approved: [...accepted, ...pair] },
          },
        },
      });
      return reply(checked);
    }
    if (
      !bytes ||
      accepted.length !== 2 * plan.poses.length ||
      hashes.length !== accepted.length ||
      hashes.some((h, i) => h !== accepted[i])
    )
      return reply({ error: "Complete each guided pose first." }, 409);
    delete prev.challenge;
    const claimed = await db.doctor.update({
      where: { id: d.id, status: d.status, updatedAt: d.updatedAt },
      data: { draft: prev },
    });
    const result = await evaluate(plan.poses, frames, bytes);
    if (
      "referenceReady" in result ||
      "accepted" in result ||
      "issuerMatch" in result
    )
      throw Error();
    if ("error" in result) return reply(result, 422);
    const { missing, flagged, ...checks } = result;
    if (checks.synthetic !== (flagged.length === 0)) throw Error();
    if (checks.movement !== (missing.length === 0)) throw Error();
    const face = {
      version: 3,
      flagged,
      missing,
      at: Date.now(),
      signals: checks,
      binding: key,
      consent: true,
    };
    const passed = clearSignals(checks);
    const attached = Boolean(review && passed);
    const failedAttempts = passed
      ? 0
      : Math.min(
          2,
          (prev.attemptKey === key && typeof prev.failedAttempts === "number"
            ? prev.failedAttempts
            : 0) + 1,
        );
    await db.$transaction(async (t) => {
      await t.doctor.update({
        where: { id: d.id, status: d.status, updatedAt: claimed.updatedAt },
        data: {
          draft: attached
            ? prev
            : { ...prev, face, attemptKey: key, failedAttempts },
        },
      });
      if (review && passed) {
        await t.verificationRequest.findFirstOrThrow({
          where: { id: review.id, status: "UNDER_REVIEW", doctorId: d.id },
        });
        await t.verificationCheck.create({
          data: {
            requestId: review.id,
            provider: "local-vision",
            checkType: "Face comparison",
            checkedBy: "local-vision",
            result: "PASS",
            detail: {
              message: faceSummary(checks),
              signals: checks,
              consent: true,
              binding: baseKey,
            },
          },
        });
        await audit(t, user, "FACE_RETEST_ATTACHED", d.id, {
          requestId: review.id,
        });
      }
      await audit(t, user, "FACE_SCREEN", d.id, { clear: passed });
    });
    return reply({
      signals: checks,
      attached,
      failedAttempts,
      missing,
      flagged,
      message: faceSummary(result),
    });
  } catch (e) {
    console.warn(
      "Face capture failed",
      e instanceof Error ? e.name : "Unavailable",
    );
    return reply(
      {
        error:
          "Could not complete the check. Retry with a clear photo. If this persists, ask the operator to run npm run face:check.",
      },
      422,
    );
  }
}
