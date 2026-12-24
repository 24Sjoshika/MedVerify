import { test, expect } from "vitest";
import { reviewRows, differences } from "../lib/review";
import { types } from "../lib/files";
import { registry } from "../lib/verification/provider";
test("explain a mismatch without returning the registry identity", () => {
  expect(
    differences({
      ...registry[6],
      fullName: "Example Person",
      dob: "1991-01-01",
    }),
  ).toEqual(["name", "date of birth"]);
  expect(differences(registry[6])).toEqual([]);
});
test("approval needs all files accessed and marked consistent", () => {
  const files = types.map((type) => ({ type, id: type }));
  const inputs = Object.fromEntries(
    types.map((type) => ["review_" + type, "PASS"]),
  );
  expect(reviewRows(files, inputs, true, types)).toHaveLength(4);
  expect(() => reviewRows(files, inputs, true, types.slice(1))).toThrow();
  expect(() => reviewRows(files.slice(1), inputs, true, types)).toThrow();
  expect(() =>
    reviewRows(files, { ...inputs, review_DEGREE: "FAIL" }, true, types),
  ).toThrow();
  expect(
    reviewRows(files, { review_DEGREE: "FAIL" }, false, ["DEGREE"]).find(
      (x) => x.type === "DEGREE",
    )?.result,
  ).toBe("FAIL");
});
