import { z } from "zod";
import { types } from "./files";
import { nameMatch, normalize, type Claim } from "./verification/match";
import { registry } from "./verification/provider";
export const labels: Record<string, string> = {
  REGISTRATION_CERTIFICATE: "Registration certificate",
  DEGREE: "Degree certificate",
  GOV_ID: "Identity document",
  SELFIE: "Selfie",
  portrait: "Public portrait (optional)",
};
export const instructions: Record<string, string> = {
  REGISTRATION_CERTIFICATE:
    "Match the name, number and year against the council register. Confirm the licence is active.",
  DEGREE: "Confirm the award, institution and year directly with the issuer.",
  GOV_ID:
    "Compare name and birth date with an independently issued identity record.",
  SELFIE:
    "Compare the live applicant with an independently sourced photo. An uploaded selfie alone cannot establish identity.",
};
export function differences(a: Claim) {
  const r = registry.find(
    (x) =>
      x.council === a.council &&
      x.registrationNumber === normalize(a.registrationNumber),
  );
  if (!r) return ["council or registration number"];
  return [
    ...(!nameMatch(a.fullName, r.fullName) ? ["name"] : []),
    ...(a.dob !== r.dob ? ["date of birth"] : []),
    ...(r.status !== "ACTIVE" ? ["licence status"] : []),
  ];
}
export function reviewRows(
  files: { id: string; type: string }[],
  inputs: Record<string, unknown>,
  approve: boolean,
  opened: string[],
) {
  if (
    approve &&
    (!types.every((k) => files.some((f) => f.type === k)) ||
      files.length !== types.length)
  )
    throw Error("Incomplete evidence");
  return files.map((f) => {
    const choice = z
      .enum(["PASS", "FAIL", "MANUAL_REVIEW"])
      .parse(inputs["review_" + f.type] || "MANUAL_REVIEW");
    if (
      (approve && choice !== "PASS") ||
      (choice !== "MANUAL_REVIEW" && !opened.includes(f.id))
    )
      throw Error("Review required");
    return { id: f.id, type: f.type, result: choice };
  });
}
