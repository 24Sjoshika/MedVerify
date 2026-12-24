export const normalize = (s: string) => s.toUpperCase().replace(/[\s-]/g, "");
export type Claim = {
  fullName: string;
  dob: string;
  council: string;
  registrationNumber: string;
};
export function nameMatch(a: string, b: string) {
  const tokens = (s: string) =>
    s.toLowerCase().replaceAll(".", "").trim().split(/\s+/);
  const x = tokens(a),
    y = tokens(b);
  let score = 0,
    exact = false;
  for (const t of x.sort((a, b) => b.length - a.length)) {
    let i = y.indexOf(t);
    if (i >= 0) {
      score++;
      if (t.length > 1) exact = true;
    } else {
      i = y.findIndex(
        (u) => u[0] === t[0] && Math.min(t.length, u.length) === 1,
      );
      if (i >= 0) score += 0.8;
    }
    if (i >= 0) y.splice(i, 1);
  }
  return exact && score / Math.max(x.length, tokens(b).length) >= 0.85;
}
export function match(a: Claim, b: Claim & { status: string }) {
  return normalize(a.registrationNumber) === normalize(b.registrationNumber) &&
    a.council === b.council &&
    a.dob === b.dob &&
    nameMatch(a.fullName, b.fullName) &&
    b.status === "ACTIVE"
    ? "PASS"
    : "FAIL";
}
