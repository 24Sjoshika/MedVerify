import { authorityCheck } from "./authority";
import { match, normalize, type Claim } from "./match";
export const registry = [
  "Asha Rao",
  "Ravi Shah",
  "Anita Das",
  "Kiran Roy",
  "Mira Sen",
  "Anil Jain",
  "Neha Patel",
].map((n, i) => ({
  fullName: "Demo " + n,
  council: "Demo Council",
  registrationNumber: "DEMO100" + i,
  status: i === 3 ? "SUSPENDED" : "ACTIVE",
  dob: "1990-01-01",
}));
type Result = { result: "PASS" | "FAIL" | "MANUAL_REVIEW"; message: string };
export interface VerificationProvider {
  name: string;
  checkRegistration(input: Claim): Promise<Result>;
  checkDocument(input: string): Promise<Result>;
  checkIdentity(input: string): Promise<Result>;
}
const manual = (message: string): Result => ({
  result: "MANUAL_REVIEW",
  message,
});
export class ManualProvider implements VerificationProvider {
  name = "manual";
  async checkRegistration(input: Claim) {
    return manual(
      "Confirm active status, year, name and DOB with " +
        input.council +
        " for " +
        input.registrationNumber,
    );
  }
  async checkDocument(input: string) {
    return manual(
      "Confirm issuer, name and award year on " +
        input +
        " with issuing institution",
    );
  }
  async checkIdentity(input: string) {
    return manual(
      "Use a live challenge and independently sourced issuer photo. Confirm name and birth date for " +
        input,
    );
  }
}
export class MockRegistryProvider extends ManualProvider {
  name = "mock";
  async checkRegistration(input: Claim): Promise<Result> {
    const r = registry.find(
      (x) =>
        x.registrationNumber === normalize(input.registrationNumber) &&
        x.council === input.council,
    );
    return {
      result: r ? match(input, r) : "FAIL",
      message: r ? "Demo register • " + r.status : "No demo entry",
    };
  }
}
export class AuthorityProvider extends ManualProvider {
  name = "authority";
}
export function provider(): VerificationProvider {
  const mode =
    process.env.VERIFICATION_PROVIDER ||
    (process.env.MEDVERIFY_POSTGRES_URL ? "manual" : "mock");
  if (mode === "authority") return new AuthorityProvider();
  if (mode === "manual") return new ManualProvider();
  if (mode === "mock" && !process.env.MEDVERIFY_POSTGRES_URL)
    return new MockRegistryProvider();
  throw Error("Invalid verification configuration");
}
export { authorityCheck };
