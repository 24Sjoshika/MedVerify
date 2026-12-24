import { needsImageReview } from "../../lib/cameraOutcome";
import { evidenceComplete } from "../../lib/verification/comparison";
import {
  claims,
  duplicates,
  fingerprint,
  screenApplication,
} from "../../lib/verification/screen";
import { notifyStatus } from "../../lib/notice";
import { deleteApplication } from "../../lib/deleteApplication";
import { compare } from "bcryptjs";
import { scanEvidence, EvidenceError } from "../../lib/screenFile";
import { recovery } from "../../lib/recovery";
import { redirect } from "next/navigation";
import {
  binding,
  currentFace,
  metadata,
  clearSignals,
  faceSummary,
} from "../../lib/face";
import { readBlob, deleteBlob } from "../../lib/blob";
import { reviewRows, labels } from "../../lib/review";
import { sha } from "../../lib/core";
import { columns, confirmed, practiceDraft } from "../../lib/application";
import { contact } from "../../lib/contact";
import { emailStore, send, mode } from "../../lib/otp";
import { cookies } from "next/headers";
import { evidence, promptFor } from "../../lib/assurance";
import { z } from "zod";
import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { login, requireRole, signIn, signOut } from "../../lib/auth";
import { allow } from "../../lib/core";
import { db, base, audit, issue, submit } from "../../lib/db";
import { types, upload } from "../../lib/files";
import { normalize } from "../../lib/verification/match";
import { isRedirectError } from "next/dist/client/components/redirect-error";
const field = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine((s) => !/(?:\d[ -]?){12}/.test(s));
const year = z.coerce
  .number<string>()
  .int()
  .min(1900)
  .max(new Date().getFullYear());
const regs = z
  .array(
    z.tuple([
      field,
      field.transform(normalize).pipe(z.string().regex(/^[A-Z0-9/]{2,40}$/)),
      year,
      field,
    ]),
  )
  .min(1)
  .max(10);
const degrees = z
  .array(z.tuple([field, field, year]))
  .min(1)
  .max(10);
