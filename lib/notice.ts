import nodemailer from "nodemailer";
import { db, audit, base } from "./db";
import { confirmed } from "./application";
import { gmailReady, mode } from "./otp";
const updates: Record<string, string> = {
  submit:
    "We have received your application. Sign in to view your screening report and any items requiring attention.",
  approve:
    "Your demonstration review is complete. This credential grants no authority to practise.",
  reject:
    "Your application was declined. Please sign in to review the decision and available next steps.",
  info: "We need additional information. Please review the requested corrections before resubmitting.",
  suspend:
    "Your credential has been suspended. Sign in to review the decision.",
  revoke: "Your credential has been revoked. Sign in to review the decision.",
  withdraw:
    "Your application was withdrawn. You can continue editing it in your workspace.",
};
export function noticeText(event: string) {
  if (!Object.hasOwn(updates, event)) throw Error("Unknown notification");
  return [
    "Dear applicant,",
    updates[event],
    "MedVerify workspace: " + base() + "/account",
    "Never share your password or verification code.",
    "MedVerify | Practitioner Verification",
  ].join("\n\n");
}
export async function notifyStatus(doctorId: string, event: string) {
  try {
    const d = await db.doctor.findUnique({ where: { id: doctorId } });
    if (!d || mode() !== "live" || !confirmed(d.draft, "live")) return;
    const owner = await db.user.findUniqueOrThrow({ where: { id: d.userId } });
    if (owner.role !== "DOCTOR" || owner.email.endsWith("@example.com")) return;
    let sent = false;
    try {
      const user = process.env.MV_GMAIL;
      if (gmailReady() && user) {
        const smtp = nodemailer.createTransport({
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          auth: { user, pass: process.env.MV_GMAIL_PASS },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
        await smtp.sendMail({
          from: { name: "MedVerify", address: user },
          to: { name: "Applicant", address: owner.email },
          subject: "MedVerify | Application status update",
          text: noticeText(event),
        });
        sent = true;
      } else if (process.env.RESEND_API_KEY && process.env.OTP_FROM) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + process.env.RESEND_API_KEY,
          },
          body: JSON.stringify({
            from: process.env.OTP_FROM,
            to: [owner.email],
            subject: "MedVerify | Application status update",
            text: noticeText(event),
          }),
          signal: AbortSignal.timeout(10000),
        });
        sent = res.ok;
      }
    } catch {}
    await db.$transaction((t) =>
      audit(
        t,
        { id: "system", role: "SYSTEM" },
        sent ? "NOTICE_ACCEPTED" : "NOTICE_FAILED",
        doctorId,
        { event },
      ),
    );
  } catch {
    console.warn("Application notification unavailable");
  }
}
