import { z } from "zod";
export function verifyEnabled() {
  return (
    process.env.OTP_MODE !== "demo" &&
    Boolean(process.env.TWILIO_VERIFY_SERVICE_SID)
  );
}
export class VerifyError extends Error {}
async function post(path: string, fields: Record<string, string>) {
  const {
    TWILIO_ACCOUNT_SID: account,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_VERIFY_SERVICE_SID: service,
  } = process.env;
  if (!account || !token || !service || !/^VA[a-f0-9]{32}$/i.test(service))
    throw new VerifyError("Check Twilio Verify settings.");
  const r = await fetch(
    "https://verify.twilio.com/v2/Services/" + service + "/" + path,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization:
          "Basic " + Buffer.from(account + ":" + token).toString("base64"),
      },
      body: new URLSearchParams(fields),
    },
  );
  const body = await r.json().catch(() => null);
  if (!r.ok) {
    const code = Number(body?.code);
    console.warn("Twilio Verify status", r.status, code);
    const reason: Record<number, string> = {
      21608:
        "MedVerify cannot send an SMS to this number yet. Please contact portal support.",
      21211: "Enter a valid mobile number and select its country.",
      21408: "SMS delivery is not enabled for this country.",
      60205:
        "This number cannot receive verification texts. Use a mobile number.",
      60238:
        "SMS verification is unavailable in this country.",
      60203: "Too many sends. Wait before trying again.",
      60202: "Too many attempts. Request a new SMS code.",
      20404: "The verification expired. Request a new code.",
      60200: "Check your country and mobile number.",
      20003: "SMS verification is temporarily unavailable. Please contact portal support.",
    };
    throw new VerifyError(
      reason[code] ||
        "We could not send your verification code. Please contact portal support." +
          (Number.isInteger(code) ? " Error " + code + "." : ""),
    );
  }
  if (path === "Verifications" && !body?.sid)
    throw Error("Missing send receipt");
  const data = z
    .object({
      sid: z.string().regex(/^VE[a-f0-9]{32}$/i),
      service_sid: z.literal(service),
      to: z.string(),
      status: z.string(),
    })
    .parse(body);
  return data;
}
export async function requestSms(phone: string) {
  const template = process.env.TWILIO_VERIFY_TEMPLATE_SID?.trim();
  if (template && !/^HJ[a-f0-9]{32}$/i.test(template))
    throw new VerifyError(
      "SMS template configuration is invalid. Contact the administrator.",
    );
  const data = await post("Verifications", {
    To: phone,
    Channel: "sms",
    ...(template ? { TemplateSid: template } : {}),
  });
  if (data.status !== "pending" || data.to !== phone)
    throw new VerifyError("Twilio did not accept this number.");
  return data.sid;
}
export async function checkSms(
  sid: string | null,
  phone: string,
  code: string,
) {
  const data = await post("VerificationCheck", {
    ...(sid ? { VerificationSid: sid } : { To: phone }),
    Code: code,
  });
  return (
    data.status === "approved" &&
    (!sid || data.sid === sid) &&
    data.to === phone
  );
}
