import { expect, test } from "vitest";
import {
  compareText,
  containsField,
  regKey,
  type Claims,
} from "../lib/verification/comparison";
import { noticeText } from "../lib/notice";
const c = {
  doctor: { fullName: "Dr. Maya Sen", dob: "1990-04-13" },
  regs: [
    {
      registrationNumber: "KA-123",
      registrationYear: 2018,
      council: "Test Council",
      qualification: "MBBS",
    },
  ],
  degrees: [{ degree: "MBBS", year: 2017, institution: "Test College" }],
} as Claims;
test("identifier matching respects word boundaries and punctuation", () => {
  expect(containsField("KA 1234", "KA-123")).toBe(false);
  expect(containsField("KA / 123", "KA-123")).toBe(true);
  expect(regKey(c.regs[0])).toEqual(
    regKey({ registrationNumber: "ka 123", council: "test-council" }),
  );
});
test("ID checks name and date, never clears poor or specimen reads", () => {
  expect(compareText("GOV_ID", "Maya Sen 13/04/1990", 90, c).result).toBe(
    "PASS",
  );
  expect(compareText("GOV_ID", "Maya Sen 13/04/1990", 20, c).result).toBe(
    "MANUAL_REVIEW",
  );
  expect(
    compareText("GOV_ID", "Maya Sen 13/04/1990 SPECIMEN", 90, c).result,
  ).toBe("FAIL");
  expect(compareText("GOV_ID", "Maya Sen 13/04/1991", 99, c).result).toBe(
    "MANUAL_REVIEW",
  );
});
test("every degree and registration must be supported", () => {
  expect(
    compareText("DEGREE", "Maya Sen MBBS Test College 2017", 91, c).result,
  ).toBe("PASS");
  expect(
    compareText("DEGREE", "Maya Sen MBBS Test College 2017", 91, {
      ...c,
      degrees: [...c.degrees, { ...c.degrees[0], degree: "MD" }],
    }).result,
  ).toBe("MANUAL_REVIEW");
  expect(
    compareText(
      "REGISTRATION_CERTIFICATE",
      "Maya Sen MBBS KA 123 Test Council 2018",
      91,
      c,
    ).result,
  ).toBe("PASS");
});
test("notification templates constrain events and keep decisions private", () => {
  for (const event of [
    "submit",
    "info",
    "reject",
    "approve",
    "revoke",
    "suspend",
    "withdraw",
  ])
    expect(noticeText(event)).toContain("/account");
  expect(() => noticeText("unknown")).toThrow();
});

import { evidenceComplete } from "../lib/verification/comparison";
test("all five distinct evidence checks must pass", () => {
  const rows = [
    "ID details",
    "Degree details",
    "Registration details",
    "ID portrait and selfie",
    "Duplicate screening",
  ].map((checkType) => ({
    checkType,
    result: "PASS",
    provider: "local-evidence",
  }));
  expect(evidenceComplete(rows)).toBe(true);
  expect(evidenceComplete([...rows.slice(1), rows[1]])).toBe(false);
  expect(
    evidenceComplete(rows.map((r) => ({ ...r, result: "MANUAL_REVIEW" }))),
  ).toBe(false);
  expect(evidenceComplete(rows.slice(1))).toBe(false);
});
