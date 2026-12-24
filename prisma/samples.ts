import sharp from "sharp";
import { types, upload } from "../lib/files";
import { sha } from "../lib/core";
import type { Tx } from "../lib/db";
import { registry } from "../lib/verification/provider";

const old = sha(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  ),
);
export async function samples(t: Tx, doctorId: string, j: number) {
  if (![0, 1, 3].includes(j)) return 0;
  const r = registry[j];
  const details = [
    "Demo Council / " + r.registrationNumber + " / 2015",
    "MBBS / Demo Medical College / 2014",
    "Fictional identity claim / No ID number",
    "No face captured / Live identity check required",
  ];
  let count = 0;
  for (const [index, type] of types.entries()) {
    const current = await t.document.findFirst({ where: { doctorId, type } });
    if (current && current.sha256 !== old) continue;
    const card = await sharp(
      Buffer.from(
        `<svg width="1100" height="540" xmlns="http://www.w3.org/2000/svg"><rect width="1100" height="540" fill="#f0faf7"/><g font-family="Arial" fill="#124c44"><text x="60" y="80" font-size="30">MEDVERIFY   /   FICTIONAL TRAINING SAMPLE</text><text x="60" y="185" font-size="48">${type.replaceAll("_", " ")}</text><text x="60" y="260" font-size="38">${r.fullName}</text><text x="60" y="325" font-size="32">${details[index]}</text><text x="60" y="445" fill="#a33120" font-size="30">DEMO ONLY • No legal or medical validity</text><text x="60" y="490" font-size="24">Simulated claim only. Never accept this file as proof.</text></g></svg>`,
      ),
    )
      .png()
      .toBuffer();
    const data = await upload(
      new File([Uint8Array.from(card)], "example.png", { type: "image/png" }),
      type,
      doctorId,
    );
    data.fileName = "SAMPLE_" + data.fileName;
    const doc = current
      ? await t.document.update({ where: { id: current.id }, data })
      : await t.document.create({ data });
    if (type === "DEGREE")
      await t.qualification.updateMany({
        where: { doctorId },
        data: { documentId: doc.id },
      });
    count++;
  }
  return count;
}
