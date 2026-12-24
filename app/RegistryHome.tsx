"use client";
import { Brand } from "./Dashboard";
import { useEffect, useState, useRef } from "react";
const tabs = [
  "Verify Doctor",
  "Registry Rules",
  "Batch Check",
  "Appeals",
  "Help",
];
const steps = [
  "Search credentials",
  "Licence match",
  "Council & board check",
  "Audit receipt",
];
const tips = [
  "Enter a credential ID or select a sample below the form.",
  "Compare the name and number with the original certificate.",
  "Check the issuing council and current standing.",
  "Save the receipt and confirm live registration with the NMC.",
];
const url = "https://nmr.nmc.org.in/search-doctor";
const samples = [
  [
    "KA-48216",
    "Ananya Rao",
    "Karnataka",
    "Cardiology",
    "Verified",
    "30 Jun 2028",
    "Good standing",
  ],
  [
    "MH-27049",
    "Rohan Shah",
    "Maharashtra",
    "Paediatrics",
    "Pending review",
    "Awaiting confirmation",
    "Review pending",
  ],
  [
    "DL-60513",
    "Mira Kapoor",
    "Delhi",
    "Dermatology",
    "Expired",
    "31 Mar 2025",
    "Renewal required",
  ],
  [
    "TN-31906",
    "Dev Kumar",
    "Tamil Nadu",
    "General medicine",
    "Flagged",
    "On hold",
    "Council discrepancy",
  ],
];
const icons = {
  search: "M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  shield: "M12 2l9 4v6q-1 7-9 10-8-3-9-10V6z M8 12l3 3 5-6",
  card: "M2 5h20v14H2z M5 15q3-5 6 0 M8 8a1.5 1.5 0 1 1-.01 0 M14 10h5m-5 4h4",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  bank: "M2 8l10-6 10 6H2 M5 11v7m5-7v7m4-7v7m5-7v7M2 21h20",
  info: "M12 22a10 10 0 1 0-.01 0 M12 11v5m0-9v.5",
  tick: "M5 12l4 4L19 6",
  page: "M5 2h10l4 4v16H5z M9 11h6m-6 5h6",
};
function Icon({ n }: { n: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <path d={icons[n]} />
    </svg>
  );
}
type RecordView = {
  id: string;
  name: string;
  number: string;
  council: string;
  specialty: string;
  status: string;
  expiry: string;
  standing: string;
  sample: boolean;
};
async function findRecord(
  raw: string,
  council = "",
  specialty = "",
): Promise<RecordView> {
  const id = raw.trim().toUpperCase(),
    s = samples.find((x) => x[0] === id);
  if (s) {
    if ((council && s[2] !== council) || (specialty && s[3] !== specialty))
      throw Error(
        "No match for these filters. Check the council and specialty.",
      );
    return {
      id,
      name: s[1],
      number: id,
      council: s[2] + " Medical Council",
      specialty: s[3],
      status: s[4],
      expiry: s[5],
      standing: s[6],
      sample: true,
    };
  }
  if (!/^[0-9A-F]{8}-(?:[0-9A-F]{4}-){3}[0-9A-F]{12}$/.test(id))
    throw Error(
      "Live council search is unavailable. Use the NMC register below for a real registration number.",
    );
  if (process.env.NEXT_PUBLIC_PREVIEW === "true")
    throw Error("Use one of the sample records in this preview.");
  const res = await fetch("/api/verify/" + id.toLowerCase(), {
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok)
    throw Error(
      res.status === 404
        ? "Credential not found. Check the full MedVerify ID."
        : "Credential service unavailable. Please retry later.",
    );
  const data = await res.json();
  if (!data.signatureValid)
    throw Error("Invalid signature. Do not rely on this credential.");
  const p = data.payload,
    r = p.registrations.find(
      (a: { council: string }) =>
        !council || a.council.toLowerCase().includes(council.toLowerCase()),
    );
  if (!r || specialty)
    throw Error(
      "No confirmed match for these filters. Try all councils and specialties.",
    );
  return {
    id,
    name: p.name,
    number: r.number,
    council: r.council,
    specialty: p.qualifications
      .map((x: { degree: string }) => x.degree)
      .join(", "),
    status: data.status === "VERIFIED" ? "Verified" : data.status,
    expiry: new Date(p.expiresAt).toLocaleDateString("en-GB"),
    standing: "Not checked with council",
    sample: false,
  };
}
function Pulse() {
  return (
    <svg
      className="pulseArt"
      viewBox="0 0 400 170"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <pattern
          id="squares"
          patternUnits="userSpaceOnUse"
          width="20"
          height="20"
        >
          <path d="M20 0H0V20" stroke="#549c8c" opacity=".23" />
        </pattern>
      </defs>
      <rect width="400" height="170" fill="url(#squares)" />
      <circle cx="234" cy="85" r="78" fill="#ffdbbc" opacity=".6" />
      <circle cx="234" cy="85" r="60" stroke="#fff" strokeWidth="1.6" />
      <g stroke="#068575" strokeWidth="3" strokeLinejoin="round">
        <path
          id="beat"
          d="M0 94H82l10-13 12 13h47l9-7 10 7h19l13 16 24-82 19 113 18-67 14 20h24q14-29 30 0h69"
          opacity=".35"
        />
        <use href="#beat" className="beatLine" />
      </g>
      <circle r="5" fill="#00695f">
        <animateMotion dur="4s" repeatCount="indefinite">
          <mpath href="#beat" />
        </animateMotion>
      </circle>
    </svg>
  );
}
export function RegistryHome({
  signedIn,
  help,
  searched,
}: {
  help?: boolean;
  signedIn: boolean;
  searched: boolean;
}) {
  const [tab, T] = useState(help ? 4 : 0),
    [id, I] = useState(""),
    [c, C] = useState(""),
    [sp, S] = useState(""),
    [stage, G] = useState(0),
    [busy, B] = useState(false),
    [tip, H] = useState(true),
    [err, E] = useState(searched ? "Check your credential ID." : ""),
    [batch, A] = useState(""),
    [rows, R] = useState<string[]>([]),
    [result, V] = useState<
      (RecordView & { time: string; receipt: string }) | null
    >(null);
  const input = useRef<HTMLInputElement>(null),
    bar = useRef<HTMLDivElement>(null),
    receipt = useRef<HTMLDivElement>(null);
  const [pdfError, setPdfError] = useState("");
  async function pdf(preview: boolean) {
    if (!result) return;
    setPdfError("");
    const win = preview ? window.open("about:blank", "_blank") : null;
    if (win) win.opener = null;
    try {
      const { receiptPDF } = await import("./receipt");
      const href = URL.createObjectURL(await receiptPDF(result));
      if (win) win.location.replace(href);
      else {
        const a = document.createElement("a");
        a.href = href;
        a.download = "MedVerify-" + result.receipt + ".pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(href), 120000);
    } catch {
      win?.close();
      setPdfError("Unable to create the PDF. Refresh the page and try again.");
    }
  }
  function focus() {
    T(0);
    setTimeout(() => input.current?.focus(), 80);
  }
  useEffect(() => {
    const move = () => {
      const el = bar.current?.children[tab] as HTMLElement;
      if (el) {
        bar.current?.style.setProperty("--left", el.offsetLeft + "px");
        bar.current?.style.setProperty("--size", el.offsetWidth + "px");
      }
    };
    move();
    window.addEventListener("resize", move);
    return () => window.removeEventListener("resize", move);
  }, [tab]);
  function clear() {
    E("");
    V(null);
    G(0);
  }
  async function check(value: string, example = false) {
    if (busy) return;
    clear();
    B(true);
    I(value);
    if (example) {
      C("");
      S("");
    }
    try {
      const pause = () => new Promise((r) => setTimeout(r, 470));
      await pause();
      G(1);
      const found = await findRecord(
        value,
        example ? "" : c,
        example ? "" : sp,
      );
      await pause();
      G(2);
      await pause();
      G(3);
      V({
        ...found,
        time: new Date().toISOString(),
        receipt: crypto.randomUUID(),
      });
      setTimeout(
        () => receipt.current?.scrollIntoView({ block: "nearest" }),
        80,
      );
    } catch (e) {
      E(e instanceof Error ? e.message : "Lookup unavailable");
      G(0);
    } finally {
      B(false);
    }
  }
  async function multi() {
    const ids = batch.trim().split(/\s+/).filter(Boolean);
    if (!ids.length || ids.length > 10) {
      R(["Enter 1–10 IDs."]);
      return;
    }
    B(true);
    R([]);
    try {
      R(
        await Promise.all(
          ids.map(async (v) => {
            try {
              return v + " · " + (await findRecord(v)).status;
            } catch {
              return v + " · Unable to confirm";
            }
          }),
        ),
      );
    } finally {
      B(false);
    }
  }
  return (
    <div className="mv">
      <div className="mvTop">
        <Brand />
        <div className="mvTabs" ref={bar}>
          {tabs.map((t, i) => (
            <button
              key={t}
              aria-current={tab === i ? "page" : undefined}
              onClick={() => T(i)}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          className="glass"
          aria-label="Search credentials"
          onClick={focus}
        >
          <Icon n="search" />
        </button>
        <a className="mvSign" href={signedIn ? "/account" : "/login"}>
          {signedIn ? "Workspace" : "Sign in"} <Icon n="arrow" />
        </a>
      </div>
      <div className="mvGrid">
        <aside>
          <div className="eyebrow">Verification flow</div>
          <ol>
            {steps.map((s, i) => (
              <li
                key={s}
                aria-current={i === stage ? "step" : undefined}
                className={i < stage ? "past" : i === stage ? "now" : ""}
              >
                <b>{i < stage ? <Icon n="tick" /> : i + 1}</b>
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <div className="mvGuide">
            <button onClick={() => H(!tip)} aria-expanded={tip}>
              <Icon n="info" />
              Where to go next <span>{tip ? "−" : "+"}</span>
            </button>
            <div className={tip ? "unfold" : ""}>
              <div>
                <p>{tips[stage]}</p>
              </div>
            </div>
          </div>
          <a className="regLink" href={url} target="_blank" rel="noreferrer">
            <Icon n="bank" /> National Medical Register ↗
          </a>
        </aside>
        <div className="desk">
          <div className="mvIntro">
            <div>
              <h1>
                {
                  [
                    "Verify a doctor",
                    "Registry rules",
                    "Batch check",
                    "Appeals",
                    "Help centre",
                  ][tab]
                }
              </h1>
              <p>
                {
                  [
                    "Check a practitioner’s credentials and review their registration status.",
                    "Understand the scope of a credential check.",
                    "Review up to ten credential IDs at once.",
                    "Report an error in an existing credential.",
                    "Find your way through the verification process.",
                  ][tab]
                }
              </p>
            </div>
            <Pulse />
          </div>
          {tab === 0 ? (
            <>
              <div className="lookupBox">
                <h2>
                  <Icon n="search" />
                  Credential lookup
                </h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    check(id);
                  }}
                >
                  <fieldset disabled={busy}>
                    <label>
                      Registration or credential ID
                      <div className="idField">
                        <Icon n="card" />
                        <input
                          ref={input}
                          required
                          maxLength={80}
                          value={id}
                          onChange={(e) => {
                            clear();
                            I(e.target.value);
                          }}
                          placeholder="Registration no. or MedVerify ID"
                        />
                      </div>
                    </label>
                    {["State / council", "Specialty"].map((name, i) => (
                      <label key={name}>
                        {name}
                        <select
                          value={i ? sp : c}
                          onChange={(e) => {
                            clear();
                            (i ? S : C)(e.target.value);
                          }}
                        >
                          <option value="">
                            All {i ? "specialties" : "councils"}
                          </option>
                          {samples.map((x) => (
                            <option key={x[0]}>{x[i + 2]}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <button className="go">
                      {busy ? "Checking…" : "Verify doctor"}
                      <Icon n="arrow" />
                    </button>
                  </fieldset>
                </form>
                <div className="chips">
                  Sample records
                  {samples.map((x, i) => (
                    <button
                      key={x[0]}
                      disabled={busy}
                      onClick={() => check(x[0], true)}
                    >
                      <i className={"tone" + i} />
                      {x[0]}
                    </button>
                  ))}
                </div>
              </div>
              <div aria-live="polite" ref={receipt}>
                {busy ? (
                  <div className="load">
                    <b
                      style={{
                        background:
                          "conic-gradient(#00695e " +
                          (stage + 1) * 90 +
                          "deg,#dfebe7 0)",
                      }}
                    />
                    <strong>{steps[stage]}…</strong>
                    <div />
                  </div>
                ) : err ? (
                  <p className="warn">
                    {err} <a href={url}>Open NMC register ↗</a>
                  </p>
                ) : result ? (
                  <div className="receipt">
                    <div className="eyebrow">
                      MedVerify ·{" "}
                      {result.sample
                        ? "Fictional sample"
                        : "Evaluation credential"}{" "}
                      · No clinical authority
                    </div>
                    <div className="identity">
                      <h2>Dr. {result.name}</h2>
                      <b
                        className={result.status === "Verified" ? "valid" : ""}
                      >
                        {result.status === "Verified" && <Icon n="tick" />}
                        {result.status}
                      </b>
                    </div>
                    <dl>
                      {Object.entries({
                        "Registration number": result.number,
                        "Issuing authority": result.council,
                        "Specialty / qualification": result.specialty,
                        "Expiry / renewal": result.expiry,
                        Standing: result.standing,
                        "Checked at (UTC)": result.time
                          .slice(0, 19)
                          .replace("T", " "),
                        "Receipt ID": result.receipt,
                      }).map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <p>
                      This receipt records a portal lookup. No live council or
                      disciplinary records were queried.
                    </p>
                    <button onClick={() => pdf(false)}>
                      Download receipt (PDF)
                    </button>{" "}
                    <button className="viewPDF" onClick={() => pdf(true)}>
                      Preview &amp; print
                    </button>
                    {pdfError && <p role="alert">{pdfError}</p>}
                    {!result.sample && (
                      <a href={"/verify/" + result.id.toLowerCase()}>
                        Signed record ↗
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="notice">
                    <Icon n="shield" />
                    <div>
                      <strong>Looking up a real registration?</strong>
                      <p>
                        This preview checks sample records and MedVerify IDs.
                        Use the official register for current licence details.
                      </p>
                    </div>
                    <a href={url} target="_blank" rel="noreferrer">
                      Open NMC register ↗
                    </a>
                  </div>
                )}
              </div>
              <div className="applyRow">
                <Icon n="page" />
                Medical practitioner?{" "}
                <a href={signedIn ? "/account" : "/signup"}>
                  {signedIn
                    ? "Manage your application"
                    : "Start an application"}{" "}
                  →
                </a>
              </div>
            </>
          ) : (
            <div className="lookupBox other">
              {tab === 1 ? (
                <>
                  <h2>What a match means</h2>
                  <p>
                    Match the name, registration number and council to the
                    original record. Check renewal and disciplinary status
                    directly with the issuing council.
                  </p>
                  <p>
                    Sample records are fictional. A signed MedVerify record
                    confirms the portal’s own statement only. Pending, expired
                    and flagged results require independent confirmation.
                  </p>
                  <a href={url}>Search the National Medical Register ↗</a>
                </>
              ) : tab === 2 ? (
                <>
                  <label>
                    One ID per line · Evaluation records only
                    <textarea
                      value={batch}
                      onChange={(e) => {
                        A(e.target.value);
                        R([]);
                      }}
                      rows={5}
                      placeholder={"KA-48216\nDL-60513"}
                    />
                  </label>
                  <button disabled={busy} onClick={multi}>
                    {busy ? "Checking…" : "Check IDs"}
                  </button>
                  {rows.map((r, i) => (
                    <p key={i}>{r}</p>
                  ))}
                </>
              ) : tab === 3 ? (
                <>
                  <p>
                    Open your MedVerify record and use the report form to
                    request a correction. For an application still under review,
                    sign in to edit it from your workspace.
                  </p>
                  {process.env.NEXT_PUBLIC_PREVIEW === "true" ? (
                    <p>Appeals are unavailable for fictional records.</p>
                  ) : (
                    <form action="/search">
                      <label>
                        MedVerify credential ID
                        <input
                          required
                          name="q"
                          pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
                        />
                      </label>
                      <button>Open record →</button>
                    </form>
                  )}
                </>
              ) : (
                <>
                  <h2>Finding a credential</h2>
                  <p>
                    Look beside the QR code for the full MedVerify ID. For a
                    sample, select a numbered chip. Clear filters if the
                    specialty is missing.
                  </p>
                  <h3>Privacy and terms</h3>
                  <p>
                    Use fictional information only. Receipts include the
                    displayed details. Keep downloaded copies private. This
                    independent preview cannot authorise treatment.
                  </p>
                  <h3>Accessibility</h3>
                  <p>
                    Use Tab to move between fields and Enter to submit. Motion
                    follows your device’s reduced motion setting.
                  </p>
                  <button onClick={focus}>Return to search</button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="mvFoot">
        <div>
          <strong>MedVerify India</strong>
          <p>Independent portal · Preview build 0.2</p>
          <span>Registry sync · Not connected</span>
        </div>
        <div>
          <strong>Verification helpdesk</strong>
          <p>Sample contacts · Unstaffed</p>support@medverify.example · +91
          00000 00000
        </div>
        <div>
          <strong>Grievance desk · Sample</strong>
          <p>Mon–Fri · 10 am–5 pm IST</p>Registrar Office, Example Road,
          Bengaluru
        </div>
        <div>
          <button
            onClick={() => {
              T(4);
              window.scrollTo(0, 0);
            }}
          >
            Privacy · Terms · Accessibility
          </button>
          <p>medverify.example · Preview</p>
          <a href={url}>Official register ↗</a>
        </div>
      </div>
    </div>
  );
}
