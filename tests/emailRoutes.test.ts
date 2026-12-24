import { test, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import { POST } from "../app/action/route";
import { pending } from "../lib/otp";
const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  mail: vi.fn(),
  findUser: vi.fn(),
  created: vi.fn(),
  update: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => ({ value: state.jar.get(k) }),
    set: (k: string, v: string) => state.jar.set(k, v),
    delete: (k: string) => state.jar.delete(k),
  }),
}));
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: state.mail }) },
}));
vi.mock("../lib/recovery", () => ({
  recovery: async (email: string, purpose: string) => ({
    scope: purpose + ":fixture",
    user: { email, id: "fixture", updatedAt: new Date() },
  }),
}));
vi.mock("../lib/auth", () => ({
  login: z.object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(12),
  }),
  signIn: async (_: string, data: { email: string; proof?: string }) => {
    if (
      data.proof &&
      !pending.consumeEmail(data.proof, "codeLogin:fixture", data.email)
    )
      throw Error("Invalid proof");
  },
}));
vi.mock("../lib/db", () => ({
  base: () => "http://localhost:3000",
  db: {
    user: { update: state.update, findUnique: state.findUser },
    $transaction: async (fn: (t: unknown) => Promise<void>) =>
      fn({
        user: { create: async () => ({ id: "fixture" }) },
        doctor: { create: state.created },
      }),
  },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  state.jar.clear();
});
test.each(["signup", "reset", "codeLogin"])(
  "%s completes via email without any SMS request",
  async (purpose) => {
    vi.stubEnv("MV_GMAIL", "sender@example.invalid");
    vi.stubEnv("MV_GMAIL_PASS", "fixture");
    vi.stubEnv("OTP_MODE", "live");
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const email = purpose.toLowerCase() + "@example.org";
    const post = (data: Record<string, string>) =>
      POST(
        new Request("http://localhost:3000/action", {
          method: "POST",
          headers: { origin: "http://localhost:3000" },
          body: new URLSearchParams({ email, purpose, ...data }),
        }),
      );
    expect(
      (await post({ op: "otp", channel: "sms", task: "send" })).status,
    ).toBe(400);
    expect(
      (await post({ op: "otp", channel: "email", task: "send" })).status,
    ).toBe(200);
    const code = state.mail.mock.calls.at(-1)![0].text.match(/\b\d{6}\b/)[0];
    expect(
      (await post({ op: "otp", channel: "email", task: "check", code })).status,
    ).toBe(200);
    const res = await post({
      op: purpose,
      phone: "2025550148",
      country: "US",
      phoneType: "Personal",
      gender: "Other",
      password: "fixture-password",
    });
    expect(res.headers.get("location")).toContain(
      purpose === "signup"
        ? "/apply/personal"
        : purpose === "reset"
          ? "/login?changed=1"
          : "/account",
    );
    if (purpose === "signup")
      expect(state.created.mock.calls[0][0].data.draft.phoneVerified).toBe(
        false,
      );
    expect(network).not.toHaveBeenCalled();
  },
);

test("existing signup stops before issuing or sending an email code", async () => {
  state.findUser.mockResolvedValueOnce({ id: "existing" });
  const previous = state.mail.mock.calls.length;
  const response = await POST(
    new Request("http://localhost:3000/action", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
      body: new URLSearchParams({
        op: "otp",
        channel: "email",
        purpose: "signup",
        task: "send",
        email: " Existing@Example.org ",
      }),
    }),
  );
  expect(state.findUser).toHaveBeenLastCalledWith({
    where: { email: "existing@example.org" },
    select: { id: true },
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "ACCOUNT_EXISTS",
    reset: true,
    error: expect.stringContaining("sign in"),
  });
  expect(state.mail.mock.calls.length).toBe(previous);
  expect(state.jar.size).toBe(0);
});
