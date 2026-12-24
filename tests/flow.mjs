import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { spawn, execFileSync } from "node:child_process";

import { join } from "node:path";
import { unlink, writeFile, mkdir } from "node:fs/promises";
import sharp from "sharp";
import { hash } from "bcryptjs";
import { setTimeout as pause } from "node:timers/promises";
const base = "http://127.0.0.1:45891";
const url = new URL(base);
const file = join(process.cwd(), ".keys", "medverify-" + randomUUID() + ".db");
const env = {
  ...process.env,
  OTP_MODE: "demo",
  AUTH_URL: base,
  AUTH_SECRET: randomUUID(),
  BASE_URL: base,
  DATABASE_URL: "file:" + file.replaceAll("\\", "/"),
  MEDVERIFY_POSTGRES_URL: "",
  VERIFICATION_PROVIDER: "manual",
  NODE_ENV: "production",
};
if (
  await fetch(base).then(
    () => true,
    () => false,
  )
)
  throw Error("Test port occupied");
await mkdir(".keys", { recursive: true });
await writeFile(file, "", { flag: "wx" });
execFileSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"],
  { env, stdio: "inherit" },
);
const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
const reviewPassword = randomUUID();
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    url.hostname,
    "-p",
    url.port,
  ],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
let code = "";
server.stdout.on("data", (d) => {
  const m = String(d).match(/Email code (\d{6})/);
  if (m) code = m[1];
});
server.stderr.on("data", () => {});
try {
  await db.user.create({
    data: {
      role: "REVIEWER",
      email: "reviewer@example.com",
      passwordHash: await hash(reviewPassword, 12),
    },
  });
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error("Build unavailable");
    if (
      await fetch(base + "/login").then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await pause(500);
  }
  const session = () => {
    const jar = new Map();
    return async (path, data, expectedStatus) => {
      const body = new FormData();
      for (const [k, v] of Object.entries(data || {}))
        for (const part of Array.isArray(v) ? v : [v]) body.append(k, part);
      const r = await fetch(base + path, {
        method: data ? "POST" : "GET",
        body: data ? body : undefined,
        redirect: "manual",
        headers: {
          origin: base,
          cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
        },
      });
      for (const s of r.headers.getSetCookie()) {
        const [k, v] = s.split(";")[0].split("=");
        jar.set(k, v);
      }
      const location = r.headers.get("location") || "";
      console.log(data?.op || path.split("?")[0], r.status, location);
      if (path === "/api/selfie")
        return { status: r.status, body: await r.json() };
      if (path === "/api/face") {
        const result = await r.json();
        assert.equal(
          r.status,
          expectedStatus ??
            (data.op === "finish" ? 409 : data.op === "pose" ? 422 : 200),
          JSON.stringify(result),
        );
        return result;
      }
      if (data?.op === "approve" && location.includes("error"))
        return "blocked";
      assert(
        !location.includes("error") &&
          !location.endsWith("/login") &&
          r.status ===
            (data?.op === "deleteFile"
              ? 204
              : data && data.op !== "otp"
                ? 303
                : 200),
      );
      if (data?.op === "otp") {
        assert.equal((await r.json()).ok, true);
        return "";
      }
      return r.text();
    };
  };
  const doc = session(),
    review = session();
  const email = randomUUID() + "@example.org",
    password = randomUUID();
  const info = {
    email,
    gender: "Female",
    phoneType: "Personal",
    country: "US",
    phone: "2025550148",
  };
  const data = { op: "otp", purpose: "signup", channel: "email", email };
  await doc("/action", { ...data, task: "send" });
  for (let i = 0; i < 30 && !code; i++) await pause(100);
  assert(code);
  await doc("/action", { ...data, task: "check", code });
  await doc("/action", { op: "signup", ...info, password });
  const fresh = session();
  await fresh("/action", { op: "login", email, password });
  await fresh("/account");
  const duplicate = await fetch(base + "/action", {
    method: "POST",
    headers: { origin: base },
    body: new URLSearchParams({ ...data, task: "send" }),
  });
  assert.equal((await duplicate.json()).code, "ACCOUNT_EXISTS");
  const forbidden = await fetch(base + "/action", {
    method: "POST",
    headers: { origin: "https://example.org" },
    body: new URLSearchParams({ op: "submit" }),
  });
  assert.equal(forbidden.status, 403);
  assert.equal(
    (await fetch(base + "/admin", { redirect: "manual" })).status,
    307,
  );
  await doc("/action", {
    op: "personal",
    fullName: "Demo Neha Patel",
    dob: "1990-01-01",
  });
  await doc("/action", {
    op: "registrations",
    council: "Demo Council",
    registrationNumber: "DEMO1006",
    registrationYear: "2015",
    qualification: "MBBS",
  });
  await doc("/action", {
    op: "qualifications",
    degree: "MBBS",
    institution: "Demo College",
    year: "2014",
  });
  const image = async (left) =>
    new File(
      [
        await sharp("public/pose-guide.png")
          .extract({ left, top: 0, width: 724, height: 724 })
          .png()
          .toBuffer(),
      ],
      "fixture.png",
      { type: "image/png" },
    );
  const blank = new File(
    [
      await sharp({
        create: { width: 600, height: 600, channels: 3, background: "white" },
      })
        .png()
        .toBuffer(),
    ],
    "blank.png",
    { type: "image/png" },
  );
  const filesPage = await doc("/apply/files");
  assert(
    !filesPage.includes('name="SELFIE"') &&
      !filesPage.includes('name="portrait"'),
  );
  assert(!filesPage.includes("Open camera"));
  const upload = {
    op: "files",
    REGISTRATION_CERTIFICATE: await image(724),
    DEGREE: await image(1448),
    GOV_ID: await image(1),
  };
  const frame = async (top, offset = 0) =>
    new File(
      [
        await sharp("public/pose-guide.png")
          .extract({ left: offset, top: 0, width: 724, height: 724 })
          .resize(650, 650)
          .extend({
            top,
            bottom: 74 - top,
            left: 37,
            right: 37,
            background: "white",
          })
          .jpeg()
          .toBuffer(),
      ],
      "camera.jpg",
      { type: "image/jpeg" },
    );
  const face = await frame(47),
    eyes = await frame(66);
  const shot = { consent: "yes", stage: "face", face };
  assert.equal((await doc("/api/selfie", { stage: "face", face })).status, 400);
  const failed = await doc("/api/selfie", {
    ...shot,
    face: new File(
      [
        await sharp(await blank.arrayBuffer())
          .jpeg()
          .toBuffer(),
      ],
      "a.jpg",
      { type: "image/jpeg" },
    ),
  });
  assert.equal(failed.status, 422);
  const first = await doc("/api/selfie", shot);
  assert.equal(first.body.ready, true, JSON.stringify(first.body.error));
  const pair = {
    ...shot,
    stage: "eyes",
    eyes,
    expiry: String(first.body.expiry),
    proof: first.body.proof,
  };
  assert.equal(
    (await doc("/api/selfie", { ...pair, proof: "invalid" })).status,
    409,
  );
  assert.equal((await doc("/api/selfie", { ...pair, eyes: face })).status, 422);
  assert.equal(await db.document.count(), 0);
  const offCentre = await doc("/api/selfie", { ...pair, eyes: await frame(0) });
  assert.equal(offCentre.status, 422);
  assert.equal(await db.document.count(), 0);
  await doc("/action", upload);
  assert.equal(await db.document.count(), 3);
  const submitPage = await doc("/apply/submit");
  assert(
    submitPage.includes("Review and submit") &&
      submitPage.includes("Finish the four camera views") &&
      !submitPage.includes("support@medverify.example"),
  );
  const start = await doc("/api/face", { op: "start", consent: "yes" });
  assert.equal(start.poses.length, 4);
  assert.deepEqual(
    new Set(start.poses),
    new Set(["centre", "right", "left", "eyes"]),
  );
  assert.equal(start.poses.at(-1), "eyes");
  const still = new File(
    [
      await sharp("public/pose-guide.png")
        .extract({ left: 0, top: 0, width: 724, height: 724 })
        .jpeg()
        .toBuffer(),
    ],
    "face.jpg",
    { type: "image/jpeg" },
  );
  const repeated = await doc("/api/face", {
    op: "pose",
    consent: "yes",
    token: start.token,
    index: "0",
    frame: [still, still],
  });
  assert.match(repeated.error, /Repeated frames/);
  const firstPose = await doc(
    "/api/face",
    {
      op: "pose",
      consent: "yes",
      token: start.token,
      index: "0",
      frame: [face, await frame(49)],
    },
    200,
  );
  assert.equal(firstPose.accepted, true);
  assert.equal(await db.document.count(), 4);
  const draft = (await db.doctor.findFirstOrThrow()).draft;
  assert.equal(
    draft.cameraReference,
    (await db.document.findFirstOrThrow({ where: { type: "SELFIE" } })).sha256,
  );
  assert.equal(draft.challenge.approved.length, 2);
  const basePair = [face, await frame(49)],
    all = [...basePair];
  for (let i = 1; i < 4; i++) {
    const p = start.poses[i],
      off = p === "left" ? 1448 : p === "right" ? 724 : 0;
    const pair =
      p === "eyes"
        ? [eyes, await frame(65)]
        : [await frame(47, off), await frame(49, off)];
    const checked = await doc(
      "/api/face",
      {
        op: "pose",
        consent: "yes",
        token: start.token,
        index: String(i),
        frame: [...basePair, ...pair],
      },
      200,
    );
    assert(checked.accepted);
    console.log("Accepted", p);
    all.push(...pair);
  }
  await pause(11500);
  const outcome = await doc(
    "/api/face",
    { op: "finish", consent: "yes", token: start.token, frame: all },
    200,
  );
  console.log("Result", outcome.signals);
  const page = await doc("/apply/submit");
  const button = page.match(
    /<button[^>]+value="(screenReview)"[^>]*>[^<]*Submit application for review/,
  );
  assert(
    button &&
      !button[0].includes("disabled") &&
      page.includes('name="consent"'),
    "Enabled submission and consent required",
  );
  assert(!Object.values(outcome.signals).every(Boolean));
  assert(!page.includes("Camera verified"));
  await doc("/action", { op: button[1], consent: "on" });
  const timeline = await doc("/account");
  assert(timeline.includes("Duplicate screening"));
  assert.equal((await db.doctor.findFirstOrThrow()).status, "UNDER_REVIEW");
  assert.equal(
    (
      await db.verificationCheck.findFirstOrThrow({
        where: { provider: "local-vision" },
      })
    ).result,
    "MANUAL_REVIEW",
  );
  const applicant = await db.doctor.findFirstOrThrow();
  const request = (await db.verificationRequest.findFirstOrThrow()).id;
  assert.equal(
    await db.verificationCheck.count({ where: { provider: "local-evidence" } }),
    5,
  );
  await review("/action", {
    op: "login",
    email: "reviewer@example.com",
    password: reviewPassword,
  });
  const id = applicant.id;
  assert((await review("/admin")).includes("Demo Neha Patel"));
  assert((await review("/admin/" + id)).includes("Duplicate screening"));
  const result = await review("/action", {
    op: "approve",
    review_REGISTRATION_CERTIFICATE: "PASS",
    review_SELFIE: "PASS",
    review_GOV_ID: "PASS",
    review_DEGREE: "PASS",
    id,
    request,
    councilRef: "demo-register",
    issuerRef: "demo-university",
    callRef: "demo-video",
    identity: "on",
    register: "on",
    degree: "on",
  });
  assert.equal(result, "blocked");
  assert(!(await doc("/account")).includes("/profile/"));
  await doc("/action", { op: "withdraw", id: request });
  await doc("/action", { op: "deleteAccount", password, confirm: "DELETE" });
  assert.equal(await db.doctor.count(), 0);
  assert.equal(await db.document.count(), 0);
  console.log(
    "PASS: isolated signup, evidence, rejection of frozen camera, blocked approval, withdrawal and deletion.",
  );
} finally {
  server.kill();
  for (const doc of await db.document.findMany())
    if (/^[0-9a-f-]{36}$/.test(doc.storagePath))
      await unlink(join("storage", doc.storagePath)).catch(() => {});
  await db.$disconnect();
  await unlink(file).catch(() => {});
}
