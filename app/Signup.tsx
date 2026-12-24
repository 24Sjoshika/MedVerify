import { ContactFields } from "./ContactFields";
import { mode, deliveryReady, gmailReady } from "../lib/otp";
export function Signup({ q }: { q: Record<string, string> }) {
  return (
    <article className="enroll">
      <small>Doctor signup</small>
      <h1>Create account</h1>
      <p>
        Verify your email with a six-digit code, then enter your contact details
        and create a password.
      </p>
      {mode() === "live" &&
        !gmailReady() &&
        process.env.OTP_FROM?.includes("@resend.dev") && (
          <aside className="testNote">
            <strong>Test email delivery</strong>
            <br />
            Only the Resend account owner can receive codes here. To enable
            other recipients locally, run <code>npm run setup:gmail</code> and
            restart MedVerify.
          </aside>
        )}
      {q.error && (
        <p className="warn">
          Check the details and password. If your email already has an account,
          sign in.
        </p>
      )}
      {q.expired && (
        <p className="warn">Verify your email again before continuing.</p>
      )}
      <form action="/action" method="post">
        <ContactFields ready={deliveryReady()} demo={mode() === "demo"} />
      </form>
      <p>
        <a href="/login">Sign in instead</a>
      </p>
    </article>
  );
}
