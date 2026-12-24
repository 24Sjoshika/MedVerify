import { test, vi, expect } from "vitest";
import { pending, send, deliveryReady } from "../lib/otp";
test("Verify sends without a sender number and accepts only a matching approved check", async () => {
  const service = "VA" + "a".repeat(32),
    sid = "VE" + "b".repeat(32),
    phone = "+12025550148",
    email = "test@example.com";
  const scope = "live:signup";
  for (const [k, v] of Object.entries({
    OTP_MODE: "live",
    TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
    TWILIO_AUTH_TOKEN: "fixture",
    TWILIO_VERIFY_SERVICE_SID: service,
    TWILIO_FROM: "",
  }))
    vi.stubEnv(k, v);
  const response = (status: string, to = phone) =>
    Response.json({ service_sid: service, sid, status, to });
  const mock = vi
    .fn()
    .mockResolvedValueOnce(response("pending"))
    .mockResolvedValueOnce(response("pending"))
    .mockResolvedValueOnce(response("approved", "+12025550149"))
    .mockResolvedValueOnce(response("approved"));
  vi.stubGlobal("fetch", mock);
  try {
    expect(deliveryReady().sms).toBe(true);
    const old = pending.issue("", scope, email, "email", "", "123456")!;
    expect(pending.check(old, scope, email, "email", "", "123456")).toBe(true);
    const { id } = await send(old, scope, email, "sms", phone, "local");
    expect(id).toBeTruthy();
    expect(mock.mock.calls[0][0]).toContain("/Verifications");
    expect(mock.mock.calls[0][1].body.get("Channel")).toBe("sms");
    expect(pending.check(id!, scope, email, "sms", phone, "123456")).toBe(
      false,
    );
    const verify = () => pending.remote(id!, scope, email, phone, "654321");
    expect(await verify()).toBe(false);
    expect(mock.mock.calls[1][1].body.get("VerificationSid")).toBe(sid);
    expect(await verify()).toBe(false);
    expect(await verify()).toBe(true);
    expect(await verify()).toBe(false);
    expect(pending.take(id!, scope, email, phone)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
test("SMS failure keeps email verified and lost send receipt still allows a Twilio-approved code", async () => {
  const service = "VA" + "a".repeat(32),
    sid = "VE" + "b".repeat(32),
    phone = "+12025550149",
    email = "retry@example.com",
    scope = "live:signup";
  for (const [k, v] of Object.entries({
    OTP_MODE: "live",
    TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
    TWILIO_AUTH_TOKEN: "fixture",
    TWILIO_VERIFY_SERVICE_SID: service,
  }))
    vi.stubEnv(k, v);
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ code: 60203 }, { status: 429 }))
    .mockRejectedValueOnce(new Error("receipt timed out"))
    .mockResolvedValueOnce(
      Response.json({
        service_sid: service,
        sid,
        status: "approved",
        to: phone,
      }),
    );
  vi.stubGlobal("fetch", mock);
  try {
    const old = pending.issue("", scope, email, "email", "", "123456")!;
    expect(pending.check(old, scope, email, "email", "", "123456")).toBe(true);
    expect(
      (await send(old, scope, email, "sms", phone, "retry")).error,
    ).toContain("Wait");
    const r = await send(old, scope, email, "sms", phone, "retry");
    expect(r.id).toBeTruthy();
    expect(r.notice).toContain("received");
    expect(pending.take(r.id!, scope, email, phone)).toBe(false);
    expect(
      await pending.remote(r.id!, scope, email, phone + "1", "123456"),
    ).toBe(false);
    expect(await pending.remote(r.id!, scope, email, phone, "123456")).toBe(
      true,
    );
    expect(mock.mock.calls[2][1].body.get("To")).toBe(phone);
    expect(pending.take(r.id!, scope, email, phone)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
