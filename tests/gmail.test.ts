import { test, expect, vi } from "vitest";
import { deliver, deliveryReady } from "../lib/otp";
import { confirmed, practiceDraft } from "../lib/application";
const sendMail = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail }) },
}));
test("configured Gmail routes the OTP without Resend", async () => {
  vi.stubEnv("OTP_MODE", "live");
  vi.stubEnv("MV_GMAIL", "test@example.org");
  vi.stubEnv("MV_GMAIL_PASS", "fake");
  try {
    expect(deliveryReady().email).toBe(true);
    await deliver("email", "applicant@example.org", "126483");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "applicant@example.org",
        text: expect.stringContaining("126483"),
      }),
    );
    sendMail.mockRejectedValueOnce({ code: "EAUTH" });
    await expect(
      deliver("email", "applicant@example.org", "126483"),
    ).rejects.toThrow("Gmail rejected");
  } finally {
    vi.unstubAllEnvs();
  }
});
test("practice is local and never counts as verified contact", () => {
  const draft = { contactMode: "practice", phoneType: "Personal" };
  try {
    vi.stubEnv("NODE_ENV", "development");
    expect(practiceDraft("practice@example.com", draft)).toBe(true);
    expect(practiceDraft("other@example.com", draft)).toBe(false);
    expect(confirmed(draft, "live")).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect(practiceDraft("practice@example.com", draft)).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
});
