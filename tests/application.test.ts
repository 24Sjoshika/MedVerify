import { test, expect } from "vitest";
import { columns, confirmed } from "../lib/application";
test("older contacts and demo codes cannot pass a live gate", () => {
  const data = {
    contactMode: "demo",
    confirmedAt: new Date().toISOString(),
    phoneType: "Personal",
  };
  expect(confirmed(null, "demo")).toBe(false);
  expect(confirmed({ ...data, contactMode: "legacy" }, "demo")).toBe(false);
  expect(confirmed(data, "demo")).toBe(true);
  expect(confirmed(data, "live")).toBe(false);
});
test("repeatable fields preserve row order and reject missing columns", () => {
  const f = new FormData();
  for (const n of ["A", "B"]) {
    f.append("council", n);
    f.append("registrationNumber", n + "01");
  }
  expect(columns(f, ["council", "registrationNumber"])).toEqual([
    ["A", "A01"],
    ["B", "B01"],
  ]);
  f.delete("council");
  expect(() => columns(f, ["council", "registrationNumber"])).toThrow();
});
