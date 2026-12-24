import { expect, test, vi } from "vitest";
import { contact } from "../lib/contact";
import { deliver, createStore, mode, deliveryReady, send } from "../lib/otp";
const input = {
  country: "US",
  phone: "2025550148",
  gender: "Other",
  phoneType: "Personal",
};
const app = { ...contact.parse(input), email: "example@example.com" };
test("required contact fields and national phone validation", () => {
  expect(app.phone).toBe("+12025550148");
  for (const key of Object.keys(input))
    expect(contact.safeParse({ ...input, [key]: "" }).success).toBe(false);
  expect(contact.safeParse({ ...input, phone: "123" }).success).toBe(false);
});
test("email precedes SMS, both checks bind to exact contacts and are single-use", () => {
  const s = createStore(),
    e = app.email,
    p = app.phone;
  expect(s.issue("", "demo", e, "sms", p, "222222")).toBeUndefined();
  const a = s.issue("", "demo", e, "email", "", "111111")!;
  expect(s.issue(a, "demo", e, "sms", p, "222222")).toBeUndefined();
  expect(s.check(a, "demo", e, "email", "", "111111")).toBe(true);
  expect(s.take(a, "demo", e, p)).toBe(false);
  const b = s.issue(a, "demo", e, "sms", p, "222222")!;
  expect(s.check(b, "demo", e, "sms", p, "111111")).toBe(false);
  expect(s.check(b, "demo", e, "sms", p, "222222")).toBe(true);
  expect(s.take(b, "demo", e, p + "1")).toBe(false);
  expect(s.take(b, "demo", "other@example.com", p)).toBe(false);
  expect(s.take(b, "live", e, p)).toBe(false);
  expect(s.take(b, "demo", e, p)).toBe(true);
  expect(s.take(b, "demo", e, p)).toBe(false);
});
test("attempt limit, expiry and resend", () => {
  const s = createStore(),
    e = app.email;
  const create = (old = "") => s.issue(old, "demo", e, "email", "", "123456")!;
  const check = (id: string) => s.check(id, "demo", e, "email", "", "123456");
  const a = create(),
    b = create(a);
  expect(check(a)).toBe(false);
  for (let n = 0; n < 5; n++) s.check(b, "demo", e, "email", "", "000000");
  expect(check(b)).toBe(false);
  const c = create();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301000);
  try {
    expect(check(c)).toBe(false);
  } finally {
    clock.mockRestore();
  }
});
test("delivery adapters call only the requested provider and fail closed", async () => {
  const mock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", mock);
  for (const [k, v] of Object.entries({
    OTP_MODE: "live",
    RESEND_API_KEY: "fixture",
    OTP_FROM: "test@example.com",
    TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
    TWILIO_AUTH_TOKEN: "fixture",
    TWILIO_FROM: "+12025550142",
  }))
    vi.stubEnv(k, v);
  try {
    await deliver("email", app.email, "123456");
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][0]).toContain("api.resend.com");
    await deliver("sms", app.phone, "654321");
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock.mock.calls[1][0]).toContain("api.twilio.com");
    mock.mockResolvedValueOnce({ ok: false });
    await expect(deliver("sms", app.phone, "111111")).rejects.toThrow();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

test("missing sender credentials never fall back to console delivery", async () => {
  for (const k of [
    "OTP_MODE",
    "RESEND_API_KEY",
    "OTP_FROM",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_FROM",
  ])
    vi.stubEnv(k, undefined);
  try {
    expect(mode()).toBe("live");
    expect(deliveryReady()).toEqual({ email: false, sms: false });
    expect(
      (await send("", "live:signup", app.email, "email", "", "test")).error,
    ).toContain("not configured");
  } finally {
    vi.unstubAllEnvs();
  }
});
