import { createHash, randomUUID } from "node:crypto";
import { importSPKI, jwtVerify } from "jose";
import { z } from "zod";

const requirements = {
  registry: [
    "active",
    "document",
    "goodStanding",
    "council",
    "registrationNumber",
    "registrationYear",
    "qualification",
    "fullName",
    "dob",
  ],
  identity: ["issuerVerified", "fullName", "dob", "document", "holderMatch"],
  degree: [
    "issuerVerified",
    "fullName",
    "degree",
    "institution",
    "year",
    "document",
  ],
} as const;
type Kind = keyof typeof requirements;
export async function authorityCheck(
  kind: Kind,
  claims: Record<string, string | number>,
) {
  const unavailable = {
    result: "MANUAL_REVIEW",
    message:
      "Authoritative confirmation unavailable. Verification remains pending.",
  };
  try {
    const endpoint = new URL(process.env.AUTHORITY_URL!);
    const token = process.env.AUTHORITY_TOKEN;
    if (
      endpoint.protocol !== "https:" ||
      !token ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      !claims.document
    )
      return unavailable;
    const key = await importSPKI(
      process.env.AUTHORITY_PUBLIC_KEY!.replaceAll(
        String.raw`\n`,
        String.fromCharCode(10),
      ),
      "ES256",
    );
    const nonce = randomUUID();
    const body = JSON.stringify({ kind, nonce, claims });
    const hash = createHash("sha256").update(body).digest("hex");
    const res = await fetch(endpoint, {
      method: "POST",
      body,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return unavailable;
    const { payload } = await jwtVerify(
      z
        .string()
        .max(12000)
        .parse(await res.text()),
      key,
      {
        algorithms: ["ES256"],
        issuer: endpoint.origin,
        audience: "medverify",
        maxTokenAge: 120,
        requiredClaims: ["exp", "iat"],
      },
    );
    if (
      payload.kind !== kind ||
      payload.nonce !== nonce ||
      payload.requestHash !== hash ||
      payload.consent !== true
    )
      return unavailable;
    const reference = z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .parse(payload.reference);
    const checks = z.record(z.string(), z.boolean()).parse(payload.checks);
    if (requirements[kind].some((k) => checks[k] === false))
      return { result: "FAIL", message: "Issuer mismatch", reference };
    if (!requirements[kind].every((k) => checks[k] === true))
      return unavailable;
    return {
      result: "PASS",
      message: "Confirmed by authorised service",
      reference,
    };
  } catch {
    return unavailable;
  }
}
