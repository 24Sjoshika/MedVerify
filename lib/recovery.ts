import { db } from "./db";
import { mode } from "./otp";
import { confirmed } from "./application";

export async function recovery(email: string, purpose: "reset" | "codeLogin") {
  if (mode() !== "live") return null;
  const user = await db.user.findUnique({ where: { email } });
  if (user?.role !== "DOCTOR") return null;
  const doctor = await db.doctor.findUnique({ where: { userId: user.id } });
  if (!doctor || !confirmed(doctor.draft, "live")) return null;
  return {
    user,
    scope: [purpose, user.id, user.updatedAt.getTime()].join(":"),
  };
}
