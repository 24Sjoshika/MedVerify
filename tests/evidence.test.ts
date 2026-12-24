import { expect, test, vi } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import sharp from "sharp";
import { validateEvidence } from "../lib/screenFile";
import { requestSms } from "../lib/twilio";
test("accepts static PDFs and blocks active actions", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  await validateEvidence(Buffer.from(await doc.save()), "pdf");
  doc.catalog.set(PDFName.of("OpenAction"), PDFName.of("Test"));
  await expect(
    validateEvidence(Buffer.from(await doc.save()), "pdf"),
  ).rejects.toThrow("format");
});
test("rejects damaged files and incorrect image formats", async () => {
  const image = await sharp({
    create: { width: 180, height: 210, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await validateEvidence(image, "png");
  await expect(validateEvidence(image, "jpg")).rejects.toThrow("format");
  await expect(validateEvidence(image.subarray(0, 16), "png")).rejects.toThrow(
    "format",
  );
});
test("Twilio sends only approved template identifiers and handles restricted destinations", async () => {
  const template = "HJ" + "b".repeat(32);
  const mock = vi
    .fn()
    .mockResolvedValue(Response.json({ code: 21608 }, { status: 400 }));
  vi.stubGlobal("fetch", mock);
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC" + "c".repeat(32));
  vi.stubEnv("TWILIO_AUTH_TOKEN", "test");
  vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VA" + "d".repeat(32));
  try {
    vi.stubEnv("TWILIO_VERIFY_TEMPLATE_SID", "invalid");
    await expect(requestSms("+12025550149")).rejects.toThrow("template");
    expect(mock).not.toHaveBeenCalled();
    vi.stubEnv("TWILIO_VERIFY_TEMPLATE_SID", template);
    await expect(requestSms("+12025550149")).rejects.toThrow(
      "MedVerify cannot send an SMS",
    );
    expect(mock.mock.calls[0][1].body.get("TemplateSid")).toBe(template);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

import { assess } from "../lib/verification/assessment";
test("missing, mock or repeated authority checks cannot count as complete", () => {
  const reg = {
    checkType: "Registration / A",
    provider: "authority",
    result: "PASS",
  };
  const checks = [
    reg,
    { ...reg, checkType: "Identity / holder" },
    { ...reg, checkType: "Degree / B" },
  ];
  expect(assess(checks, 1, 1, 4, true, false).clinicalAccess).toBe(false);
  expect(assess(checks, 1, 1, 4, true, false).summary).toContain(
    "Issuance disabled",
  );
  expect(assess([...checks, reg], 2, 1, 4, true, false).registry).toContain(
    "Pending",
  );
  expect(
    assess(
      checks.map((x) => ({ ...x, provider: "mock" })),
      1,
      1,
      4,
      true,
      false,
    ).identity,
  ).toContain("Pending");
  expect(assess(checks, 1, 1, 4, false, false).summary).toContain("Camera");
  expect(assess(checks, 1, 1, 2, true, false).summary).toContain("screening");
});
