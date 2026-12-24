import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { db, type Tx } from "../db";
import { sha } from "../core";
import { readBlob } from "../blob";
import { evaluate } from "../vision";
import {
  compareText,
  regKey,
  finding,
  type Claims,
  type Finding,
} from "./comparison";
export async function claims(t: Tx, doctorId: string): Promise<Claims> {
  const where = { doctorId },
    orderBy = { id: "asc" as const };
  return {
    doctor: await t.doctor.findUniqueOrThrow({ where: { id: doctorId } }),
    regs: await t.registration.findMany({ where, orderBy }),
    degrees: await t.qualification.findMany({ where, orderBy }),
    docs: await t.document.findMany({ where, orderBy }),
  };
}
export const fingerprint = (c: Claims) => sha(Buffer.from(JSON.stringify(c)));
async function render(
  b: Buffer,
  n: number,
  portrait = false,
  identity = false,
) {
  const job = promisify(execFile)(
    process.execPath,
    [
      "--max-old-space-size=384",
      "vision/read.cjs",
      String(n),
      portrait ? "portrait" : identity ? "id" : "text",
    ],
    {
      windowsHide: true,
      env: {
        NODE_ENV: process.env.NODE_ENV,
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        TEMP: process.env.TEMP,
      },
      encoding: "buffer",
      timeout: 25000,
      maxBuffer: 1500000,
    },
  );
  job.child.stdin?.on("error", () => {}).end(b);
  return (await job).stdout;
}
async function bytes(f: Claims["docs"][number]) {
  if (!f || (f.scanStatus!=="CLEAN" && !(process.env.VERCEL && f.scanStatus==="SANITIZED"))) throw Error("Scan required");
  const data = await readBlob(z.uuid().parse(f.storagePath));
  if (data.length !== f.size || sha(data) !== f.sha256)
    throw Error("Integrity failure");
  return data;
}
let active = false;
export async function screenApplication(doctorId: string) {
  if (!process.env.VERCEL && active) throw Error("Document screening in progress");
  active = true;
  try {
    const c = await claims(db, doctorId);
    if (
      c.doctor.status !== "PENDING" ||
      c.docs.length !== 4 ||
      !c.regs.length ||
      !c.degrees.length
    )
      throw Error("Incomplete");
    const results: Finding[] = [];
    const deadline = Date.now() + 65000;
    for (const doc of c.docs.filter((f) => f.type !== "SELFIE")) {
      try {
        const b = await bytes(doc);
        results.push(await comparePages(b, doc, c, deadline));
      } catch {
        results.push(
          finding(
            doc.type.replaceAll("_", " "),
            "MANUAL_REVIEW",
            "Text unavailable. Inspect the source file.",
          ),
        );
      }
    }
    const label = "ID portrait and selfie";
    try {
      const selfie = await bytes(c.docs.find((f) => f.type === "SELFIE")!);
      const id = await render(
        await bytes(c.docs.find((f) => f.type === "GOV_ID")!),
        1,
        true,
      );
      const match = await evaluate(
        [],
        [
          new File([new Uint8Array(id)], "portrait.jpg", {
            type: "image/jpeg",
          }),
        ],
        selfie,
      );
      if (!("issuerMatch" in match)) throw Error();
      results.push(
        match.issuerMatch
          ? finding(
              label,
              "PASS",
              "The uploaded portrait resembles the selfie. Source unconfirmed.",
            )
          : finding(
              label,
              "MANUAL_REVIEW",
              "Portrait similarity below threshold. Check the uploaded ID and selfie.",
            ),
      );
    } catch {
      results.push(
        finding(
          label,
          "MANUAL_REVIEW",
          "Could not compare a single clear portrait on the first ID page.",
        ),
      );
    }
    return { key: fingerprint(c), results };
  } finally {
    active = false;
  }
}
export async function duplicates(t: Tx, c: Claims) {
  const others = { doctorId: { not: c.doctor.id } };
  const reused = await t.document.count({
    where: { ...others, sha256: { in: c.docs.map((x) => x.sha256) } },
  });
  const keys = c.regs.map(regKey);
  const collision =
    new Set(keys).size !== keys.length ||
    (
      await t.registration.findMany({
        where: others,
        select: { registrationNumber: true, council: true },
      })
    ).some((r) => keys.includes(regKey(r)));
  return reused || collision
    ? finding(
        "Duplicate screening",
        "MANUAL_REVIEW",
        "Possible repeated evidence or registration. Staff confirmation required.",
      )
    : finding(
        "Duplicate screening",
        "PASS",
        "No repeated file hash or council registration detected.",
      );
}

export async function comparePages(
  b: Buffer,
  doc: Claims["docs"][number],
  c: Claims,
  deadline = Date.now() + 65000,
) {
  let pages = 1;
  const parsed = [];
  for (let n = 1; n <= Math.min(pages, 4); n++) {
    if (Date.now() > deadline) throw Error();
    const r = z
      .object({
        pages: z.number().int().positive(),
        text: z.string(),
        confidence: z.number(),
      })
      .parse(
        JSON.parse(
          (await render(b, n, false, doc.type === "GOV_ID")).toString(),
        ),
      );
    pages = r.pages;
    parsed.push(r);
  }
  const row = compareText(
    doc.type,
    parsed.map((x) => x.text).join("\n"),
    Math.min(...parsed.map((x) => x.confidence)),
    c,
  );
  return pages > 4 && row.result === "PASS"
    ? finding(
        row.checkType,
        "MANUAL_REVIEW",
        "Only the first four pages were read. Check all pages.",
      )
    : row;
}
