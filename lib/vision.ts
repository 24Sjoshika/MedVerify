import { hostedWorker } from "./hostedWorker";
import { spawn } from "node:child_process";
import { z } from "zod";
import sharp from "sharp";
import { signals } from "./face";
let active = false;
async function jpeg(input: Buffer) {
  const image = sharp(input, { limitInputPixels: 20000000, failOn: "warning" });
  const info = await image.metadata();
  if (
    !["jpeg", "png"].includes(info.format) ||
    !info.width ||
    !info.height ||
    info.width < 160 ||
    info.height < 160
  )
    throw Error("image");
  return (
    await image
      .rotate()
      .resize({
        width: 960,
        height: 960,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 94 })
      .toBuffer()
  ).toString("base64");
}
export async function evaluate(
  poses: string[],
  captures: File[],
  reference: Buffer,
) {
  if (!process.env.VERCEL && active) throw Error("busy");
  active = true;
  try {
    const frames = [];
    for (const f of captures)
      frames.push(await jpeg(Buffer.from(await f.arrayBuffer())));
    const data = JSON.stringify({
      operation:
        poses[0] === "guideFace" || poses[0] === "guideEyes"
          ? poses[0]
          : poses.length === 0
            ? captures.length
              ? "issuer"
              : "reference"
            : poses.length === 1
              ? "pose"
              : "camera",
      poses,
      frames,
      reference: await jpeg(reference),
    });
    const result = process.env.VERCEL
      ? await hostedWorker(data)
      : await new Promise<string>((resolve, reject) => {
          const worker = spawn(
            process.env.FACE_PYTHON || "python",
            ["-B", "vision/evaluate.py"],
            {
              windowsHide: true,
              timeout: 30000,
              env: {
                NODE_ENV: process.env.NODE_ENV,
                PATH: process.env.PATH,
                SystemRoot: process.env.SystemRoot,
                TEMP: process.env.TEMP,
                USERPROFILE: process.env.USERPROFILE,
                PYTHONUTF8: "1",
              },
            },
          );
          let out = "";
          worker.stdout.on("data", (b) => {
            out += b;
            if (out.length > 3000) worker.kill();
          });
          worker.stderr.resume();
          worker.on("error", reject);
          worker.stdin.on("error", reject);
          worker.on("close", (code) =>
            code === 0 ? resolve(out) : reject(Error("inference")),
          );
          worker.stdin.end(data);
        });
    return z
      .union([
        z.object({
          accepted: z.literal(true),
          eyeBox: z.array(z.number()).length(4),
        }),
        signals.extend({
          flagged: z.array(z.enum(["centre", "left", "right", "eyes"])).max(4),
          missing: z.array(z.enum(["centre", "left", "right", "eyes"])).max(4),
        }),
        z.object({ referenceReady: z.literal(true) }),
        z.object({ issuerMatch: z.boolean() }),
        z.object({ error: z.string().max(150) }),
      ])
      .parse(JSON.parse(result));
  } finally {
    active = false;
  }
}
