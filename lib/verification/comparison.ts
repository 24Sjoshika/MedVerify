import type {
  Doctor,
  Registration,
  Qualification,
  Document,
} from "@prisma/client";
export type Claims = {
  doctor: Doctor;
  regs: Registration[];
  degrees: Qualification[];
  docs: Document[];
};
export type Finding = {
  checkType: string;
  result: "PASS" | "MANUAL_REVIEW" | "FAIL";
  detail: { message: string };
};
export const finding = (
  checkType: string,
  result: Finding["result"],
  message: string,
): Finding => ({ checkType, result, detail: { message } });
const tokens = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
export function containsField(text: string, value: string) {
  const wanted = tokens(value).join("");
  if (!wanted) return false;
  const words = tokens(text);
  return words.some((_, i) => {
    let s = "";
    while (i < words.length && s.length < wanted.length) s += words[i++];
    return s === wanted;
  });
}
export const regKey = (
  r: Pick<Registration, "council" | "registrationNumber">,
) => tokens(r.council).join("") + "|" + tokens(r.registrationNumber).join("");
export function compareText(
  kind: string,
  text: string,
  confidence: number,
  { doctor, regs, degrees }: Claims,
) {
  const label =
    kind === "GOV_ID"
      ? "ID details"
      : kind === "DEGREE"
        ? "Degree details"
        : "Registration details";
  const has = (s: string | number) => containsField(text, String(s));
  if (/\b(specimen|fictional|sample document|not valid evidence)\b/i.test(text))
    return finding(
      label,
      "FAIL",
      "Sample marking detected. Supply the original or request a review.",
    );
  if (!Number.isFinite(confidence) || confidence < 70 || !text.trim())
    return finding(
      label,
      "MANUAL_REVIEW",
      "Insufficient legible text. Supply a clearer copy.",
    );
  const missing: string[] = [];
  if (kind === "DEGREE" && !degrees.length) missing.push("degree details");
  if (kind === "REGISTRATION_CERTIFICATE" && !regs.length)
    missing.push("registration details");
  if (!has(doctor.fullName.replace(/^dr\.?\s+/i, ""))) missing.push("name");
  if (kind === "GOV_ID") {
    const [y, m, d] = doctor.dob.split("-");
    if (
      !has(doctor.dob) &&
      !has([d, m, y].join("-")) &&
      !has([Number(d), Number(m), y].join("-"))
    )
      missing.push("date of birth");
  } else if (kind === "DEGREE") {
    degrees.forEach((r, i) => {
      for (const [k, v] of Object.entries({
        degree: r.degree,
        institution: r.institution,
        year: r.year,
      }))
        if (!has(v)) missing.push(k + " " + (i + 1));
    });
  } else {
    regs.forEach((r, i) => {
      for (const [k, v] of Object.entries({
        council: r.council,
        number: r.registrationNumber,
        year: r.registrationYear,
        qualification: r.qualification,
      }))
        if (!has(v)) missing.push(k + " " + (i + 1));
    });
  }
  return missing.length
    ? finding(
        label,
        "MANUAL_REVIEW",
        "Could not confirm " +
          missing.join(", ") +
          ". Check against the original.",
      )
    : finding(
        label,
        "PASS",
        "Text agrees with application fields. Issuer confirmation still required.",
      );
}

export function evidenceComplete(
  rows: { provider: string; checkType: string; result: string }[],
) {
  const expected = [
    "ID details",
    "Degree details",
    "Registration details",
    "ID portrait and selfie",
    "Duplicate screening",
  ];
  const local = rows.filter((r) => r.provider === "local-evidence");
  return (
    local.length === expected.length &&
    expected.every((name) =>
      local.some((r) => r.checkType === name && r.result === "PASS"),
    )
  );
}
