import { existsSync, writeFileSync } from "node:fs";
if (!existsSync(".env"))
  writeFileSync(".env", "DATABASE_URL=file:./dev.db\n", { flag: "wx" });
if (!existsSync("prisma/dev.db"))
  writeFileSync("prisma/dev.db", "", { flag: "wx" });
