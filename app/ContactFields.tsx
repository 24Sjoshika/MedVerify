"use client";
import { useState } from "react";
import { countries, genders, phoneTypes } from "../lib/contact";
type Stage = "email" | "emailCode" | "done";
export function Password({ fresh = false }: { fresh?: boolean }) {
  const [show, set] = useState(false);
  return (
    <>
      <input
        name="password"
        type={show ? "text" : "password"}
        autoComplete={fresh ? "new-password" : "current-password"}
        minLength={12}
        maxLength={72}
        required
      />
      <button
        className="togglePass"
        type="button"
        aria-pressed={show}
        onClick={() => set(!show)}
      >
        {show ? "Hide" : "Show"} password
      </button>
    </>
  );
}
export function ContactFields({
  access,
  ready,
  demo,
  email: existing,
  gender,
}: {
  access?: "reset" | "codeLogin";
  ready: { email: boolean };
  demo: boolean;
  email?: string;
  gender?: string;
}) {
  const [registered, setRegistered] = useState(false);
  const [email, setEmail] = useState(existing || ""),
    [phone, setPhone] = useState(""),
    [country, setCountry] = useState("IN");
  const [stage, setStage] = useState<Stage>("email"),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const done = stage === "done",
    sent = stage === "emailCode";
  async function act(check: boolean) {
    if (registered || done || busy || !ready.email || !email.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/action", {
        method: "POST",
        body: new URLSearchParams({
          op: "otp",
          purpose: access || (existing ? "personal" : "signup"),
          email,
          channel: "email",
          task: check ? "check" : "send",
          code: check ? code : "",
        }),
      });
      const data = await r.json();
      setRegistered(data.code === "ACCOUNT_EXISTS");
      if (!r.ok || !data.ok) {
        if (data.reset) {
          setStage("email");
          setCode("");
        }
        setError(data.error || "Please retry.");
        return;
      }
      setCode("");
      setStage(check ? "done" : "emailCode");
      setError(data.notice || "");
    } catch {
      setError("Connection failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      onKeyDown={(e) => {
        if (
          !done &&
          e.key === "Enter" &&
          e.target instanceof HTMLInputElement
        ) {
          e.preventDefault();
          if (!sent || code.length === 6) void act(sent);
        }
      }}
    >
      {!ready.email && (
        <p role="alert" className="warn">
          Email delivery is unavailable. Please contact support.
        </p>
      )}
      {demo && (
        <p className="warn">
          Demo mode · Check the server console for your code.
        </p>
      )}
      <label htmlFor="email">
        Email address{" "}
        {done && (
          <span className="verifiedContact">
            ✓ {demo ? "Demo verified" : "Verified"}
          </span>
        )}
      </label>
      <div className="contactLine">
        <input
          type="email"
          autoComplete="email"
          id="email"
          name="email"
          required
          readOnly={!!existing || busy}
          placeholder="name@example.com"
          value={email}
          onChange={(e) => {
            setRegistered(false);
            setEmail(e.target.value);
            setStage("email");
            setCode("");
            setError("");
          }}
        />
        {registered && (
          <a className="btn" href="/login">
            Sign in →
          </a>
        )}
        {!done && !registered && (
          <button
            type="button"
            disabled={!ready.email || busy || !email.trim()}
            onClick={() => act(false)}
          >
            {busy ? "Please wait…" : sent ? "Resend code" : "Send code"}
          </button>
        )}
      </div>
      {sent && (
        <div className="codeBox">
          <label>
            Email verification code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6 digits"
              maxLength={6}
              value={code}
              disabled={busy}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button
            type="button"
            disabled={busy || code.length !== 6}
            onClick={() => act(true)}
          >
            Verify code
          </button>
          <p>
            {demo
              ? "Check the server console."
              : "Check your inbox and spam folder."}{" "}
            The code expires in 5 minutes.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {done && !access && (
        <>
          <div className="grid sm:grid-cols-2 gap-x-4">
            <label>
              Country / calling code
              <select
                name="country"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Phone type
              <select name="phoneType" required defaultValue="Personal">
                {phoneTypes.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Phone number · Contact only
            <input
              type="tel"
              name="phone"
              required
              autoComplete="tel-national"
              placeholder="Number without country code"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        </>
      )}
      {done && access && (
        <>
          {access === "reset" && (
            <label>
              New password · 12 characters minimum
              <Password fresh />
            </label>
          )}
          <button name="op" value={access}>
            {access === "reset" ? "Save new password" : "Sign in"}
          </button>
        </>
      )}
      {done && !access && (
        <>
          <label>
            Gender
            <select
              name="gender"
              required
              defaultValue={genders.find((g) => g === gender) || ""}
            >
              <option value="" disabled>
                Select gender
              </option>
              {genders.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          {!existing && (
            <label>
              Create password · 12 characters minimum
              <Password fresh />
            </label>
          )}
          <button name="op" value={existing ? "personal" : "signup"}>
            {existing ? "Next →" : "Create account →"}
          </button>
        </>
      )}
    </div>
  );
}
