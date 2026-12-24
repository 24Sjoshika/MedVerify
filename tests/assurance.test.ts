import { expect, test } from "vitest";
import { bound, demoScope, evidence } from "../lib/assurance";
test("checkboxes alone cannot pass review", () => {
  const boxes = { register: "on", degree: "on", identity: "on" };
  expect(evidence.safeParse(boxes).success).toBe(false);
  const refs = {
    ...boxes,
    councilRef: "demo-council",
    issuerRef: "demo-college",
    callRef: "demo-call",
  };
  expect(evidence.safeParse(refs).success).toBe(true);
  expect(evidence.safeParse({ ...refs, callRef: refs.issuerRef }).success).toBe(
    false,
  );
});
test("a valid demo record cannot authorize treatment or transfer to another subject", () => {
  const end = new Date(),
    p = {
      sub: "a",
      credentialId: "c",
      expiresAt: end.toISOString(),
      status: "VERIFIED",
    };
  expect(bound(p, "c", "a", end)).toBe(true);
  expect(bound(p, "c", "b", end)).toBe(false);
  expect(bound(p, "c", "a", new Date(+end + 1000))).toBe(false);
  expect(demoScope.clinicalAccess).toBe(false);
});
