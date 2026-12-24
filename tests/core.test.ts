import { test, expect } from "vitest";
import { access, staff, sign, valid, digest, intact, live } from "../lib/core";
import { normalize, match, nameMatch } from "../lib/verification/match";
import { registry } from "../lib/verification/provider";
test("registry anchors and fuzzy names", () => {
  expect(normalize(" ab - 1 ")).toBe("AB1");
  expect(nameMatch("A. Rao", "Rao Asha")).toBe(true);
  expect(nameMatch("Ravi Rao", "Asha Rao")).toBe(false);
  const r = registry[0];
  expect(match({ ...r, registrationNumber: "demo-1000" }, r)).toBe("PASS");
  for (const change of [
    { status: "SUSPENDED" },
    { fullName: "Another Person" },
    { dob: "2000-01-01" },
    { registrationNumber: "123" },
    { council: "Other" },
  ])
    expect(match(r, { ...r, ...change })).toBe("FAIL");
});
test("JWS rejects changed content", async () => {
  const token = await sign({ x: 1 });
  expect(await valid(token, { x: 1 })).toBe(true);
  expect(await valid(token, { x: 2 })).toBe(false);
  expect(await valid(token + "x", { x: 1 })).toBe(false);
});
test("audit edits and omissions", () => {
  const row = { seq: 1, prevHash: "", action: "issue" },
    next = { seq: 2, prevHash: digest(row), action: "read" };
  const rows = [row, next].map((x) => ({ ...x, id: "x", hash: digest(x) }));
  expect(intact(rows)).toBe(true);
  expect(intact(rows.slice(1))).toBe(false);
  rows[0].action = "edit";
  expect(intact(rows)).toBe(false);
});
test("roles and document ownership", () => {
  expect(staff("DOCTOR")).toBe(false);
  expect(access("DOCTOR", "a", "b")).toBe(false);
  expect(access("DOCTOR", "a", "a")).toBe(true);
  expect(access("REVIEWER", "a", "b")).toBe(true);
  expect(access("PUBLIC", "a", "a")).toBe(false);
});
test("API live status precedence", () => {
  const future = new Date(Date.now() + 50000);
  expect(live("ACTIVE", "VERIFIED", future, true)).toBe("VERIFIED");
  expect(live("REVOKED", "VERIFIED", future, true)).toBe("REVOKED");
  expect(live("ACTIVE", "SUSPENDED", future, true)).toBe("SUSPENDED");
  expect(live("ACTIVE", "VERIFIED", new Date(0), true)).toBe("EXPIRED");
  expect(live("ACTIVE", "VERIFIED", future, false)).toBe("INVALID");
});
