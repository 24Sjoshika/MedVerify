import { db, pg, audit } from "./db";
import { deleteBlob } from "./blob";
import type { Prisma } from "@medverify/online";
import { z } from "zod";
type Account = { id: string; updatedAt: Date };
export async function deleteApplication(owner: Account) {
  const files = await db.$transaction(
    async (t) => {
      const u = await t.user.findUniqueOrThrow({
        where: { id: owner.id, role: "DOCTOR", updatedAt: owner.updatedAt },
      });
      if (u.email.endsWith("@example.com")) throw Error("Seed account");
      const d = await t.doctor.findUnique({ where: { userId: u.id } });
      const paths: string[] = [];
      if (d) {
        const where = { doctorId: d.id };
        if (
          !["PENDING", "UNDER_REVIEW", "REJECTED", "NEEDS_INFO"].includes(
            d.status,
          ) ||
          (await t.credential.count({ where })) ||
          (await t.report.count({ where }))
        )
          throw Error("Protected record");
        const docs = await t.document.findMany({ where });
        for (const doc of docs) {
          const storagePath = z.uuid().parse(doc.storagePath);
          if ((await t.document.count({ where: { storagePath } })) !== 1)
            throw Error("Shared upload");
          paths.push(storagePath);
        }
        const requests = await t.verificationRequest.findMany({
          where,
          select: { id: true },
        });
        await t.verificationCheck.deleteMany({
          where: { requestId: { in: requests.map((r) => r.id) } },
        });
        await t.verificationRequest.deleteMany({ where });
        await t.qualification.deleteMany({ where });
        await t.registration.deleteMany({ where });
        await t.document.deleteMany({ where });
        if (pg && paths.length)
          await (
            t as unknown as Prisma.TransactionClient
          ).privateBlob.deleteMany({ where: { id: { in: paths } } });
        await t.doctor.delete({
          where: { id: d.id, userId: u.id, updatedAt: d.updatedAt },
        });
      }
      await t.user.delete({
        where: { id: u.id, updatedAt: u.updatedAt, role: "DOCTOR" },
      });
      await audit(t, u, "DELETE_APPLICATION", u.id, {}, "User");
      return paths;
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
  if (!pg) await Promise.all(files.map(deleteBlob));
  return files;
}
