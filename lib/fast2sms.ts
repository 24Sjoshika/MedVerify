export function fastReady() {
  return Boolean(
    process.env.FAST2SMS_API_KEY?.trim() && process.env.FAST2SMS_OTP_ID?.trim(),
  );
}
export function routesToFast2SMS(phone: string) {
  return (
    process.env.OTP_MODE === "live" && phone.startsWith("+91") && fastReady()
  );
}
export async function sendIndianCode(phone: string, code: string) {
  if (
    !routesToFast2SMS(phone) ||
    !/^\+91[6-9]\d{9}$/.test(phone) ||
    !/^\d{6}$/.test(code)
  )
    throw Error("Invalid SMS request");
  const response = await fetch("https://www.fast2sms.com/dev/otp/send", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: process.env.FAST2SMS_API_KEY!.trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mobile: phone.slice(3),
      otp_id: process.env.FAST2SMS_OTP_ID!.trim(),
      otp: code,
      otp_length: 6,
      otp_expiry: 5,
    }),
  });
  const result = await response.json().catch(() => null);
  if (
    !response.ok ||
    result?.return !== true ||
    result?.status_code !== 200 ||
    typeof result?.request_id !== "string" ||
    !result.request_id.trim()
  ) {
    console.warn(
      "Fast2SMS request declined",
      response.status,
      Number(result?.status_code),
    );
    throw Error("SMS not confirmed");
  }
}
