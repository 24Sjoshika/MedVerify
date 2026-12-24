import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { sha } from "./core";
import type { Doctor, Document } from "@prisma/client";
export const signals = z.object({
  movement: z.boolean(),
  sameFace: z.boolean(),
  reference: z.boolean(),
  presentation: z.boolean(),
  synthetic: z.boolean(),
});
export type Signals = z.infer<typeof signals>;
const faceRecord = z.object({
  version: z.literal(3).optional(),
  flagged: z.array(z.string()).optional(),
  missing: z.array(z.string()).optional(),
  at: z.number(),
  binding: z.string(),
  signals,
  consent: z.literal(true),
});
const challenges = z.object({
  approved: z.array(z.string()).max(8).default([]),
  token: z.uuid(),
  at: z.number(),
  binding: z.string(),
  poses: z.array(z.enum(["centre", "left", "right", "eyes"])).length(4),
});
export function createChallenge(binding: string) {
  const moves = ["left", "right"];
  for (let i = moves.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [moves[i], moves[j]] = [moves[j], moves[i]];
  }
  return {
    token: randomUUID(),
    at: Date.now(),
    binding,
    poses: ["centre", ...moves, "eyes"],
  };
}
export function binding(
  d: Pick<Doctor, "id" | "fullName" | "dob" | "phone" | "gender" | "photoPath">,
  docs: Pick<Document, "id" | "sha256">[],
) {
  return sha(
    JSON.stringify([
      d.id,
      d.fullName,
      d.dob,
      d.phone,
      d.gender,
      d.photoPath,
      docs.map((x) => x.id + ":" + x.sha256).sort(),
    ]),
  );
}
export function validChallenge(
  value: unknown,
  token: string,
  key: string,
  guided = false,
) {
  const r = challenges.safeParse(value);
  if (
    !r.success ||
    r.data.poses[0] !== "centre" ||
    new Set(r.data.poses).size !== 4 ||
    r.data.poses[3] !== "eyes" ||
    r.data.token !== token ||
    r.data.binding !== key ||
    (!guided && Date.now() - r.data.at < 11500) ||
    Date.now() - r.data.at > (guided || r.data.approved.length ? 600000 : 90000)
  )
    return null;
  return r.data;
}
export function metadata(x: unknown) {
  return z.record(z.string(), z.json()).safeParse(x).data || {};
}
export function currentFace(value: unknown, key: string) {
  const r = faceRecord.safeParse(metadata(value).face);
  return r.success &&
    (r.data.version === 3 || !r.data.signals.movement) &&
    r.data.binding === key &&
    r.data.at <= Date.now() &&
    r.data.at > Date.now() - 900000
    ? r.data
    : null;
}
export function clearSignals(x: Signals) {
  return Object.values(signals.parse(x)).every(Boolean);
}
export function faceSummary(x: Signals) {
  const names = {
    movement: "movement sequence",
    sameFace: "face consistency",
    reference: "selfie comparison",
    presentation: "print or replay screening",
    synthetic: "synthetic image screening",
  };
  const flagged = (Object.keys(names) as (keyof Signals)[])
    .filter((k) => !x[k])
    .map((k) => names[k]);
  return flagged.length
    ? "Automatic check unresolved — " + flagged.join(", ")
    : "Automatic camera and selfie checks passed.";
}

// Show unresolved outcomes for the same case without extending the lifetime of any pass.
export function cameraProgress(value: unknown, key: string, prior?: unknown) {
  const draft = metadata(value);
  const record = faceRecord.safeParse(draft.face);
  const failed =
    record.success &&
    record.data.binding === key &&
    !clearSignals(record.data.signals)
      ? record.data
      : null;
  const fresh = currentFace(value, key);
  const priorSignals = signals.safeParse(metadata(prior).signals);
  const previous =
    priorSignals.success && !clearSignals(priorSignals.data)
      ? priorSignals.data
      : null;
  const count =
    draft.attemptKey === key && typeof draft.failedAttempts === "number"
      ? draft.failedAttempts
      : 0;
  return {
    last: fresh ?? failed,
    prior: previous,
    attempts: Math.min(2, Math.max(count, failed ? 1 : 0) + (previous ? 1 : 0)),
  };
}