export async function POST(req: Request) {
  const go = (path: string) =>
    NextResponse.redirect(new URL(path, base()), 303);
  if (req.headers.get("origin") !== base())
    return new Response(null, { status: 403 });
  let back = "/";
  try {
    const f = await req.formData(),
      v = Object.fromEntries(f),
      op = z
        .enum([
          "login",
          "codeLogin",
          "reset",
          "signup",
          "otp",
          "logout",
          "withdraw",
          "deleteFile",
          "deleteAccount",
          "report",
          "resolve",
          "endSessions",

          "personal",
          "registrations",
          "qualifications",
          "files",
          "submit",
          "approve",
          "reject",
          "info",
          "suspend",
          "revoke",
        ])
        .parse(
          v.op === "fallback" ||
            v.op === "screenReview" ||
            v.op === "cameraUnavailable"
            ? "submit"
            : v.op,
        );
    if (op === "deleteAccount") {
      const owner = await requireRole("DOCTOR");
      back = "/account/delete";
      if (
        !allow("delete-account:" + owner.id, 4) ||
        v.confirm !== "DELETE" ||
        typeof v.password !== "string" ||
        v.password.length > 72 ||
        !(await compare(v.password, owner.passwordHash))
      )
        throw Error("Confirmation failed");
      await deleteApplication(owner);
      await signOut({ redirect: false });
      return go("/login?removed=1");
    }
    if (op === "withdraw" || op === "deleteFile") {
      const u = await requireRole("DOCTOR");
      back = "/account";
      const path = await db.$transaction(async (t) => {
        const d = await t.doctor.findUniqueOrThrow({ where: { userId: u.id } });
        const doctorId = d.id;
        if (op === "withdraw") {
          if (d.status !== "UNDER_REVIEW") throw Error();
          const request = await t.verificationRequest.findFirstOrThrow({
            where: {
              id: z.cuid().parse(v.id),
              doctorId,
              status: "UNDER_REVIEW",
            },
          });
          await t.verificationRequest.update({
            where: { id: request.id },
            data: {
              status: "WITHDRAWN",
              decidedAt: new Date(),
              decisionReason: "Withdrawn by applicant to edit.",
            },
          });
          await t.doctor.update({
            where: { id: doctorId },
            data: { status: "PENDING" },
          });
          await audit(t, u, "WITHDRAW", doctorId, { requestId: request.id });
          return;
        }
        if (d.status !== "PENDING") throw Error();
        if (v.id === "portrait") {
          await t.doctor.update({
            where: { id: doctorId },
            data: { photoPath: null },
          });
          await audit(t, u, "DELETE_PORTRAIT", doctorId);
          return;
        }
        const file = await t.document.findFirstOrThrow({
          where: { id: z.cuid().parse(v.id), doctorId },
        });
        await t.qualification.updateMany({
          where: { doctorId, documentId: file.id },
          data: { documentId: null },
        });
        await t.document.delete({ where: { id: file.id } });
        await audit(
          t,
          u,
          "DELETE_UPLOAD",
          file.id,
          { type: file.type },
          "Document",
        );
        return z.uuid().parse(file.storagePath);
      });
      if (path) await deleteBlob(path);
      if (op === "withdraw")
        await notifyStatus(
          String((await db.doctor.findUnique({ where: { userId: u.id } }))?.id),
          op,
        );
      return op === "withdraw"
        ? go("/account")
        : new Response(null, { status: 204 });
    }
    if (op === "logout") {
      await signOut({ redirect: false });
      return go("/");
    }
    if (op === "otp") {
      const fail = (error: string, reset = false) =>
        Response.json({ error, reset }, { status: 400 });
      const data = z
        .object({
          purpose: z.enum(["signup", "personal", "codeLogin", "reset"]),
          channel: z.literal("email"),
          task: z.enum(["send", "check"]),
          email: login.shape.email,
        })
        .safeParse(v);
      if (!data.success) return fail("Enter a valid email address.");
      const { purpose, channel, task, email } = data.data;
      const user = purpose === "personal" ? await requireRole("DOCTOR") : null;
      if (user && user.email !== email)
        return fail("Use your signed-in email.", true);
      const access = purpose === "reset" || purpose === "codeLogin";
      const account = access ? await recovery(email, purpose) : null;
      if (access && mode() !== "live")
        return fail("Account recovery requires live delivery.");
      const scope = access
        ? account?.scope || "unregistered:" + purpose
        : mode() + ":" + (user?.id || "signup");
      const jar = await cookies(),
        old = jar.get("mv-otp")?.value || "";
      const setProof = (id: string) =>
        jar.set("mv-otp", id, {
          httpOnly: true,
          sameSite: "strict",
          secure: base().startsWith("https:"),
          path: "/",
          maxAge: 900,
        });
      if (task === "send") {
        if (purpose === "signup") {
          if (
            !allow(
              "signup-lookup:" + (req.headers.get("x-real-ip") || "local"),
              12,
            )
          )
            return fail("Too many requests. Please wait a minute and retry.");
          const registered = await db.user.findUnique({
            where: { email },
            select: { id: true },
          });
          if (registered)
            return Response.json(
              {
                code: "ACCOUNT_EXISTS",
                error:
                  "An account already exists for this email. Please sign in to continue.",
                reset: true,
              },
              { status: 409, headers: { "Cache-Control": "no-store" } },
            );
        }
        const r = await send(
          old,
          scope,
          email,
          channel,
          "",
          req.headers.get("x-real-ip") || "local",
        );
        if (!r.id) return fail(r.error || "Try again.", r.reset);
        setProof(r.id);
        return Response.json({ ok: true, notice: r.notice });
      }
      const code = z
        .string()
        .regex(/^[0-9]{6}$/)
        .safeParse(v.code);
      if (!code.success) return fail("Enter the six-digit code.");
      const proof = await (
        await emailStore()
      ).verifyEmail(old, scope, email, code.data);
      if (!proof)
        return fail(
          "Incorrect or expired email code. Check the digits or resend.",
        );
      if (access && !account) {
        await (await emailStore()).remove(proof);
        jar.delete("mv-otp");
        return fail(
          "No eligible account for this verified email. Create an account or use password sign-in.",
          true,
        );
      }
      setProof(proof);
      return Response.json({ ok: true });
    }
    if (op === "reset" || op === "codeLogin") {
      back = op === "reset" ? "/reset" : "/code-login";
      const email = login.shape.email.parse(v.email);
      const jar = await cookies(),
        proof = jar.get("mv-otp")?.value || "";
      jar.delete("mv-otp");
      if (op === "codeLogin") {
        await signIn("credentials", { email, proof, redirect: false });
        return go("/account");
      }
      const password = login.shape.password.parse(v.password);
      const account = await recovery(email, op);
      if (
        !account ||
        !(await (await emailStore()).consumeEmail(proof, account.scope, email))
      )
        throw Error();
      await db.user.update({
        where: { id: account.user.id, updatedAt: account.user.updatedAt },
        data: { passwordHash: await hash(password, 12) },
      });
      return go("/login?changed=1");
    }
    if (op === "signup") {
      back = "/signup";
      const { email, password } = login.parse(v);
      const { gender, phone, country, phoneType } = contact.parse(v);
      const jar = await cookies();
      if (
        !(await (
          await emailStore()
        ).consumeEmail(
          jar.get("mv-otp")?.value || "",
          mode() + ":signup",
          email,
        ))
      )
        return go("/signup?expired=1");
      jar.delete("mv-otp");
      const passwordHash = await hash(password, 12);
      await db.$transaction(async (t) => {
        const user = await t.user.create({
          data: { email, passwordHash, role: "DOCTOR" },
        });
        await t.doctor.create({
          data: {
            userId: user.id,
            fullName: "",
            dob: "",
            gender,
            phone,
            status: "PENDING",
            draft: {
              country,
              phoneType,
              contactMode: mode(),
              phoneVerified: false,
              verificationMethod: "email",
              confirmedAt: new Date().toISOString(),
            },
          },
        });
      });
      back = "/login";
      await signIn("credentials", { email, password, redirect: false });
      return go("/apply/personal");
    }
    if (op === "login") {
      back = "/login";
      const { email, password } = login.parse(v);
      await signIn("credentials", { email, password, redirect: false });
      return go("/account");
    }
    if (op === "report") {
      if (!allow("report" + req.headers.get("x-real-ip"), 5))
        return new Response(null, { status: 429 });
      const c = await db.credential.findUniqueOrThrow({
        where: { credentialId: z.uuid().parse(v.id) },
      });
      await db.report.create({
        data: {
          doctorId: c.doctorId,
          status: "OPEN",
          reason: field.parse(v.reason),
          reporterContact: v.contact ? z.email().parse(v.contact) : null,
        },
      });
      return go("/?success=1");
    }
    if (
      [
        "personal",
        "registrations",
        "qualifications",
        "files",
        "submit",
      ].includes(op)
    ) {
      const u = await requireRole("DOCTOR");
      back = "/apply/personal";
      const where = { userId: u.id };
      const current = await db.doctor.findUnique({ where });
      if (current && current.status !== "PENDING") return go("/account");
      if (op === "personal") {
        const personal = z
          .object({
            fullName: field,
            dob: z.iso.date().refine((x) => new Date(x) < new Date()),
          })
          .parse(v);
        if (
          !practiceDraft(u.email, current?.draft) &&
          !confirmed(current?.draft, mode())
        ) {
          const { gender, phone, country, phoneType } = contact.parse(v);
          const jar = await cookies();
          if (
            !(await (
              await emailStore()
            ).consumeEmail(
              jar.get("mv-otp")?.value || "",
              mode() + ":" + u.id,
              u.email,
            ))
          )
            return go("/apply/personal?expired=1");
          jar.delete("mv-otp");
          const data = {
            ...personal,
            gender,
            phone,
            draft: {
              country,
              phoneType,
              contactMode: mode(),
              phoneVerified: false,
              verificationMethod: "email",
              confirmedAt: new Date().toISOString(),
            },
          };
          await db.$transaction(async (t) => {
            const d = await t.doctor.findUnique({ where });
            if (d && d.status !== "PENDING") throw Error();
            await t.doctor.upsert({
              where,
              create: { ...data, userId: u.id, status: "PENDING" },
              update: data,
            });
          });
          return go("/apply/registrations");
        }
        await db.doctor.update({
          where: { ...where, status: "PENDING" },
          data: personal,
        });
        return go("/apply/registrations");
      }
      if (
        !practiceDraft(u.email, current?.draft) &&
        !confirmed(current?.draft, mode())
      )
        return go("/apply/personal?verify=1");
      back = "/apply/" + op;
      let screening: Awaited<ReturnType<typeof screenApplication>> | undefined;
      if (op === "submit") {
        z.literal("on").parse(v.consent);
        if (
          !current ||
          !confirmed(current.draft, mode()) ||
          !allow("screen:" + current.id, 3)
        )
          throw Error();
        const docs = await db.document.findMany({
          where: { doctorId: current.id },
        });
        const face = currentFace(current.draft, binding(current, docs));
        if (v.op === "submit" && (!face || !clearSignals(face.signals)))
          return go("/apply/submit?capture=1");
        if (v.op === "screenReview" && !needsImageReview(face?.signals))
          return go("/apply/submit?capture=1");
        screening = await screenApplication(current.id);
      }
      const replaced: string[] = [],
        created: string[] = [];
      try {
        await db.$transaction(
          async (t) => {
            const d = await t.doctor.findUnique({ where });
            if (
              !d ||
              d.status !== "PENDING" ||
              !d.fullName ||
              !d.dob ||
              (!confirmed(d.draft, mode()) &&
                !(op !== "submit" && practiceDraft(u.email, d.draft)))
            )
              throw Error();
            const doctorId = d.id;
            if (op === "registrations") {
              const list = regs.parse(
                columns(f, [
                  "council",
                  "registrationNumber",
                  "registrationYear",
                  "qualification",
                ]),
              );
              await t.registration.deleteMany({ where: { doctorId } });
              for (const [
                council,
                registrationNumber,
                registrationYear,
                qualification,
              ] of list)
                await t.registration.create({
                  data: {
                    doctorId,
                    council,
                    registrationNumber,
                    registrationYear,
                    qualification,
                    status: "UNKNOWN",
                  },
                });
            } else if (op === "qualifications") {
              const list = degrees.parse(
                columns(f, ["degree", "institution", "year"]),
              );
              const degreeFile = await t.document.findFirst({
                where: { doctorId, type: "DEGREE" },
              });
              await t.qualification.deleteMany({ where: { doctorId } });
              for (const [degree, institution, y] of list)
                await t.qualification.create({
                  data: {
                    doctorId,
                    degree,
                    institution,
                    year: y,
                    documentId: degreeFile?.id,
                  },
                });
            } else if (op === "files") {
              if (f.has("SELFIE") || f.has("portrait"))
                throw Error("Camera capture required");
              for (const type of types.filter((type) => type !== "SELFIE")) {
                const file = f.get(type);
                if (file instanceof File && file.size) {
                  const data = await upload(file, type, doctorId);
                  created.push(data.storagePath);
                  const previous = await t.document.findMany({
                    where: { doctorId, type },
                  });
                  for (const old of previous)
                    replaced.push(z.uuid().parse(old.storagePath));
                  await t.document.deleteMany({ where: { doctorId, type } });
                  const doc = await t.document.create({ data });
                  if (type === "DEGREE")
                    await t.qualification.updateMany({
                      where: { doctorId },
                      data: { documentId: doc.id },
                    });
                }
              }
            } else {
              z.literal("on").parse(v.consent);
              if (
                !(await t.registration.count({ where: { doctorId } })) ||
                !(await t.qualification.count({ where: { doctorId } })) ||
                (await t.document.count({ where: { doctorId } })) !== 4
              )
                throw Error();
              const docs = await t.document.findMany({ where: { doctorId } });
              if (new Set(docs.map((doc) => doc.sha256)).size !== docs.length)
                redirect("/apply/files?evidence=duplicate");
              if (!types.every((type) => docs.some((doc) => doc.type === type)))
                throw Error("Missing document");
              for (const doc of docs) {
                const content = await readBlob(z.uuid().parse(doc.storagePath));
                if (content.length !== doc.size || sha(content) !== doc.sha256)
                  redirect("/apply/files?error=1");
                if ((doc.scanStatus!=="CLEAN" && !(process.env.VERCEL && doc.scanStatus==="SANITIZED"))) {
                  const scanStatus = await scanEvidence(
                    content,
                    doc.fileName.split(".").pop() || "",
                  );
                  await t.document.update({
                    where: { id: doc.id },
                    data: { scanStatus },
                  });
                }
              }
              if (
                metadata(d.draft).cameraReference !==
                docs.find((x) => x.type === "SELFIE")?.sha256
              )
                redirect("/apply/files?missing=1");
              const screen = currentFace(d.draft, binding(d, docs));
              const passed = !!screen && clearSignals(screen.signals);
              if (v.op === "screenReview" && !needsImageReview(screen?.signals))
                redirect("/apply/submit?capture=1");
              const supervised =
                !passed &&
                (v.op === "fallback" ||
                  v.op === "screenReview" ||
                  v.op === "cameraUnavailable");
              const state = metadata(d.draft);
              if (
                supervised &&
                v.op === "fallback" &&
                !(
                  state.attemptKey === binding(d, docs) &&
                  Number(state.failedAttempts) >= 2
                )
              )
                redirect("/apply/submit?capture=1");
              if (!passed && !supervised) redirect("/apply/submit?capture=1");
              const snapshot = await claims(t, doctorId);
              if (!screening || fingerprint(snapshot) !== screening.key)
                throw Error("Application changed");
              const findings = [
                ...screening.results,
                await duplicates(t, snapshot),
              ];
              const draft = metadata(d.draft);
              delete draft.challenge;
              delete draft.face;
              await t.doctor.update({
                where,
                data: { status: "UNDER_REVIEW", draft },
              });
              const request = await submit(t, doctorId);
              for (const row of findings)
                await t.verificationCheck.create({
                  data: {
                    ...row,
                    requestId: request.id,
                    provider: "local-evidence",
                    checkedBy: "local-evidence",
                  },
                });
              await t.verificationCheck.create({
                data: {
                  requestId: request.id,
                  provider: "local-vision",
                  checkType: "Face comparison",
                  checkedBy: "local-vision",
                  result: passed ? "PASS" : "MANUAL_REVIEW",
                  detail: {
                    message:
                      (supervised ? "Manual fallback requested. " : "") +
                      (screen
                        ? faceSummary(screen.signals)
                        : "No valid camera capture."),
                    signals: screen?.signals ?? null,
                    consent: screen?.consent ?? false,
                    binding: binding(d, docs),
                  },
                },
              });
              await audit(t, u, "SUBMIT", doctorId, { consent: true });
            }
          },
          { timeout: 90000 },
        );
      } catch (err) {
        await Promise.allSettled(created.map(deleteBlob));
        throw err;
      }
      if (op === "submit" && current) await notifyStatus(current.id, op);
      for (const path of replaced) await deleteBlob(path);
      if (
        op === "files" &&
        current &&
        (await db.document.count({
          where: {
            doctorId: current.id,
            type: { in: types.filter((t) => t !== "SELFIE") },
          },
        })) < 3
      )
        return go("/apply/files?missing=1");
      return go(
        (
          {
            personal: "/apply/registrations",
            registrations: "/apply/qualifications",
            qualifications: "/apply/files",
            files: "/apply/submit",
          } as Record<string, string>
        )[op] || "/account",
      );
    }
    const u = await requireRole("REVIEWER", "ADMIN"),
      id = z.cuid().parse(v.id);
    back = "/admin";
    await db.$transaction(async (t) => {
      if (op === "endSessions") {
        if (u.role !== "ADMIN" || !allow("revoke:" + u.id, 6)) throw Error();
        const applicant = await t.doctor.findUniqueOrThrow({ where: { id } });
        await t.user.update({
          where: { id: applicant.userId, role: "DOCTOR" },
          data: { updatedAt: new Date() },
        });
        return audit(t, u, "SESSION_REVOCATION", id);
      }
      if (op === "resolve") {
        await t.report.update({ where: { id }, data: { status: "RESOLVED" } });
        return audit(t, u, op, id, {}, "Report");
      }
      const d = await t.doctor.findUniqueOrThrow({ where: { id } });
      const doctorId = id,
        notes =
          op === "approve" && !v.notes
            ? "Checklist complete"
            : field.parse(v.notes);
      const request = await t.verificationRequest.findFirst({
        where: { doctorId, status: "UNDER_REVIEW" },
      });
      if (op === "suspend" || op === "revoke") {
        if (!["VERIFIED", "SUSPENDED"].includes(d.status)) throw Error();
      } else if (!request || request.id !== z.cuid().parse(v.request))
        throw Error();
      const status =
        op === "approve"
          ? "VERIFIED"
          : op === "info"
            ? "PENDING"
            : op === "suspend"
              ? "SUSPENDED"
              : "REJECTED";
      const now = new Date();
      if (request && ["approve", "info", "reject"].includes(op)) {
        back = "/admin/" + doctorId;
        const docs = await t.document.findMany({ where: { doctorId } });
        const downloads = await t.auditLog.findMany({
          where: {
            actorId: u.id,
            action: "DOWNLOAD",
            entityType: "Document",
            entityId: { in: docs.map((x) => x.id) },
            createdAt: { gte: request.submittedAt },
          },
        });
        const rows = reviewRows(
          docs,
          v,
          op === "approve",
          downloads.map((x) => x.entityId),
        );
        for (const row of rows) {
          const doc = docs.find((x) => x.id === row.id)!;
          if (
            op === "approve" &&
            sha(await readBlob(z.uuid().parse(doc.storagePath))) !== doc.sha256
          )
            throw Error("Integrity check failed");
          await t.verificationCheck.create({
            data: {
              requestId: request.id,
              provider: "file-review",
              checkType: labels[row.type],
              result: row.result,
              checkedBy: u.id,
              detail: {
                documentId: row.id,
                message:
                  row.result === "PASS"
                    ? "Reviewed"
                    : row.result === "FAIL"
                      ? "Correction required"
                      : "Awaiting review",
              },
            },
          });
        }
        await audit(t, u, "REVIEW_FILES", doctorId, {
          requestId: request.id,
          rows,
        });
      }
      if (op === "approve") {
        if (
          !request ||
          !evidenceComplete(
            await t.verificationCheck.findMany({
              where: { requestId: request.id, provider: "local-evidence" },
            }),
          )
        )
          throw Error("Evidence checks unresolved");
        if (
          process.env.NODE_ENV === "production" ||
          process.env.MEDVERIFY_POSTGRES_URL ||
          process.env.VERIFICATION_PROVIDER === "authority"
        )
          throw Error("Production issuance unavailable");
        if (
          await t.document.count({
            where: { doctorId, scanStatus: { not: "CLEAN" } },
          })
        )
          throw Error("Scan required");
        const refs = evidence.parse(v);
        if (!request) throw Error();
        const camera = await t.verificationCheck.findFirst({
          where: {
            requestId: request.id,
            provider: "local-vision",
            result: "PASS",
          },
        });
        if (
          !camera ||
          metadata(camera.detail).binding !==
            binding(d, await t.document.findMany({ where: { doctorId } }))
        )
          throw Error("Camera review needed");
        const issuer = await t.verificationCheck.findFirst({
          where: { requestId: request.id, provider: "issuer-photo" },
          orderBy: { checkedAt: "desc" },
        });
        if (
          !issuer ||
          issuer.result !== "PASS" ||
          metadata(issuer.detail).binding !== metadata(camera.detail).binding
        )
          throw Error("Independent comparison required");
        if (
          !request ||
          (await t.verificationCheck.count({
            where: { requestId: request.id, result: "FAIL" },
          })) ||
          (await t.document.count({ where: { doctorId } })) !== 4
        )
          throw Error();
        await t.verificationCheck.create({
          data: {
            requestId: request.id,
            provider: "manual-demo",
            checkType: "Reviewer attestations",
            result: "PASS",
            checkedBy: u.id,
            detail: {
              ...refs,
              message:
                "Simulated council, issuer and live call references recorded",
              challenge: promptFor(request.id),
            },
          },
        });
        await t.registration.updateMany({
          where: { doctorId },
          data: {
            status: "ACTIVE",
            verifiedAt: now,
            verifiedBy: u.id,
            source: "Reviewer",
            notes,
          },
        });
        await issue(t, doctorId);
      } else {
        await t.registration.updateMany({
          where: { doctorId },
          data: {
            status:
              op === "suspend"
                ? "SUSPENDED"
                : op === "info"
                  ? "UNKNOWN"
                  : "REVOKED",
            notes,
          },
        });
        if (op !== "suspend")
          await t.credential.updateMany({
            where: { doctorId, status: "ACTIVE" },
            data: { status: "REVOKED", revokedAt: now, revokeReason: notes },
          });
      }
      await t.doctor.update({ where: { id }, data: { status } });
      if (request)
        await t.verificationRequest.update({
          where: { id: request.id },
          data: {
            status:
              op === "info"
                ? "MORE_INFO"
                : op === "revoke"
                  ? "REVOKED"
                  : status,
            assignedTo: u.id,
            decidedAt: now,
            decisionReason: notes,
          },
        });
      await audit(t, u, op, id, {
        notes,
        checklist: op === "approve",
        ...(op === "approve" ? evidence.parse(v) : {}),
      });
    });
    if (op !== "resolve" && op !== "endSessions") await notifyStatus(id, op);
    return go("/admin");
  } catch (e) {
    if (isRedirectError(e)) throw e;
    if (e instanceof EvidenceError)
      return go("/apply/files?evidence=" + e.message);
    console.error(e instanceof Error ? e.name : "Invalid request");
    return go(back + "?error=1");
  }
}
