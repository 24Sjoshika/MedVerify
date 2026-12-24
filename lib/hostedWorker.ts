import { createHmac } from "node:crypto";
export async function hostedWorker(body: string | Buffer) {
  const secret = process.env.BLOB_KEY;
  const base = new URL(process.env.BASE_URL || "");
  if (
    !secret ||
    secret.length !== 64 ||
    base.protocol !== "https:" ||
    base.origin !== process.env.AUTH_URL
  )
    throw Error("Missing worker configuration");
  const stamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret)
    .update("medverify-worker-v1:" + stamp + ":")
    .update(body)
    .digest("hex");
  const response = await fetch(new URL("/api/engine", base), {
    method: "POST",
    body: typeof body === "string" ? body : new Uint8Array(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(110000),
    headers: {
      "Content-Type": "application/octet-stream",
      "X-MV-Time": stamp,
      "X-MV-Signature": signature,
    },
  });
  if (!response.ok) throw Error("Screening worker unavailable");
  return response.text();
}
