import { demoScope, bound } from "./assurance";
import { PrismaClient, Prisma } from "@prisma/client";
import { digest, sign, valid, live } from "./core";
import { provider, authorityCheck } from "./verification/provider";
import { randomUUID } from "node:crypto";
import { PrismaClient as Pg } from "@medverify/online";
const g = globalThis as typeof globalThis & { db?: PrismaClient; pg?: Pg };
export const pg = process.env.MEDVERIFY_POSTGRES_URL
  ? (g.pg ??= new Pg({
      datasourceUrl: process.env.MEDVERIFY_POSTGRES_URL,
      transactionOptions: { timeout: 30000 },
    }))
  : undefined;
export const db = pg
  ? (pg as unknown as PrismaClient)
  : (g.db ??= new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL || "file:./dev.db",
    }));
export type Tx = Prisma.TransactionClient;
export const base = () =>
  pg && process.env.BASE_URL === "http://localhost:3001"
    ? "http://127.0.0.1:3001"
    : process.env.BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://"+process.env.VERCEL_PROJECT_PRODUCTION_URL : "http://localhost:3000");
export async function audit(
  t: Tx,
  u: { id: string; role: string },
  action: string,
  entityId: string,
  detail: Prisma.InputJsonObject = {},
  entityType = "Doctor",
) {
  const last = await t.auditLog.findFirst({ orderBy: { seq: "desc" } });
  const row = {
    seq: (last?.seq || 0) + 1,
    actorId: u.id,
    actorRole: u.role,
    action,
    entityId,
    entityType,
    detail,
    prevHash: last?.hash || "",
    createdAt: new Date(),
  };
  await t.auditLog.create({ data: { ...row, hash: digest(row) } });
}
export async function issue(t: Tx, doctorId: string) {
  const { fullName: name } = await t.doctor.findUniqueOrThrow({
    where: { id: doctorId },
  });
  const issuedAt = new Date(),
    expiresAt = new Date(issuedAt),
    credentialId = randomUUID();
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);
  const payload = {
    ...demoScope,
    iss: base(),
    sub: doctorId,
    credentialId,
    name,
    registrations: (await t.registration.findMany({ where: { doctorId } })).map(
      (r) => ({
        council: r.council,
        number: r.registrationNumber,
        status: r.status,
      }),
    ),
    qualifications: await t.qualification.findMany({
      where: { doctorId },
      select: { degree: true, institution: true, year: true },
    }),
    status: "VERIFIED",
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    verifyUrl: base() + "/verify/" + credentialId,
  };
  await t.credential.updateMany({
    where: { doctorId, status: "ACTIVE" },
    data: { status: "REVOKED", revokedAt: issuedAt, revokeReason: "Reissued" },
  });
  return t.credential.create({
    data: {
      doctorId,
      credentialId,
      payload,
      jws: await sign(payload),
      issuedAt,
      expiresAt,
      status: "ACTIVE",
    },
  });
}
export async function lookup(credentialId: string) {
  const c = await db.credential.findUnique({ where: { credentialId } });
  if (!c) return null;
  const d = await db.doctor.findUniqueOrThrow({ where: { id: c.doctorId } });
  const signatureValid =
    (await valid(c.jws, c.payload)) &&
    bound(c.payload, credentialId, d.id, c.expiresAt);
  return {
    ...demoScope,
    status: live(c.status, d.status, c.expiresAt, signatureValid),
    signatureValid,
    payload: c.payload,
    jws: c.jws,
  };
}
export async function submit(t: Tx, doctorId: string) {
  const d = await t.doctor.findUniqueOrThrow({ where: { id: doctorId } });
  const p = provider(),
    r = await t.verificationRequest.create({
      data: { doctorId, status: "UNDER_REVIEW" },
    });
  async function check(
    checkType: string,
    detail: { result: string; message: string },
  ) {
    await t.verificationCheck.create({
      data: {
        requestId: r.id,
        provider: p.name,
        checkType,
        result: detail.result,
        detail,
        checkedBy: p.name,
      },
    });
  }
  const docs = await t.document.findMany({ where: { doctorId } });
  const doc = (type: string) => docs.find((f) => f.type === type)?.sha256 || "";
  const person = { fullName: d.fullName, dob: d.dob, subject: d.id };
  const external = p.name === "authority";
  for (const a of await t.registration.findMany({ where: { doctorId } })) {
    const { registrationNumber, council, registrationYear, qualification } = a;
    await check(
      external ? "Registration / " + a.id : registrationNumber,
      external
        ? await authorityCheck("registry", {
            ...person,
            registrationNumber,
            council,
            registrationYear,
            qualification,
            document: doc("REGISTRATION_CERTIFICATE"),
          })
        : await p.checkRegistration({ ...d, ...a }),
    );
  }
  for (const {
    id,
    degree,
    institution,
    year,
  } of await t.qualification.findMany({
    where: { doctorId },
  }))
    await check(
      external ? "Degree / " + id : degree,
      external
        ? await authorityCheck("degree", {
            ...person,
            degree,
            institution,
            year,
            document: doc("DEGREE"),
          })
        : await p.checkDocument(degree),
    );
  await check(
    external ? "Identity / holder" : "Identity",
    external
      ? await authorityCheck("identity", {
          ...person,
          document: doc("GOV_ID"),
          selfie: doc("SELFIE"),
        })
      : await p.checkIdentity(d.fullName),
  );
  return r;
}
