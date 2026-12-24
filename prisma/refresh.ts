import "dotenv/config";
import { db, audit } from "../lib/db";
import { registry } from "../lib/verification/provider";
import { samples } from "./samples";
async function refresh() {
  for (const j of [0, 1, 3]) {
    const user = await db.user.findUnique({
      where: { email: "doctor" + j + "@example.com" },
    });
    if (!user) continue;
    const d = await db.doctor.findUnique({ where: { userId: user.id } });
    if (
      !d ||
      d.fullName !== registry[j].fullName ||
      (await db.document.count({ where: { doctorId: d.id } })) !== 4
    )
      continue;
    await db.$transaction(
      async (t) => {
        const count = await samples(t, d.id, j);
        if (count)
          await audit(
            t,
            { id: "samples", role: "SYSTEM" },
            "REFRESH_DEMO_FILES",
            d.id,
            { count },
          );
        console.log(j, count);
      },
      { timeout: 20000 },
    );
  }
}
refresh().finally(() => db.$disconnect());
