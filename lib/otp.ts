import { fastReady, routesToFast2SMS, sendIndianCode } from "./fast2sms";
import nodemailer from "nodemailer";
import { verifyEnabled, requestSms, checkSms, VerifyError } from "./twilio";
import {
  randomInt,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { allow } from "./core";
export const mode = () => process.env.OTP_MODE || "live";
export const gmailReady = () =>
  Boolean(process.env.MV_GMAIL && process.env.MV_GMAIL_PASS);
export function deliveryReady() {
  const mock = mode() === "demo";
  return {
    email:
      mock ||
      gmailReady() ||
      Boolean(
        process.env.RESEND_API_KEY?.trim() && process.env.OTP_FROM?.trim(),
      ),
    sms:
      mock ||
      fastReady() ||
      Boolean(
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        (verifyEnabled()
          ? /^VA[a-f0-9]{32}$/i.test(
              process.env.TWILIO_VERIFY_SERVICE_SID || "",
            )
          : process.env.TWILIO_FROM?.trim()) &&
        /^AC[a-f0-9]{32}$/i.test(process.env.TWILIO_ACCOUNT_SID || ""),
      ),
  };
}
type Kind = "email" | "sms";
type Attempt = {
  scope: string;
  email: string;
  phone?: string;
  stage: Kind | "done" | "verifiedEmail";
  providerSid?: string | null;
  hash: Buffer;
  until: number;
  tries: number;
};
export function createStore() {
  const key = randomBytes(32),
    entries = new Map<string, Attempt>();
  const digest = (id: string, code: string) =>
    createHmac("sha256", key)
      .update(id + ":" + code)
      .digest();
  function get(id: string, scope: string, email: string) {
    const v = entries.get(id);
    if (v && v.scope === scope && v.email === email && v.until > Date.now())
      return v;
  }
  function save(id: string, p: Attempt) {
    entries.set(id, p);
    setTimeout(
      () => {
        if (entries.get(id) === p && p.until <= Date.now()) entries.delete(id);
      },
      Math.max(0, p.until - Date.now()) + 100,
    ).unref();
  }
  return {
    issue(
      old: string,
      scope: string,
      email: string,
      kind: Kind,
      phone: string,
      code: string,
    ) {
      if (kind === "sms") {
        const prior = get(old, scope, email);
        if (!prior || prior.stage === "email") return;
      }
      if (entries.size >= 1000) throw Error("Busy");
      entries.delete(old);
      const id = randomBytes(32).toString("hex");
      save(id, {
        scope,
        email,
        stage: kind,
        phone: kind === "sms" ? phone : undefined,
        hash: digest(id, code),
        tries: 5,
        until: Date.now() + 300000,
      });
      return id;
    },
    attach(id: string, sid: string | null) {
      const p = entries.get(id);
      if (!p || p.stage !== "sms" || !p.phone) throw Error();
      p.providerSid = sid;
    },
    async remote(
      id: string,
      scope: string,
      email: string,
      phone: string,
      code: string,
    ) {
      const p = get(id, scope, email);
      if (
        !p ||
        p.stage !== "sms" ||
        p.providerSid === undefined ||
        p.phone !== phone ||
        !p.tries
      )
        return false;
      p.tries--;
      const ok = await checkSms(p.providerSid, phone, code);
      if (!ok || get(id, scope, email) !== p) return false;
      save(id, { ...p, stage: "done", tries: 0, until: Date.now() + 900000 });
      return true;
    },
    check(
      id: string,
      scope: string,
      email: string,
      kind: Kind,
      phone: string,
      code: string,
    ) {
      const p = get(id, scope, email);
      if (
        !p ||
        p.providerSid !== undefined ||
        p.stage !== kind ||
        !p.tries ||
        (kind === "sms" && p.phone !== phone)
      )
        return false;
      if (!timingSafeEqual(p.hash, digest(id, code))) {
        if (--p.tries === 0) entries.delete(id);
        return false;
      }
      save(id, {
        ...p,
        stage: kind === "email" ? "sms" : "done",
        tries: 0,
        until: Date.now() + 900000,
      });
      return true;
    },
    emailVerified(id: string, scope: string, email: string) {
      return get(id, scope, email)?.stage === "sms";
    },
    verifyEmail(id: string, scope: string, email: string, code: string) {
      if (!this.check(id, scope, email, "email", "", code)) return;
      const p = get(id, scope, email)!;
      entries.delete(id);
      const proof = randomBytes(32).toString("hex");
      save(proof, {
        ...p,
        stage: "verifiedEmail",
        tries: 0,
        until: Date.now() + 900000,
      });
      return proof;
    },
    consumeEmail(proof: string, scope: string, email: string) {
      if (get(proof, scope, email)?.stage !== "verifiedEmail") return false;
      entries.delete(proof);
      return true;
    },
    take(id: string, scope: string, email: string, phone: string) {
      const p = get(id, scope, email);
      if (p?.stage !== "done" || p.phone !== phone) return false;
      entries.delete(id);
      return true;
    },
    retryEmail(id: string, old: string) {
      const p = entries.get(id);
      entries.delete(id);
      if (p?.stage === "sms" && old && !entries.has(old))
        save(old, { ...p, phone: undefined, providerSid: undefined, tries: 0 });
    },
    remove(id: string) {
      entries.delete(id);
    },
  };
}
const g = globalThis as typeof globalThis & {
  inlineOtpV4?: ReturnType<typeof createStore>;
};
export const pending = (g.inlineOtpV4 ??= createStore());
export async function emailStore() {
  if (!process.env.MEDVERIFY_POSTGRES_URL) return pending;
  const { pg } = await import("./db");
  const { hostedCodes } = await import("./hostedCodes");
  if (!pg) throw Error("Missing online database");
  return hostedCodes(pg, process.env.AUTH_SECRET || "");
}
class EmailFailure extends Error {}
export async function deliver(kind: Kind, to: string, code: string) {
  if (mode() === "demo") {
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(process.env.BASE_URL || "http://localhost:3000").hostname,
      )
    )
      throw Error();
    console.log(
      "[MedVerify demo] " +
        (kind === "email" ? "Email" : "SMS") +
        " code " +
        code,
    );
    return;
  }
  if (mode() !== "live") throw Error();
  if (kind === "sms" && routesToFast2SMS(to)) return sendIndianCode(to, code);
  const {
    RESEND_API_KEY: key,
    OTP_FROM: from,
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_FROM: sender,
  } = process.env;
  const message =
    "Your MedVerify one-time verification code is " +
    code +
    ". Valid for 5 minutes. Do not share this code with anyone. If you did not request it, ignore this message.";
  const options = {
    method: "POST",
    redirect: "error" as const,
    signal: AbortSignal.timeout(10000),
  };
  if (kind === "email") {
    const messageFields = {
      subject: "Verify your email address for MedVerify",
      text:
        "Dear applicant,\n\nUse the following one-time code to verify your email address with MedVerify.\n\n" +
        code +
        "\n\nThis code expires in 5 minutes. MedVerify staff will never ask you to share it. If you did not request this code, please ignore this email.\n\nMedVerify Account Security",
      html:
        '<div style="font:16px/1.6 Arial,sans-serif;color:#123d38;max-width:520px;margin:24px auto;padding:28px;border:1px solid #dae5e2;border-radius:16px"><b style="font-size:21px;color:#086b59">MedVerify</b><h2>Verify your email address</h2><p>Dear applicant,</p><p>Enter this one-time verification code in the MedVerify portal to confirm your email address.</p><div style="padding:18px;background:#edf7f4;font:bold 32px monospace;letter-spacing:6px;text-align:center">' +
        code +
        "</div><p>This code expires in <b>5 minutes</b>. MedVerify staff will never ask you to share it.</p><p>If you did not request this code, please ignore this email.</p><p>MedVerify Account Security</p></div>",
    };
    if (gmailReady()) {
      const user = process.env.MV_GMAIL!;
      const smtp = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user, pass: process.env.MV_GMAIL_PASS },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      try {
        await smtp.sendMail({
          ...messageFields,
          from: { name: "MedVerify", address: user },
          to,
        });
      } catch (e) {
        const reason = (e as { code?: string }).code;
        if (reason === "EAUTH")
          throw new EmailFailure(
            "Gmail rejected the sender credentials. Ask the administrator to renew the app password.",
          );
        if (reason === "EENVELOPE" || reason === "EMESSAGE")
          throw new EmailFailure(
            "Gmail rejected this message. Check the recipient address or contact support.",
          );
        throw e;
      }
      return;
    }
    if (!key || !from) throw Error();
    const r = await fetch("https://api.resend.com/emails", {
      ...options,
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        ...messageFields,
      }),
    });
    if (!r.ok) {
      const detail = await r.json().catch(() => null);
      const reason = String(detail?.message || "");
      console.warn("[MedVerify] Resend delivery refused", r.status);
      throw new EmailFailure(
        /only send testing emails|only send emails to your own/i.test(reason)
          ? "Test sender restriction. Enter the email used to sign in to Resend, or ask the administrator to verify a sending domain."
          : r.status === 429
            ? "Email limit reached. Wait before requesting another code."
            : r.status === 401
              ? "The email service rejected its API key. Ask the administrator to update it."
              : r.status === 403
                ? "Email sending is restricted. Check the verified sender domain and API key permissions."
                : r.status === 422 || r.status === 400
                  ? "Check the email address. If it is correct, ask the administrator to check the sender address."
                  : "The email provider could not send your code. Try again later.",
      );
    }
  } else {
    if (!sid || !/^AC[a-f0-9]{32}$/i.test(sid) || !token || !sender)
      throw Error();
    const r = await fetch(
      "https://api.twilio.com/2010-04-01/Accounts/" + sid + "/Messages.json",
      {
        ...options,
        headers: {
          Authorization:
            "Basic " + Buffer.from(sid + ":" + token).toString("base64"),
        },
        body: new URLSearchParams({ From: sender, To: to, Body: message }),
      },
    );
    if (!r.ok) throw Error();
  }
}
export async function send(
  old: string,
  scope: string,
  email: string,
  kind: Kind,
  phone: string,
  ip: string,
) {
  if (!deliveryReady()[kind])
    return {
      error: "Sender is not configured. Contact the site administrator.",
    };
  const to = kind === "email" ? email : phone;
  if (!allow("otp:" + ip, 12) || !allow("otp-" + kind + to, 2))
    return { error: "Wait a minute before requesting another code." };
  const remote = kind === "sms" && !routesToFast2SMS(phone) && verifyEnabled();
  const code = remote
    ? randomBytes(32).toString("hex")
    : String(randomInt(100000, 1000000));
  const store = await emailStore();
  const id =
    store === pending
      ? pending.issue(old, scope, email, kind, phone, code)
      : kind === "email" && "issue" in store
        ? await (
            store as ReturnType<typeof import("./hostedCodes").hostedCodes>
          ).issue(old, scope, email, code, ip)
        : undefined;
  if (!id && store !== pending)
    return { error: "Wait a minute before requesting another code." };
  if (!id)
    return {
      error: "Email verification expired. Verify your email again.",
      reset: true,
    };
  try {
    if (remote) pending.attach(id, await requestSms(phone));
    else await deliver(kind, to, code);
    return { id };
  } catch (e) {
    if (remote && !(e instanceof VerifyError)) {
      // A timeout or incomplete send receipt can follow successful delivery.
      // The check endpoint still requires approval for this exact phone.
      pending.attach(id, null);
      return {
        id,
        notice:
          "Delivery could not be confirmed. If you received a text, enter the code below. Otherwise wait a minute and resend.",
      };
    }
    if (kind === "sms") {
      pending.retryEmail(id, old);
      return {
        error:
          e instanceof VerifyError
            ? e.message
            : "Could not send the text. Check your number and try again.",
      };
    }
    if (!(e instanceof EmailFailure)) {
      return {
        id,
        notice:
          "We could not confirm email delivery. If a code arrived, enter it below. Otherwise wait a minute and resend.",
      };
    }
    await store.remove(id);
    return { error: e.message, reset: true };
  }
}
