import { test, expect, vi, afterEach } from "vitest";
import { generateKeyPair, SignJWT, exportSPKI } from "jose";
import { createHash } from "node:crypto";
import { authorityCheck } from "../lib/verification/authority";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test("signed checks require explicit consent, exact request binding and issuer evidence", async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  vi.stubEnv("AUTHORITY_PUBLIC_KEY", await exportSPKI(publicKey));
  vi.stubEnv("AUTHORITY_TOKEN", "test");
  vi.stubEnv("AUTHORITY_URL", "https://example.invalid/verify");
  let consent = true,
    active = true,
    replay = false;
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    const { kind, nonce } = JSON.parse(body);
    return new Response(
      await new SignJWT({
        kind,
        nonce: replay ? "other" : nonce,
        requestHash: createHash("sha256").update(body).digest("hex"),
        consent,
        reference: "example",
        checks: {
          active,
          document: true,
          goodStanding: true,
          fullName: true,
          council: true,
          registrationNumber: true,
          registrationYear: true,
          qualification: true,
          dob: true,
        },
      })
        .setProtectedHeader({ alg: "ES256" })
        .setIssuedAt()
        .setExpirationTime("1m")
        .setIssuer("https://example.invalid")
        .setAudience("medverify")
        .sign(privateKey),
    );
  });
  const run = async () =>
    (await authorityCheck("registry", { document: "test" })).result;
  expect(await run()).toBe("PASS");
  active = false;
  expect(await run()).toBe("FAIL");
  consent = false;
  expect(await run()).toBe("MANUAL_REVIEW");
  consent = true;
  active = true;
  replay = true;
  expect(await run()).toBe("MANUAL_REVIEW");
});
