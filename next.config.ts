export default {
  outputFileTracingIncludes: Object.fromEntries(
    ["/action", "/api/read-document"].map((route) => [
      route,
      [
        "./vision/read.cjs",
        "./node_modules/tesseract.js/src/**/*",
        "./node_modules/tesseract.js/package.json",
        "./node_modules/tesseract.js-core/*lstm.wasm.js",
        "./node_modules/tesseract.js-core/*.js",
        "./node_modules/tesseract.js-core/package.json",
        "./node_modules/@tesseract.js-data/eng/**/*",
        "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
        "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
        "./node_modules/@napi-rs/canvas*/**/*",
        ...[
          "bmp-js",
          "node-fetch",
          "wasm-feature-detect",
          "is-url",
          "idb-keyval",
          "regenerator-runtime",
          "zlibjs",
          "whatwg-url",
          "webidl-conversions",
          "tr46",
          "opencollective-postinstall",
        ].map((dep) => "./node_modules/" + dep + "/**/*"),
      ],
    ]),
  ),
  devIndicators: false,
  serverExternalPackages: ["@medverify/online"],
  distDir: process.env.VERCEL
    ? ".next"
    : process.env.NODE_ENV === "production"
      ? ".next-release"
      : process.env.MEDVERIFY_POSTGRES_URL
        ? ".next-online"
        : ".next",
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries({
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self' 'unsafe-inline' " +
            (process.env.NODE_ENV === "development" ? "'unsafe-eval'" : "") +
            "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          "Strict-Transport-Security": "max-age=31536000",
          "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "same-origin",
        }).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};
