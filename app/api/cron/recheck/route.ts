import { db, submit, audit } from "../../../../lib/db";
import { local } from "../../../../lib/core";
import { z } from "zod";
export async function GET(req: Request) {
  if (
    req.headers.get("authorization") !==
    "Bearer " + (process.env.CRON_SECRET || local("cron"))
  )
    return new Response(null, { status: 401 });
  const cutoff = new Date();
  cutoff.setMonth(
    cutoff.getMonth() -
      z.coerce
        .number()
        .int()
        .positive()
        .parse(process.env.RECHECK_MONTHS || 6),
  );
  let created = 0;
  for (const c of await db.credential.findMany({
    where: { status: "ACTIVE" },
  })) {
    const doctorId = c.doctorId;
    await db.$transaction(async (t) => {
      if (
        !(await t.doctor.count({
          where: { id: doctorId, status: "VERIFIED" },
        })) ||
        (await t.verificationRequest.count({
          where: { doctorId, status: "UNDER_REVIEW" },
        }))
      )
        return;
      if (
        +c.expiresAt > Date.now() + 30 * 86400000 &&
        !(await t.registration.count({
          where: {
            doctorId,
            OR: [{ verifiedAt: null }, { verifiedAt: { lt: cutoff } }],
          },
        }))
      )
        return;
      await submit(t, doctorId);
      await audit(t, { id: "cron", role: "SYSTEM" }, "RECHECK", doctorId);
      created++;
    });
  }
  return Response.json({ created });
}
