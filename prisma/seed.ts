if(process.env.MEDVERIFY_POSTGRES_URL) throw Error("Seeding is local only");
import { samples } from "./samples";
import "dotenv/config";
import { db, issue, submit, audit } from "../lib/db";
import { local } from "../lib/core";
import { registry } from "../lib/verification/provider";
import { hash } from "bcryptjs";
import { randomBytes } from "node:crypto";
async function main() {
  console.log(
    "DEMO ONLY. All names and registration numbers are fictional. Cron secret:",
    local("cron"),
  );
  for (const [i, role] of [
    "ADMIN",
    "REVIEWER",
    ...Array<string>(6).fill("DOCTOR"),
  ].entries()) {
    const j = i - 2,
      email = (j < 0 ? role.toLowerCase() : "doctor" + j) + "@example.com",
      password = randomBytes(18).toString("base64url");
    const passwordHash = await hash(password, 12);
    await db.$transaction(async (t) => {
      const u = await t.user.upsert({
        where: { email },
        create: { email, passwordHash, role },
        update: { passwordHash },
      });
      if (j < 0) return;
      const existing = await t.doctor.findUnique({ where: { userId: u.id } });
      if (existing) {
        await samples(t, existing.id, j);
        return;
      }

      const { fullName, dob, council, registrationNumber } = registry[j];
      const status = [
        "VERIFIED",
        "UNDER_REVIEW",
        "REJECTED",
        "SUSPENDED",
        "PENDING",
        "REJECTED",
      ][j];
      const { id: doctorId } = await t.doctor.create({
        data: {
          userId: u.id,
          fullName,
          dob,
          gender: "Undisclosed",
          phone: "0000000000",
          status,
        },
      });
      const reg = {
        doctorId,
        council,
        registrationNumber,
        registrationYear: 2015,
        qualification: "MBBS",
        status: j === 0 ? "ACTIVE" : j === 3 ? "SUSPENDED" : "UNKNOWN",
        verifiedAt: j === 0 ? new Date() : null,
      };
      await t.registration.create({ data: reg });
      await t.qualification.create({
        data: {
          doctorId,
          degree: "MBBS",
          institution: "Demo Medical College",
          year: 2014,
        },
      });
      await samples(t, doctorId, j);
      if (j === 0 || j === 3) await issue(t, doctorId);
      if (j === 1) await submit(t, doctorId);
      if (j === 2 || j === 5)
        await t.verificationRequest.create({
          data: {
            doctorId,
            status,
            decidedAt: new Date(),
            decisionReason:
              j === 5 ? "Duplicate attempt DEMO1000" : "Missing evidence",
          },
        });
      await audit(t, u, "DEMO_SEED", doctorId);
    });
    console.log(email, password);
  }
  try {
    const r = await db.registration.findFirstOrThrow({
      where: { registrationNumber: "DEMO1000" },
    });
    await db.registration.create({
      data: {
        ...r,
        id: undefined,
        doctorId: (
          await db.registration.findFirstOrThrow({
            where: { registrationNumber: "DEMO1005" },
          })
        ).doctorId,
      },
    });
  } catch (e) {
    if ((e as { code: string }).code !== "P2002") throw e;
    console.log("Duplicate registration blocked");
  }
}
main().finally(() => db.$disconnect());
