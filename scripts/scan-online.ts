import { pg } from "../lib/db";
import { readBlob } from "../lib/blob";
import { scanEvidence } from "../lib/screenFile";
import { sha } from "../lib/core";

async function run() {
  if (!pg || process.env.VERCEL || !process.env.BLOB_KEY) throw Error();
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || !/^--doctor=[a-zA-Z0-9_-]+$/.test(args[0]))) throw Error();
  const files = await pg.document.findMany({
    where: { scanStatus: "SANITIZED", doctorId: args[0]?.slice(9) },
    select: { id: true, storagePath: true, sha256: true, size: true, fileName: true },
  });
  let cleared = 0;
  for (const f of files) {
    try {
      const bytes = await readBlob(f.storagePath);
      if (bytes.length !== f.size || sha(bytes) !== f.sha256) continue;
      const scanStatus = await scanEvidence(bytes, f.fileName.split(".").pop() || "");
      const updated = await pg.document.updateMany({
        where: { ...f, scanStatus: "SANITIZED" },
        data: { scanStatus },
      });
      cleared += updated.count;
    } catch {
      // Keep the file uncleared when scanning or storage is unavailable.
    }
  }
  console.log("Antivirus cleared %d of %d rebuilt files.", cleared, files.length);
  if (cleared !== files.length) process.exitCode = 1;
}

run().catch(() => {
  console.error("Scan unavailable. Check Neon settings and scanner configuration.");
  process.exitCode = 1;
}).finally(() => pg?.$disconnect());
