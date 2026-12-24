import { expect, test, vi } from "vitest";
import { createStore } from "../lib/otp";
import { confirmed } from "../lib/application";
const email = "account@example.invalid";
test.each(["live:signup", "live:personal", "reset:abc", "codeLogin:abc"])(
  "email code alone creates one purpose-bound proof for %s",
  (scope) => {
    const store = createStore(),
      id = store.issue("", scope, email, "email", "", "123456")!;
    expect(store.consumeEmail(id, scope, email)).toBe(false);
    expect(store.verifyEmail(id, scope, email, "111111")).toBeUndefined();
    const proof = store.verifyEmail(id, scope, email, "123456")!;
    expect(proof).toBeTruthy();
    expect(proof).not.toBe(id);
    expect(store.verifyEmail(id, scope, email, "123456")).toBeUndefined();
    expect(store.consumeEmail(proof, "other", email)).toBe(false);
    expect(store.consumeEmail(proof, scope, "other@example.invalid")).toBe(
      false,
    );
    expect(store.consumeEmail(proof, scope, email)).toBe(true);
    expect(store.consumeEmail(proof, scope, email)).toBe(false);
  },
);
test("email proof expires and accepts no unverified submissions", () => {
  const store = createStore(),
    scope = "live:signup";
  const expired = store.issue("", scope, email, "email", "", "123456")!;
  const now = Date.now();
  const mock = vi.spyOn(Date, "now").mockReturnValue(now + 301000);
  try {
    expect(store.verifyEmail(expired, scope, email, "123456")).toBeUndefined();
    const id = store.issue("", scope, email, "email", "", "123456")!;
    const proof = store.verifyEmail(id, scope, email, "123456")!;
    mock.mockReturnValue(now + 1300000);
    expect(store.consumeEmail(proof, scope, email)).toBe(false);
  } finally {
    mock.mockRestore();
  }
  expect(
    confirmed(
      {
        contactMode: "live",
        confirmedAt: new Date().toISOString(),
        phoneType: "Personal",
        verificationMethod: "email",
        phoneVerified: false,
      },
      "live",
    ),
  ).toBe(true);
});
