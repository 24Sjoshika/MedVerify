import { z } from "zod";
import { sha } from "./core";
export const demoScope = {
  environment: "DEMO",
  clinicalAccess: false,
  reason: "DEMO_ONLY",
} as const;
export const promptFor = (id: string) =>
  "Read " +
  sha(id).slice(0, 8).toUpperCase() +
  " aloud and respond to a new unscripted question.";
const ref = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{4,59}$/)
  .refine((x) => !/[0-9]{12}/.test(x));
export const evidence = z
  .object({
    register: z.literal("on"),
    degree: z.literal("on"),
    identity: z.literal("on"),
    councilRef: ref,
    issuerRef: ref,
    callRef: ref,
  })
  .refine((x) => new Set([x.councilRef, x.issuerRef, x.callRef]).size === 3);
export function bound(
  payload: unknown,
  id: string,
  subject: string,
  expiry: Date,
) {
  const p = z
    .object({
      credentialId: z.string(),
      sub: z.string(),
      expiresAt: z.string(),
      status: z.literal("VERIFIED"),
    })
    .safeParse(payload);
  return (
    p.success &&
    p.data.credentialId === id &&
    p.data.sub === subject &&
    p.data.expiresAt === expiry.toISOString()
  );
}
