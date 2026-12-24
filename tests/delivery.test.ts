import { expect, test, vi } from "vitest";
import { send } from "../lib/otp";
test("Resend refusal and lost response use different verification states", async () => {
  vi.stubEnv("OTP_MODE", "live");
  vi.stubEnv("OTP_FROM", "onboarding@resend.dev");
  vi.stubEnv("RESEND_API_KEY", "fake");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          {
            message:
              "You can only send testing emails to your own email address.",
          },
          { status: 403 },
        ),
      )
      .mockRejectedValueOnce(new Error("timeout")),
  );
  try {
    const attempt = () =>
      send("", "signup", "trial@example.org", "email", "", "test-local");
    const refused = await attempt();
    expect(refused.error).toContain("Test sender restriction");
    expect(refused.id).toBeUndefined();
    const unknown = await attempt();
    expect(unknown.id).toBeTruthy();
    expect(unknown.notice).toContain("confirm email delivery");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
