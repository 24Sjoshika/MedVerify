import { hostedWorker } from "./hostedWorker";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";

export class EvidenceError extends Error {}
export async function validateEvidence(bytes: Buffer, ext: string) {
  try {
    if (ext === "pdf") {
      if (!/%%EOF\s*$/.test(bytes.subarray(-1024).toString("latin1")))
        throw Error();
      const doc = await PDFDocument.load(bytes, {
        throwOnInvalidObject: true,
        updateMetadata: false,
      });
      if (doc.getPageCount() < 1 || doc.getPageCount() > 25 || doc.isEncrypted)
        throw Error();
      const blocked = new Set([
        "JS",
        "JavaScript",
        "OpenAction",
        "AA",
        "EmbeddedFiles",
        "EmbeddedFile",
        "Launch",
        "RichMedia",
        "XFA",
        "SubmitForm",
        "GoToR",
        "ImportData",
      ]);
      for (const [, obj] of doc.context.enumerateIndirectObjects()) {
        if (obj instanceof PDFDict)
          for (const [k, v] of obj.entries()) {
            if (
              blocked.has(k.decodeText()) ||
              (v instanceof PDFName && blocked.has(v.decodeText()))
            )
              throw Error();
          }
      }
    } else {
      const img = sharp(bytes, {
        limitInputPixels: 20000000,
        failOn: "warning",
      });
      const meta = await img.metadata();
      if (
        meta.format !== (ext === "png" ? "png" : "jpeg") ||
        (meta.pages || 1) > 1 ||
        !meta.width ||
        !meta.height ||
        Math.min(meta.width, meta.height) < 160
      )
        throw Error();
      await img.resize(64, 64).raw().toBuffer();
    }
  } catch {
    throw new EvidenceError("format");
  }
}
// Keep only rebuilt pixels online. This is not an antivirus verdict.
export async function rebuildEvidence(bytes: Buffer, ext: string) {
  if (bytes.length > 4000000) throw new EvidenceError("size");
  await validateEvidence(bytes, ext);
  try {
    if (ext === "pdf") {
      const { pages } = JSON.parse(await hostedWorker(bytes));
      const source = await PDFDocument.load(bytes);
      if (!Array.isArray(pages) || pages.length !== source.getPageCount())
        throw Error();
      const out = await PDFDocument.create();
      for (const image of pages) {
        const jpg = await out.embedJpg(Buffer.from(image, "base64"));
        const page = out.addPage([jpg.width, jpg.height]);
        page.drawImage(jpg, {
          x: 0,
          y: 0,
          width: jpg.width,
          height: jpg.height,
        });
      }
      return Buffer.from(await out.save());
    }
    const img = sharp(bytes, { limitInputPixels: 20000000, failOn: "warning" })
      .rotate()
      .resize(2400, 2400, { fit: "inside", withoutEnlargement: true });
    const clean = await (
      ext === "jpg" ? img.jpeg({ quality: 96 }) : img.png()
    ).toBuffer();
    if (clean.length > 4000000) throw new EvidenceError("size");
    return clean;
  } catch (error) {
    if (error instanceof EvidenceError) throw error;
    throw new EvidenceError("rebuild");
  }
}

export async function scanEvidence(bytes: Buffer, ext: string) {
  if (!["jpg", "png", "pdf"].includes(ext)) throw new EvidenceError("format");
  const dir = await mkdtemp(join(tmpdir(), "medverify-"));
  try {
    const path = join(dir, "document." + ext);
    await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    const run = promisify(execFile);
    if (process.platform === "win32") {
      const tool = join(
        process.env.ProgramFiles || "C:\\Program Files",
        "Windows Defender",
        "MpCmdRun.exe",
      );
      const { stdout } = await run(
        tool,
        ["-Scan", "-ScanType", "3", "-File", path, "-DisableRemediation"],
        { windowsHide: true, timeout: 30000 },
      );
      if (!stdout.includes("found no threats")) throw Error();
    } else {
      const { stdout } = await run("clamscan", ["--no-summary", path], {
        timeout: 30000,
      });
      if (!stdout.trim().endsWith(": OK")) throw Error();
    }
  } catch {
    throw new EvidenceError("scan");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  await validateEvidence(bytes, ext);
  return "CLEAN";
}
