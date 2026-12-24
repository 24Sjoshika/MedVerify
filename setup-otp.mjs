import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { parse } from "dotenv";
if (!process.stdin.isTTY) throw Error("Run in an interactive terminal");
const path = ".env.local";
const read = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
const current = { ...parse(readFileSync(".env", "utf8")), ...parse(read()) };
const hidden = new Writable({
  write(_chunk, _enc, done) {
    done();
  },
});
const rl = createInterface({
  input: process.stdin,
  output: hidden,
  terminal: true,
});
console.log(
  "MedVerify delivery setup. Paste using Ctrl+V or right-click. Stars indicate input. Press Enter to save, or leave blank to skip. Sender settings belong to your providers, not the receiving doctor.",
);
const fast = process.argv.includes("--fast2sms");
const gmail = process.argv.includes("--gmail");
try {
  const staged = {};
  for (const [key, label, pattern] of fast
    ? [
        ["FAST2SMS_API_KEY", "Fast2SMS API key", /^[A-Za-z0-9_.-]{12,256}$/],
        [
          "FAST2SMS_OTP_ID",
          "Smart OTP SMS template ID",
          /^[A-Za-z0-9_-]{1,100}$/,
        ],
      ]
    : gmail
      ? [
          ["MV_GMAIL", "Gmail sender address", /^[a-z0-9._+-]+@gmail[.]com$/i],
          [
            "MV_GMAIL_PASS",
            "Google app password (16 characters)",
            /^[a-zA-Z0-9]{16}$/,
          ],
        ]
      : [
          ["RESEND_API_KEY", "Resend API key", /^re_[A-Za-z0-9_-]+$/],
          [
            "OTP_FROM",
            "Authorized Resend sender email",
            /^[\w.+-]+@[\w.-]+\.[a-z]+$/i,
          ],
          ["TWILIO_ACCOUNT_SID", "Twilio account SID", /^AC[a-f0-9]{32}$/i],
          ["TWILIO_AUTH_TOKEN", "Twilio auth token", /^[A-Za-z0-9_-]+$/],
          [
            "TWILIO_VERIFY_SERVICE_SID",
            "Twilio Verify service SID (VA...)",
            /^VA[a-f0-9]{32}$/i,
          ],
        ]) {
    while (true) {
      const prompt = label + (current[key] ? " (configured)" : "") + " > ";
      let length = 0;
      const mask = () => {
        const next = Math.min(24, rl.line.length);
        if (next === length) return;
        process.stdout.write(
          "\r" +
            prompt +
            "*".repeat(next) +
            " ".repeat(Math.max(0, length - next)) +
            "\r" +
            prompt +
            "*".repeat(next),
        );
        length = next;
      };
      process.stdout.write(prompt);
      const question = rl.question("");
      process.stdin.on("keypress", mask);
      let value = (await question).trim();
      process.stdin.off("keypress", mask);
      if (fast) {
        console.log();
        value = value || current[key];
        if (!value || !pattern.test(value)) {
          console.log("Enter the provider value or press Ctrl+C to cancel.");
          continue;
        }
        staged[key] = value;
        break;
      }
      if (gmail) {
        if (key === "MV_GMAIL_PASS") value = value.replace(/\s/g, "");
        if (!pattern.test(value)) {
          console.log(
            "Enter a valid Gmail address or 16-character app password.",
          );
          continue;
        }
        staged[key] = value;
        break;
      }
      console.log();
      if (!value) {
        console.log(
          current[key]
            ? "Kept the saved setting."
            : "Skipped. No value entered.",
        );
        break;
      }
      if (!pattern.test(value)) {
        console.log("Unexpected format. Try again.");
        continue;
      }
      const lines = read()
        .split(/\r?\n/)
        .filter((line) => !new RegExp("^\\s*" + key + "\\s*=").test(line));
      lines.push(key + "=" + value);
      writeFileSync(path, lines.join("\n"), { mode: 0o600 });
      current[key] = value;
      console.log("Saved " + label + " in .env.local.");
      break;
    }
  }
  if (fast) {
    const keep = read()
      .split(/\r?\n/)
      .filter(
        (line) =>
          !/^\s*(FAST2SMS_API_KEY|FAST2SMS_OTP_ID|OTP_MODE)\s*=/.test(line),
      );
    writeFileSync(
      path,
      [
        ...keep,
        "FAST2SMS_API_KEY=" + staged.FAST2SMS_API_KEY,
        "FAST2SMS_OTP_ID=" + staged.FAST2SMS_OTP_ID,
        "OTP_MODE=live",
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    console.log(
      "Saved Indian SMS settings. Restart the server and test delivery at /signup. No test SMS was sent.",
    );
  } else if (gmail) {
    const { default: mailer } = await import("nodemailer");
    try {
      await mailer
        .createTransport({
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          auth: { user: staged.MV_GMAIL, pass: staged.MV_GMAIL_PASS },
          connectionTimeout: 10000,
        })
        .verify();
    } catch {
      console.error(
        "Gmail login failed. Check your connection and Google app password. No settings changed.",
      );
      process.exit(1);
    }
    const keep = read()
      .split(/\r?\n/)
      .filter(
        (line) => !/^\s*(MV_GMAIL|MV_GMAIL_PASS|OTP_MODE)\s*=/.test(line),
      );
    writeFileSync(
      path,
      [
        ...keep,
        "MV_GMAIL=" + staged.MV_GMAIL,
        "MV_GMAIL_PASS=" + staged.MV_GMAIL_PASS,
        "OTP_MODE=live",
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    console.log(
      "Gmail authenticated. Restart npm run dev. Twilio settings unchanged.",
    );
  } else {
    const lines = read()
      .split(/\r?\n/)
      .filter((line) => !/^\s*OTP_MODE\s*=/.test(line));
    writeFileSync(path, [...lines, "OTP_MODE=live", ""].join("\n"), {
      mode: 0o600,
    });
    console.log(
      "Email settings " +
        (current.RESEND_API_KEY && current.OTP_FROM ? "present" : "missing") +
        ". SMS settings " +
        (current.TWILIO_ACCOUNT_SID &&
        current.TWILIO_AUTH_TOKEN &&
        (current.TWILIO_VERIFY_SERVICE_SID || current.TWILIO_FROM)
          ? "present"
          : "missing") +
        ". Restart npm run dev. Test delivery from /signup.",
    );
  }
} finally {
  rl.close();
}
