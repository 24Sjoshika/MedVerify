import { createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@medverify/online";

export function hostedCodes(db: PrismaClient, secret: string) {
  if (secret.length < 32) throw Error("Missing OTP secret");
  const mac = (...values: string[]) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["email-otp-v1", ...values]))
      .digest("hex");
  const token = () => randomBytes(32).toString("hex");
  return {
    async issue(
      old: string,
      scope: string,
      email: string,
      code: string,
      ip: string,
    ) {
      const id = token(),
        subject = mac("scope", scope, email);
      return db.$transaction(async (tx) => {
        await tx.$executeRaw`DELETE FROM mv_email_codes WHERE expires <= now()`;
        for (const [bucket, limit] of [
          [mac("email", email), 2],
          [mac("ip", ip), 12],
        ] as const) {
          const rate = await tx.$queryRaw<
            { hits: number }[]
          >`INSERT INTO mv_email_codes (id,subject,expires,hits) VALUES (${bucket},'rate',now()+interval '1 minute',1)
 ON CONFLICT(id) DO UPDATE SET hits=mv_email_codes.hits+1 RETURNING hits`;
          if (rate[0].hits > limit) return;
        }
        if (old)
          await tx.$executeRaw`DELETE FROM mv_email_codes WHERE id=${mac("id", old)} AND subject=${subject}`;
        await tx.$executeRaw`INSERT INTO mv_email_codes (id,subject,digest,expires) VALUES (${mac("id", id)},${subject},${mac("code", id, code)},now()+interval '5 minutes')`;
        return id;
      });
    },
    async verifyEmail(id: string, scope: string, email: string, code: string) {
      const proof = token(),
        subject = mac("scope", scope, email);
      return db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { matched: boolean }[]
        >`UPDATE mv_email_codes SET hits=hits+1 WHERE id=${mac("id", id)} AND subject=${subject} AND expires>now() AND hits<5 AND digest IS NOT NULL RETURNING digest=${mac("code", id, code)} AS matched`;
        if (!rows[0]?.matched) return;
        await tx.$executeRaw`UPDATE mv_email_codes SET id=${mac("id", proof)},digest=NULL,expires=now()+interval '15 minutes' WHERE id=${mac("id", id)}`;
        return proof;
      });
    },
    async consumeEmail(id: string, scope: string, email: string) {
      return (
        (await db.$executeRaw`DELETE FROM mv_email_codes WHERE id=${mac("id", id)} AND subject=${mac("scope", scope, email)} AND digest IS NULL AND expires>now()`) ===
        1
      );
    },
    async remove(id: string) {
      await db.$executeRaw`DELETE FROM mv_email_codes WHERE id=${mac("id", id)}`;
    },
  };
}
