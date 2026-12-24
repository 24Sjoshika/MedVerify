import { build } from "esbuild";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
await build({
  entryPoints: ["preview/main.tsx"],
  conditions: ["style"],
  external: ["/pose-guide.png"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  outfile: "preview-dist/site.js",
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_PREVIEW": '"true"',
  },
});
await copyFile("app/icon.svg", "preview-dist/icon.svg");
for (const route of [
  "",
  "search",
  "login",
  "signup",
  "code-login",
  "account",
]) {
  const dir = "preview-dist/" + route;
  await mkdir(dir, { recursive: true });
  await writeFile(
    dir + "/index.html",
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MedVerify | Public preview</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/site.css"><body><div id="root"></div><script src="/site.js"></script></body></html>',
  );
}
