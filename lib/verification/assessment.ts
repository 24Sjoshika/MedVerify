type Finding = { provider: string; result: string; checkType: string };
export function assess(
  checks: Finding[],
  registrations: number,
  degrees: number,
  clean: number,
  face: boolean,
  issuerFailed: boolean,
) {
  const official = checks.filter((x) => x.provider === "authority");
  const state = (key: string, total: number) => {
    const rows = official.filter((x) => x.checkType.startsWith(key + " / "));
    if (rows.some((x) => x.result === "FAIL")) return "Mismatch";
    if (
      total > 0 &&
      rows.length === total &&
      new Set(rows.map((x) => x.checkType)).size === total &&
      rows.every((x) => x.result === "PASS")
    )
      return "Matched";
    return "Pending confirmation";
  };
  const registry = state("Registration", registrations),
    identity = state("Identity", 1),
    degree = state("Degree", degrees);
  const blocked =
    issuerFailed ||
    checks.some(
      (x) =>
        x.result === "FAIL" &&
        ["authority", "mock", "local-evidence"].includes(x.provider),
    );
  const summary = blocked
    ? "Evidence needs correction"
    : !face
      ? "Camera check unresolved"
      : clean !== 4
        ? "File screening required"
        : checks.some(
              (x) => x.provider === "local-evidence" && x.result !== "PASS",
            )
          ? "Document review required"
          : [registry, identity, degree].every((x) => x === "Matched")
            ? "Evidence matched · Issuance disabled"
            : "Awaiting issuer confirmation";
  return { summary, registry, identity, degree, clinicalAccess: false };
}
