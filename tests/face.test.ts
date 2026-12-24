import { test, expect, vi } from "vitest";
import {
  binding,
  currentFace,
  cameraProgress,
  createChallenge,
  validChallenge,
  clearSignals,
  faceSummary,
} from "../lib/face";
import { deliver } from "../lib/otp";
const person = {
  id: "owner",
  fullName: "Applicant",
  phone: "000",
  gender: "Other",
  dob: "2000-01-01",
  photoPath: null,
};
const docs = [{ id: "reference", sha256: "first" }];
const key = binding(person, docs);
const good = {
  movement: true,
  sameFace: true,
  reference: true,
  presentation: true,
  synthetic: true,
};
test("server challenge binds time, documents and applicant", () => {
  const c = createChallenge(key);
  expect(new Set(c.poses)).toEqual(
    new Set(["left", "right", "centre", "eyes"]),
  );
  expect(validChallenge(c, c.token, key)).toBeNull();
  c.at -= 12000;
  expect(validChallenge(c, c.token, key)).toBeTruthy();
  expect(
    validChallenge(c, c.token, binding({ ...person, id: "other" }, docs)),
  ).toBeNull();
  expect(validChallenge(c, c.token, binding(person, []))).toBeNull();
  expect(validChallenge(c, createChallenge(key).token, key)).toBeNull();
  c.at -= 91000;
  expect(validChallenge(c, c.token, key)).toBeNull();
});
test("face result invalidates on edit, missing consent or expiry", () => {
  const face = {
    version: 3,
    signals: good,
    at: Date.now(),
    binding: key,
    consent: true,
  };
  expect(currentFace({ face }, key)).toBeTruthy();
  expect(
    currentFace({ face: { ...face, version: undefined } }, key),
  ).toBeNull();
  expect(
    currentFace(
      { face },
      binding(person, [{ id: "reference", sha256: "changed" }]),
    ),
  ).toBeNull();
  expect(currentFace({ face: { ...face, consent: false } }, key)).toBeNull();
  expect(
    currentFace({ face: { ...face, at: face.at - 901000 } }, key),
  ).toBeNull();
});
test("any failed check prevents automatic clearance", () => {
  expect(clearSignals(good)).toBe(true);
  for (const name of Object.keys(good)) {
    const r = { ...good, [name]: false };
    expect(clearSignals(r)).toBe(false);
    expect(faceSummary(r)).toContain("unresolved");
  }
});
test("formal email uses the same code in text and HTML without exposing it in the subject", async () => {
  vi.stubEnv("RESEND_API_KEY", "fixture");
  vi.stubEnv("OTP_FROM", "test@example.com");
  vi.stubEnv("OTP_MODE", "live");
  const fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  try {
    await deliver("email", "test@example.com", "765432");
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.subject).not.toContain("765432");
    for (const s of [payload.text, payload.html]) {
      expect(s).toContain("765432");
      expect(s).toContain("5 minutes");
      expect(s).toContain("MedVerify");
    }
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

test("guided steps can start immediately, require no close-up, and expire", () => {
  const challenge = createChallenge(key);
  expect(challenge.poses.filter((x) => x === "closer")).toHaveLength(0);
  expect(challenge.poses.at(-1)).toBe("eyes");
  expect(validChallenge(challenge, challenge.token, key, true)).toBeTruthy();
  challenge.at -= 601000;
  expect(validChallenge(challenge, challenge.token, key, true)).toBeNull();
});

test("combined review history shows unresolved checks without restoring expired approvals", () => {
  const signals = { ...good, synthetic: false };
  const face = {
    version: 3,
    signals,
    at: Date.now() - 1000000,
    binding: key,
    consent: true,
  };
  expect(cameraProgress({ face }, key, { signals }).attempts).toBe(2);
  expect(cameraProgress({ face }, key).last?.signals.synthetic).toBe(false);
  expect(cameraProgress({ face }, "different").last).toBeNull();
  expect(
    cameraProgress({ face: { ...face, signals: good } }, key).last,
  ).toBeNull();
  expect(currentFace({ face }, key)).toBeNull();
});

import { needsImageReview } from "../lib/cameraOutcome";
test("completed checks with any unresolved signal permit submission for review only", () => {
  const inconclusive = { ...good, synthetic: false };
  expect(needsImageReview(inconclusive)).toBe(true);
  expect(clearSignals(inconclusive)).toBe(false);
  for (const k of Object.keys(good)) {
    const flagged = { ...good, [k]: false };
    expect(needsImageReview(flagged)).toBe(true);
    expect(clearSignals(flagged)).toBe(false);
  }
  expect(needsImageReview(good)).toBe(false);
  expect(needsImageReview(null)).toBe(false);
});
test("challenge rejects repeated or retired poses", () => {
  const plan = createChallenge(key);
  for (const poses of [
    ["centre", "left", "left", "eyes"],
    ["centre", "left", "closer", "right", "eyes"],
  ]) {
    expect(
      validChallenge({ ...plan, poses }, plan.token, key, true),
    ).toBeNull();
  }
});
