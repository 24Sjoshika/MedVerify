import { afterEach, beforeEach, test, vi, expect } from "vitest";
import { pending, send } from "../lib/otp";
import { routesToFast2SMS } from "../lib/fast2sms";
const phone = "+919876543210",
  email = "signup@example.invalid",
  scope = "live:signup";
beforeEach(() => {
  vi.stubEnv("OTP_MODE", "live");
  vi.stubEnv("FAST2SMS_API_KEY", "fixture");
  vi.stubEnv("FAST2SMS_OTP_ID", "123");
  vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VA" + "a".repeat(32));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function emailProof() {
  const id = pending.issue("", scope, email, "email", "", "000001")!;
  expect(pending.check(id, scope, email, "email", "", "000001")).toBe(true);
  return id;
}
test("Indian SMS is bound to one verified email and phone, not Twilio", async () => {
  const api = vi
    .fn()
    .mockResolvedValue(
      Response.json({ return: true, status_code: 200, request_id: "request" }),
    );
  vi.stubGlobal("fetch", api);
  const { id } = await send(
    emailProof(),
    scope,
    email,
    "sms",
    phone,
    "local-fast",
  );
  expect(id).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
  const [url, options] = api.mock.calls[0];
  expect(url).toBe("https://www.fast2sms.com/dev/otp/send");
  expect(options.headers.Authorization).toBe("fixture");
  const data = JSON.parse(options.body);
  expect(data).toMatchObject({
    mobile: phone.slice(3),
    otp_id: "123",
    otp_length: 6,
    otp_expiry: 5,
  });
  expect(data.otp).toMatch(/^\d{6}$/);
  expect(pending.check(id!, scope, email, "sms", phone + "1", data.otp)).toBe(
    false,
  );
  expect(pending.check(id!, scope, email, "sms", phone, "000000")).toBe(false);
  expect(pending.check(id!, scope, email, "sms", phone, data.otp)).toBe(true);
  expect(pending.take(id!, scope, email, phone)).toBe(true);
  expect(pending.take(id!, scope, email, phone)).toBe(false);
});
test("provider decline preserves email and never sends a duplicate via Twilio", async () => {
  const api = vi
    .fn()
    .mockResolvedValue(Response.json({ return: false, status_code: 400 }));
  vi.stubGlobal("fetch", api);
  const old = emailProof();
  const result = await send(
    old,
    scope,
    email,
    "sms",
    phone,
    "local-fast-reject",
  );
  expect(result.error).toBeTruthy();
  expect(result.id).toBeUndefined();
  expect(pending.emailVerified(old, scope, email)).toBe(true);
  expect(pending.take(old, scope, email, phone)).toBe(false);
  expect(api).toHaveBeenCalledTimes(1);
});
test("other countries and unconfigured Indian accounts keep their previous routing", () => {
  expect(routesToFast2SMS("+12025550123")).toBe(false);
  vi.stubEnv("FAST2SMS_API_KEY", "");
  expect(routesToFast2SMS(phone)).toBe(false);
});
