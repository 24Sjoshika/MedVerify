import { test, vi, expect } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import sharp from "sharp";
import { screenApplication } from "../lib/verification/screen";
const { docs, files } = vi.hoisted(() => ({
  docs: [] as object[],
  files: new Map<string, Buffer>(),
}));
vi.mock("../lib/db", () => ({
  db: {
    doctor: {
      findUniqueOrThrow: async () => ({
        status: "PENDING",
        fullName: "Maya Sen",
        dob: "1990-04-13",
      }),
    },
    registration: {
      findMany: async () => [
        {
          council: "Test Council",
          registrationNumber: "KA123",
          qualification: "MBBS",
          registrationYear: 2018,
        },
      ],
    },
    qualification: {
      findMany: async () => [
        { degree: "MBBS", year: 2017, institution: "Test College" },
      ],
    },
    document: { findMany: async () => docs },
  },
}));
vi.mock("../lib/blob", () => ({
  readBlob: async (id: string) => files.get(id),
}));
test("real local OCR and ID portrait pipeline with in-memory fixtures", async () => {
  function add(type: string, b: Buffer) {
    const storagePath = randomUUID();
    docs.push({
      type,
      storagePath,
      sha256: createHash("sha256").update(b).digest("hex"),
      size: b.length,
      scanStatus: "CLEAN",
    });
    files.set(storagePath, b);
  }
  const photo = await sharp("public/pose-guide.png")
    .extract({ top: 0, left: 0, width: 724, height: 724 })
    .png()
    .toBuffer();
  add("SELFIE", photo);
  for (const [type, lines] of [
    ["GOV_ID", ["Maya Sen", "13/04/1990"]],
    ["DEGREE", ["Maya Sen", "MBBS", "Test College", "2017"]],
    [
      "REGISTRATION_CERTIFICATE",
      ["Maya Sen", "Test Council", "KA123", "MBBS", "2018"],
    ],
  ] as const) {
    const svg =
      '<svg width="1300" height="800" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/>' +
      lines
        .map(
          (v, i) =>
            '<text x="50" y="' +
            (125 + i * 120) +
            '" font-family="Arial" font-size="64">' +
            v +
            "</text>",
        )
        .join("") +
      "</svg>";
    const img = sharp(Buffer.from(svg));
    if (type === "GOV_ID")
      img.composite([{ input: photo, top: 30, left: 550 }]);
    add(type, await img.png().toBuffer());
  }
  const report = await screenApplication("fixture");
  expect(report.results.map((r) => [r.checkType, r.result])).toEqual([
    ["ID details", "PASS"],
    ["Degree details", "PASS"],
    ["Registration details", "PASS"],
    ["ID portrait and selfie", "PASS"],
  ]);
}, 110000);
