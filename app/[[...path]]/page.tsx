import {evidenceComplete} from "../../lib/verification/comparison";
import {assess} from "../../lib/verification/assessment";
import {Dashboard} from "../Dashboard";
import ReadDocument from "../ReadDocument";
import { RegistryHome } from "../RegistryHome";
import { FaceCheck } from "../FaceCheck";
import { binding, currentFace, cameraProgress } from "../../lib/face";
import { UploadSlot } from "../UploadSlot";
import { differences, labels, instructions } from "../../lib/review";
import { ClaimFields } from "../ClaimFields";
import { confirmed, practiceDraft } from "../../lib/application";
import { mode, deliveryReady } from "../../lib/otp";
import { Password, ContactFields } from "../ContactFields";
import { Signup } from "../Signup";
import { promptFor } from "../../lib/assurance";
import { redirect, notFound } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import qr from "qrcode";
import { db, lookup, base, audit } from "../../lib/db";
import { current, requireRole } from "../../lib/auth";
import { staff, allow } from "../../lib/core";

import { types, link } from "../../lib/files";
const steps = [
  "personal",
  "registrations",
  "qualifications",
  "files",
  "submit",
];
const date = (d: Date) =>
  d.toLocaleDateString("en-IN", { dateStyle: "medium" });
const post = { action: "/action", method: "post" };
const hidden = (id: string) => <input type="hidden" name="id" value={id} />;
const button = (op: string, title: string) => (
  <button name="op" value={op}>
    {title}
  </button>
);
const badge = (s: string) => (
  <mark className={s === "VERIFIED" ? "" : "warn"}>{s}</mark>
);
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const [page = "", id, extra] = (await params).path || [],
    q = await searchParams;
  if (extra) notFound();
  const ip = (await headers()).get("x-real-ip") || "local";
  const error = q.evidence ? <p role="alert" className="warn">{q.evidence==="duplicate"?"Two uploads contain the same file. Provide separate evidence for each item.":q.evidence==="format"?"Use a readable, single-frame JPEG or PNG at least 160 pixels on each side, or a static unencrypted PDF of up to 25 pages.":"File blocked. The malware scanner could not confirm a clean result. Check the file or try again when scanning is available."}</p> : q.error && (
    <p className="warn">
      Couldn’t complete this step. Check your details, unique registration,
      required documents and permissions.
    </p>
  );
  if (!page && !q.q && !q.error && !q.success) return <Dashboard role={(await current())?.role}/>;
  if (!page || page === "search") {
    if(q.q && !allow("search"+ip,20))return <p>Search limit reached. Try again in a minute.</p>;
    const id=z.uuid().safeParse(q.q?.trim());
    if(id.success)redirect("/verify/"+id.data);
    return <>{error}{q.success&&<p>Report received for review.</p>}<RegistryHome help={q.panel==="help"} searched={!!q.q} signedIn={!!(await current())}/></>;
  }
  if (page === "signup") return <Signup q={q} />;
  if (page === "reset" || page === "code-login")
    return (
      <article className="enroll">
        <small>Doctor access</small>
        <h1>{page === "reset" ? "Reset password" : "Sign in with an email code"}</h1>
        <p>
          Enter your registered email address. We’ll send you a six-digit verification code.
        </p>
        {q.error && (
          <p className="warn">
            Verification expired or the details were invalid. Please start
            again.
          </p>
        )}
        {mode() === "live" ? (
          <form {...post}>
            <ContactFields
              access={page === "reset" ? "reset" : "codeLogin"}
              ready={deliveryReady()}
              demo={false}
            />
          </form>
        ) : (
          <p>Live email delivery required.</p>
        )}
        <p>
          <a href="/login">Back to sign in</a>
        </p>
      </article>
    );
  if (page === "login")
    return (
      <article className="enroll loginPanel">{q.removed==="1"&&<p role="status">Account and application deleted.</p>}
        <small>Doctor &amp; staff access</small>
        <h1>Sign in</h1>
        <p>Enter your registered email address and password.</p>
        {q.changed && <p>Password updated. Sign in with your new password.</p>}
        {q.error && (
          <p className="warn" role="alert">
            Sign-in failed. Check your MedVerify email and password. After
            repeated attempts, wait one minute and retry.
          </p>
        )}
        <form {...post}>
          <label>
            Email
            <input type="email" name="email" required />
          </label>
          <label>
            Password · 12 characters minimum
            <Password />
          </label>
          {button(page, "Continue →")}
        </form>
        <p>
          <a href="/reset">Forgot password?</a>
        </p>
        <p>
          <a href="/code-login">Sign in with an email code</a>
        </p>
        <p>
          <a href={page === "login" ? "/signup" : "/login"}>
            {page === "login" ? "Create doctor account" : "Sign in instead"}
          </a>
        </p>
      </article>
    );
  if (page === "verify" || page === "profile") {
    if (!allow("profile" + ip, 60)) return <p>Try again in a minute.</p>;
    if (!z.uuid().safeParse(id).success) notFound();
    const result = await lookup(id);
    if (!result) notFound();
    const c = await db.credential.findUniqueOrThrow({
      where: { credentialId: id },
    });
    const d = await db.doctor.findUniqueOrThrow({ where: { id: c.doctorId } });
    const url = base() + "/verify/" + id;
    const qrImage = await qr.toDataURL(url);
    return (
      <article>
        <small>Current MedVerify demo status</small>
        <p>
          This fictional record shows the status in the local MedVerify database
          when you load this page. No government register was queried.
        </p>
        <p>{badge(result.status)}</p>
        {d.photoPath && (
          <img
            className="rounded-full"
            width="90"
            src={d.photoPath}
            alt="Doctor portrait"
          />
        )}
        <h1>{d.fullName}</h1>
        {(await db.registration.findMany({ where: { doctorId: d.id } })).map(
          (r) => (
            <p key={r.id}>
              <strong>
                {r.council} · {r.registrationNumber}
              </strong>
              <br />
              {r.qualification} · {r.registrationYear} · {r.status}
              <br />
              Last verified {r.verifiedAt ? date(r.verifiedAt) : "—"}
            </p>
          ),
        )}
        {(await db.qualification.findMany({ where: { doctorId: d.id } })).map(
          (a) => (
            <p key={a.id}>
              {a.degree} · {a.institution} · {a.year}
            </p>
          ),
        )}
        <p>
          MedVerify signature {result.signatureValid ? "valid" : "invalid"} ·
          Expires {date(c.expiresAt)}
        </p>
        <p>
          A valid signature confirms the signed record is unchanged. This demo
          cannot authorize treatment or prove the identity of a person
          presenting this QR code.
        </p>
        <img width="160" src={qrImage} alt="Scan to check live status" />
        <a href={url}>Verify live</a>　
        <a href={"/api/verify/" + id}>JSON API</a>
        <details>
          <summary>Report a problem</summary>
          {error}
          <form {...post}>
            {hidden(id)}
            <input required name="reason" placeholder="Reason" />
            <input name="contact" type="email" placeholder="Optional email" />
            {button("report", "Send report")}
          </form>
        </details>
      </article>
    );
  }
  if (!["account", "apply", "admin"].includes(page)) notFound();
  const admin = page === "admin";
  const u = await requireRole(
    ...(admin ? ["ADMIN", "REVIEWER"] : ["ADMIN", "REVIEWER", "DOCTOR"]),
  );
  if (!admin && staff(u.role)) redirect("/admin");
  if (page==="account"&&id==="delete"){
    return <article>
      <small>Account management</small>
      <h1>Delete account</h1>
      <p>{u.email} · {process.env.MEDVERIFY_POSTGRES_URL?"Neon preview":"Local database"}</p>
      <p>This permanently removes your sign-in, application, registrations, qualifications, review results and uploads from this database. The audit history remains. Issued credentials, reports and protected records require staff assistance.</p>
      {q.error&&<p role="alert" className="warn">Deletion could not be confirmed. Check your password and confirmation, or contact support for protected records.</p>}
      <form {...post}><label>Current password<input name="password" type="password" autoComplete="current-password" required maxLength={72}/></label>
      <label>Type DELETE to confirm<input name="confirm" pattern="DELETE" required autoComplete="off"/></label>
      <button name="op" value="deleteAccount" style={{background:"#8c3029"}}>Permanently delete my account</button></form>
      <a href="/account">Cancel and return to workspace</a>
    </article>
  }
  if (admin && !id) {
    const filter=["PENDING","UNDER_REVIEW","VERIFIED","REJECTED","SUSPENDED","REVOKED"].find(x=>x===q.status);
    const pageNumber=Math.max(1,Math.min(10000,Number.parseInt(String(q.p),10)||1));
    const needle=String(q.find||"").trim().slice(0,100);
    const where={status:filter,...(needle?{fullName:{contains:needle}}:{})};
    const [docs,total,queue,verified,reports,history,flags]=await Promise.all([
      db.doctor.findMany({where,take:25,skip:25*(pageNumber-1),orderBy:{updatedAt:"desc"},select:{id:true,fullName:true,status:true,updatedAt:true}}),
      db.doctor.count({where}),db.doctor.count({where:{status:"UNDER_REVIEW"}}),db.doctor.count({where:{status:"VERIFIED"}}),
      db.report.findMany({where:{status:"OPEN"}}),
      u.role==="ADMIN"?db.auditLog.findMany({orderBy:{seq:"desc"},take:20,select:{seq:true,actorRole:true,action:true,createdAt:true}}):[],
      db.verificationCheck.count({where:{provider:"local-evidence",result:{not:"PASS"}}})
    ]);
    const linkPage=(n:number)=>"/admin?"+new URLSearchParams({find:needle,status:filter||"",p:String(n)});
    return (
      <>
        {error}
        <small>{u.role} workspace</small>
        <h1>Review queue</h1>
        <dl className="contactRecord">
         <div><dt>In review</dt><dd>{queue}</dd></div><div><dt>Verified in portal</dt><dd>{verified}</dd></div>
         <div><dt>Open reports</dt><dd>{reports.length}</dd></div><div><dt>Evidence flags · all time</dt><dd>{flags}</dd></div>
        </dl>
        <section>
          <form className="adminFilter" action="/admin"><label>Applicant name<input name="find" maxLength={100} defaultValue={needle}/></label>
          <label>Application status<select name="status" defaultValue={filter||""}><option value="">All statuses</option>{["PENDING","UNDER_REVIEW","VERIFIED","REJECTED","SUSPENDED","REVOKED"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></label><button>Filter</button><a href="/admin">Reset</a></form>
          <p>{total} matching applications</p>
          {docs.map(d=><div className="caseRow" key={d.id}><a href={"/admin/"+d.id}>{d.fullName||"Incomplete application"} ↗</a>{badge(d.status)}<time>{d.updatedAt.toISOString().slice(0,10)}</time></div>)}
          {pageNumber>1&&<a href={linkPage(pageNumber-1)}>← Previous </a>} {pageNumber*25<total&&<a href={linkPage(pageNumber+1)}> Next →</a>}
        </section>
        {u.role==="ADMIN"&&<details><summary>Recent audit activity</summary>{history.map(h=><div className="caseRow" key={h.seq}><time>{h.createdAt.toISOString().slice(0,19).replace("T"," ")} UTC</time><span>{h.actorRole}</span><strong>{h.action.replaceAll("_"," ")}</strong></div>)}</details>}
        {reports.map((r) => (
          <section key={r.id}>
            <a href={"/admin/" + r.doctorId}>Open reported case</a>
            <p>
              {r.reason} · {r.reporterContact}
            </p>
            <form {...post}>
              {hidden(r.id)}
              {button("resolve", "Resolve")}
            </form>
          </section>
        ))}
      </>
    );
  }
  if (admin && !z.cuid().safeParse(id).success) notFound();
  const d = await db.doctor.findUnique({
    where: admin ? { id } : { userId: u.id },
  });
  if (admin && !d) notFound();
  const doctorId = d?.id || "none",
    where = { doctorId };
  const regs = await db.registration.findMany({ where }),
    degrees = await db.qualification.findMany({ where }),
    files = await db.document.findMany({ where }),
    requests = await db.verificationRequest.findMany({
      where,
      orderBy: { submittedAt: "desc" },
    }),
    c = await db.credential.findFirst({ where, orderBy: { issuedAt: "desc" } });
  const saved = z
    .object({ phoneType: z.string(), contactMode: z.string() })
    .safeParse(d?.draft);
  const practice = !admin && practiceDraft(u.email, d?.draft);
  if (page === "apply") {
    if (d?.status === "UNDER_REVIEW" && id === "submit") {
      const request = requests.find((r) => r.status === "UNDER_REVIEW");
      const prior =
        request &&
        (await db.verificationCheck.findFirst({
          where: { requestId: request.id, provider: "local-vision" },
          orderBy: { checkedAt: "desc" },
        }));
      if (request && prior?.result === "MANUAL_REVIEW") {
        const {
          last,
          prior: previous,
          attempts,
        } = cameraProgress(
          d.draft,
          binding(d, files) + ":" + request.id,
          prior.detail,
        );
        const conflict = await db.verificationCheck.findFirst({
          where: { requestId: request.id, provider: "mock", result: "FAIL" },
        });
        return (
          <article>
            <small>Step 5 · Evaluation results</small>
            <h1>Camera assessment</h1>
            <p className="testNote">
              <strong>Manual review already requested.</strong> You do not need
              to repeat the camera check. No decision has been made.
            </p>
            {conflict && (
              <p>
                Separate issue: the demo registration does not match your
                profile. A camera retake cannot correct registration details.
              </p>
            )}
            <p>
              Your documents are saved. The trial register cannot issue a real
              doctor ID. <a href="/account">View application details →</a>
            </p>
            <FaceCheck
              review
              initialAttempts={attempts}
              initial={last?.signals ?? previous}
              initialMissing={last?.missing}
            />
            <a href="/account">Return to workspace</a>
          </article>
        );
      }
    }
    if (d && d.status !== "PENDING") redirect("/account");
    if (process.env.VERCEL && (id==="files" || id==="submit")) return (
      <article>
        <small>Application · Saved draft</small>
        <h1>Document and camera checks</h1>
        <p>Online document scanning and face checks are unavailable. You can edit your draft and return later. Please do not send identity documents by email.</p>
        <div className="stepNav"><a href="/apply/qualifications">← Back to qualifications</a><a href="/account">Return to workspace →</a></div>
      </article>
    );
    const verified = practice || confirmed(d?.draft, mode());
    if (!verified && id !== "personal") redirect("/apply/personal?verify=1");
    if (!steps.includes(id) || (!d?.fullName && id !== "personal"))
      redirect("/apply/personal");
    return (
      <article>
        {error}
        <small>Application · Step {steps.indexOf(id) + 1} of 5</small>
        <h1 className="applicationTitle">{id==="submit"?"Review and submit":id[0].toUpperCase()+id.slice(1)}</h1>
        <div className="stepTrack">
          {steps.map((k, i) => (
            <span key={k} className={i <= steps.indexOf(id) ? "filled" : ""} />
          ))}
        </div>
        <form {...post} encType="multipart/form-data">
          {id === "personal" ? (
            <>
              <p>Use the name and date of birth on your registration.</p>
              <label>
                Full name
                <input name="fullName" required defaultValue={d?.fullName} />
              </label>
              <label>
                Birth date
                <input name="dob" type="date" required defaultValue={d?.dob} />
              </label>
              {verified && saved.success ? (
                <dl className="contactRecord">
                  <div><dt>Gender</dt><dd>{d?.gender}</dd></div>
                  <div><dt>Phone type</dt><dd>{saved.data.phoneType}</dd></div>
                  <div><dt>Phone number</dt><dd>{d?.phone}</dd></div>
                  <div><dt>Email status</dt><dd>{practice ? "Practice account" : saved.data.contactMode === "demo" ? "Demo email confirmed" : saved.data.contactMode === "legacy" ? "Confirmation required" : <span>✓ Verified</span>}</dd></div>
                </dl>
              ) : (
                <>
                  <p>
                    {q.expired
                      ? "Verification expired. Verify your email again."
                      : "Verify your email before continuing."}
                  </p>
                  <ContactFields
                    ready={deliveryReady()}
                    demo={mode() === "demo"}
                    email={u.email}
                    gender={d?.gender}
                  />
                </>
              )}
            </>
          ) : id === "registrations" ? (
            <ClaimFields
              kind="registration"
              key="registration"
              initial={regs.map((r) => [
                r.council,
                r.registrationNumber,
                String(r.registrationYear),
                r.qualification,
              ])}
            />
          ) : id === "qualifications" ? (
            <ClaimFields
              kind="qualification"
              key="qualification"
              initial={degrees.map((r) => [
                r.degree,
                r.institution,
                String(r.year),
              ])}
            />
          ) : id === "files" ? (
            <>
              <p>
                Upload three fictional documents (PDF, PNG or JPEG, up to 10 MB each). The camera check takes place in Step 5. Never upload a real government ID.
              </p>
              {q.missing && (
                <p role="alert" className="warn">
                  Progress saved. Complete all three documents to continue.
                </p>
              )}
              {[...types.filter(t=>t!=="SELFIE"),...(d?.photoPath?["portrait"]:[])].map((kind) => {
                const f = files.find((x) => x.type === kind);
                return (
                  <div key={kind}><UploadSlot
                    kind={kind}
                    title={kind==="SELFIE"?"Face and eye capture":labels[kind]}
                    saved={
                      kind === "portrait"
                        ? d?.photoPath
                          ? "portrait"
                          : undefined
                        : f?.id
                    }
                    href={f ? link(f.id, u.id) : undefined}
                  />{f&&kind!=="SELFIE"&&<ReadDocument id={f.id}/>}</div>
                );
              })}
            </>
          ) : (
            <>
              <nav className="reviewCounts" aria-label="Review application details">
                <a href="/apply/registrations"><b>{regs.length}</b>{regs.length===1?"Registration":"Registrations"}</a>
                <a href="/apply/qualifications"><b>{degrees.length}</b>{degrees.length===1?"Degree":"Degrees"}</a>
                <a href="/apply/files"><b>{files.filter(f=>f.type!=="SELFIE").length} / 3</b>Documents</a>
              </nav>
              {q.capture && (
                <p className="warn">
                  Complete the automatic camera check. Retry if the first
                  attempt is inconclusive.
                </p>
              )}
              {practice ? (
                <p className="warn">
                  Practice ends here. Camera verification and submission require
                  a separately registered account with a verified email.
                </p>
              ) : (
                <FaceCheck
                  initialAttempts={
                    cameraProgress(d?.draft, binding(d!, files)).attempts
                  }
                  initialMissing={
                    currentFace(d?.draft, binding(d!, files))?.missing
                  }
                  initial={
                    currentFace(d?.draft, binding(d!, files))?.signals ?? null
                  }
                />
              )}
            </>
          )}
          <div className="stepNav">
            <a
              href={
                id === "personal"
                  ? "/account"
                  : "/apply/" + steps[steps.indexOf(id) - 1]
              }
            >
              ← Back{id === "personal" ? " to workspace" : ""}
            </a>
            {verified && id !== "submit" && button(id, "Next →")}
          </div>
        </form>
        {id !== "personal" && <a href="/account">Return to workspace</a>}
      </article>
    );
  }
  if (!d)
    return (
      <article>
        <h1>Practitioner portal</h1>
        <a href="/apply/personal">Start application →</a>
      </article>
    );
  if (admin) await db.$transaction((t) => audit(t, u, "VIEW", doctorId));
  const open = requests.find((r) => r.status === "UNDER_REVIEW");
  const checks = open
    ? await db.verificationCheck.findMany({ where: { requestId: open.id } })
    : [];
  const camera = checks
    .filter((x) => x.provider === "local-vision")
    .sort((a, b) => +b.checkedAt - +a.checkedAt)[0];
  const faceBlocked = camera?.result !== "PASS";
  const issuer = checks
    .filter((x) => x.provider === "issuer-photo")
    .sort((a, b) => +b.checkedAt - +a.checkedAt)[0];
  const failed = checks.some(
    (x) => (x.provider === "mock" || x.provider === "authority") && x.result === "FAIL",
  );
  const clean=files.filter(f=>f.scanStatus==="CLEAN").length;
  const report=assess(checks,regs.length,degrees.length,clean,!faceBlocked,issuer?.result==="FAIL");
  const mismatches = checks.some((x) => x.provider === "mock")
    ? regs.flatMap((reg) => {
        const fields = differences({ ...d, ...reg });
        return fields.length
          ? [reg.registrationNumber + " · " + fields.join(", ")]
          : [];
      })
    : [];

  const ready = practice || confirmed(d.draft, mode());
  const editable = d.status === "PENDING";
  const complete = [
    !!d.fullName && ready,
    regs.length > 0,
    degrees.length > 0,
    types.every((t) => files.some((f) => f.type === t)),
    !editable && requests.length > 0,
  ];
  const next = Math.max(0, complete.indexOf(false));
  const count = complete.filter(Boolean).length;
  const titles = [
    "Personal details",
    "Medical registrations",
    "Qualifications",
    "Documents",
    "Face check & submission",
  ];
  return (
    <article className={admin ? "" : "portal"}>
      {error}
      {admin ? (
        <>
          {" "}
          {admin&&u.role==="ADMIN"&&<form action="/action" method="post"><input type="hidden" name="id" value={d.id}/><button name="op" value="endSessions">Sign applicant out of all sessions</button></form>}
          <small>{admin ? "Review case" : "Application timeline"}</small>
          <h1>{d.fullName}</h1>
          {badge(d.status)}
          <dl className="contactRecord">
            <div><dt>Date of birth</dt><dd>{d.dob}</dd></div>
            <div><dt>Gender</dt><dd>{d.gender}</dd></div>
            {saved.success && <div><dt>Phone type</dt><dd>{saved.data.phoneType}</dd></div>}
            <div><dt>Phone number</dt><dd>{d.phone}</dd></div>
          </dl>
          {regs.map((r) => (
            <p key={r.id}>
              {r.council} · {r.registrationNumber} · {r.registrationYear} ·{" "}
              {r.qualification} · {r.status}
            </p>
          ))}
          {degrees.map((a) => (
            <p key={a.id}>
              {a.degree} · {a.institution} · {a.year}
            </p>
          ))}
        </>
      ) : (
        <>
          <div className="portalTitle">
            <div>
              <small>Practitioner portal</small>
              <h1>My application</h1>
            </div>
            <mark>{editable ? "Draft" : d.status.replaceAll("_", " ")}</mark>
          </div>
          <div className="portalGrid">
            <aside>
              <section className="identityPanel">
                <div className="monogram">
                  {(d.fullName || u.email)
                    .split(" ")
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")
                    .toUpperCase()}
                </div>
                <h2>{d.fullName || "New applicant"}</h2>
                <div>{u.email}</div>
                <dl>
                  {[
                    [
                      "Email status",
                      practice
                        ? "Practice only"
                        : ready
                          ? mode() === "live"
                            ? "Verified"
                            : "Demo"
                          : "Unconfirmed",
                    ],
                    [
                      "Mobile (contact only)",
                      d.phone ? "•••• " + d.phone.slice(-4) : "Not added",
                    ],
                    ["Date of birth", d.dob || "Not added"],
                    ["Gender", d.gender || "Not added"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                {editable && (
                  <a href="/apply/personal">Edit personal details →</a>
                )}
              </section>
              <section className="resourcePanel"><small>Official register</small><h3>Medical licence</h3><p>Check a registration with the National Medical Commission.</p><a target="_blank" rel="noopener noreferrer" href="https://nmr.nmc.org.in/search-doctor">Open NMC register ↗</a></section>
              <section className="noticePanel">
                <strong>
                  {practice ? "Local practice account" : "Application privacy"}
                </strong>
                <p>
                  {practice
                    ? "Try the forms with fictional data. This account cannot submit a case or access patient care."
                    : "Issuer connections are pending. Use fictional documents only."}
                </p>
              </section>
            </aside>
            <div>
              <section className="progressPanel">
                <div className="stageCount" style={{background:"conic-gradient(#fdc598 "+(count*20)+"%,#ffffff38 0)"}}><span>{count}/5</span></div>
                <small>{editable ? "Next step" : "Application status"}</small>
                <h2>
                  {editable ? titles[next] : d.status.replaceAll("_", " ")}
                </h2>
                <p>{editable?"Complete the remaining sections.":"Application submitted · "+(open?date(open.submittedAt):date(d.updatedAt))}</p>{!editable && open && <a href="#assessment" className="btn">View assessment ↓</a>}
                <div className="segments">
                  {complete.map((ok, i) => (
                    <i key={i} className={ok ? "recorded" : ""} />
                  ))}
                </div>
                {editable && (
                  <a className="btn" href={"/apply/" + steps[next]}>
                    Continue application →
                  </a>
                )}
                {c && (
                  <a className="btn" href={"/profile/" + c.credentialId}>
                    View credential →
                  </a>
                )}
              </section>
              <section className="stepList">
                <h2>
                  {editable ? "Edit your application" : "Application details"}
                </h2>
                {titles.map((title, i) => {
                  const locked = i > 0 && !complete[0];
                  const row = (
                    <>
                      <span className={complete[i] ? "recorded" : ""}>
                        {complete[i] ? "✓" : i + 1}
                      </span>
                      <div>
                        <strong>{title}</strong>
                        <div>
                          {
                            [
                              d.fullName || "Enter your name and date of birth",
                              regs
                                .map(
                                  (r) =>
                                    r.council +
                                    " · " +
                                    r.registrationNumber +
                                    " · " +
                                    r.registrationYear +
                                    " · " +
                                    r.qualification +
                                    " · " +
                                    r.status,
                                )
                                .join(", ") ||
                                "Add a council and registration number",
                              degrees
                                .map(
                                  (a) =>
                                    a.degree +
                                    " · " +
                                    a.institution +
                                    " · " +
                                    a.year,
                                )
                                .join(", ") || "Add degree and institution",
                              files.length + " of 4 required files",
                              practice
                                ? "Preview only"
                                : editable
                                  ? "Review before submission"
                                  : "See review history below",
                            ][i]
                          }
                        </div>
                      </div>
                    </>
                  );
                  return editable ? (
                    <a key={i} href={"/apply/" + steps[locked ? 0 : i]}>
                      {row}
                      <b>
                        {locked
                          ? "Step 1"
                          : i === 4
                            ? "Review"
                            : i === 3
                              ? "Manage"
                              : complete[i]
                                ? "Edit"
                                : "Add"}{" "}
                        →
                      </b>
                    </a>
                  ) : (
                    <div key={i}>{row}</div>
                  );
                })}
              </section>
            </div>
          </div>
        </>
      )}
      {open && (
        <section>
          <small id="assessment">Verification report</small>
          <h2>{report.summary}</h2>
          <p>Clinical access is disabled. Local comparisons cannot establish licensure or document authenticity.</p>
          {checks.filter(x=>x.provider==="local-evidence").map(x=><details className="checkDetail" key={x.id} open={x.result!=="PASS"}><summary>{x.checkType} · {x.result==="PASS"?"Matched":x.result==="FAIL"?"Correction required":"Needs review"}</summary><p>{String((x.detail as {message:string}).message)}</p></details>)}
          {checks.some(x=>x.provider==="local-evidence"&&x.result!=="PASS")&&<p className="warn">Resolve the listed items before approval. To correct an upload, withdraw the application and resubmit. Inconclusive results require staff review.</p>}
          <dl className="checkLedger">
            {Object.entries({"Medical council and standing":report.registry,"Government identity":report.identity,"Degree issuer":report.degree,"Malware screening":clean+" of 4 files cleared","Camera and selfie":faceBlocked?"Unresolved":"Matched"}).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {checks.some(x=>x.provider==="mock")&&<p>Practice results use fictional records and cannot confirm official registration.</p>}
          {failed && (
            <p className="warn">
              Evidence check failed.{" "}
              {mismatches.length
                ? "Details that do not match the demo register: " +
                  mismatches.join("; ")
                : "Check the submitted details against the original documents."}
            </p>
          )}
          <p>
            {camera
              ? (camera.detail as { message: string }).message
              : "This case predates camera screening. Return it for a new capture."}
          </p>
          {faceBlocked && (
            <p className="warn">
              The automatic camera check is unresolved.{" "}
              {admin ? (
                "Request more information to reopen this application."
              ) : camera?.result === "MANUAL_REVIEW" ? (
                <a href="/apply/submit">View camera result →</a>
              ) : (
                "Withdraw and edit to retry at step 5."
              )}
            </p>
          )}
          <p>
            An active registration must belong to the applicant.
            A mismatch needs correction. Where issuer records are unavailable, a
            reviewer must confirm the evidence independently. This portal cannot
            authorize clinical access.
          </p>
          {!admin && d.status === "UNDER_REVIEW" && (
            <details>
              <summary>Withdraw and edit</summary>
              <p>
                This closes the current review and keeps your saved work. Edit
                or delete uploads in Files, then submit again.
              </p>
              <form {...post}>
                {hidden(open.id)}
                {button("withdraw", "Confirm withdrawal")}
              </form>
            </details>
          )}
        </section>
      )}
      {files.length > 0 && (
        <>
          <h2>Submitted claims</h2>
          <p>
            New uploads are scanned for malware. Earlier files marked UNSCANNED must pass screening before submission. CLEAN describes file safety only. Text comparison reads the first page in English and cannot prove authenticity.
          </p>
        </>
      )}
      {files.map((f) => (
        <section key={f.id} className="fileReview">
          <h3>{labels[f.type]}</h3>
          <a href={link(f.id, u.id)}>↓ {f.fileName}</a> ·{" "}
          {Math.ceil(f.size / 1024)} KB · {f.scanStatus}
          {!admin&&f.type!=="SELFIE"&&<ReadDocument id={f.id}/>}
          {admin && open && (
            <>
              <p>{instructions[f.type]}</p>
              <label>
                Review result
                <select
                  name={"review_" + f.type}
                  form="decision"
                  defaultValue="MANUAL_REVIEW"
                >
                  <option value="MANUAL_REVIEW">Not reviewed</option>
                  <option value="PASS">Checked and consistent</option>
                  <option value="FAIL">Needs correction</option>
                </select>
              </label>
            </>
          )}
        </section>
      ))}
      {admin && c && (
        <p>
          <a href={"/profile/" + c.credentialId}>Public credential ↗</a>
        </p>
      )}
      {await Promise.all(
        requests.map(async (r) => (
          <section key={r.id}>
            <small>{date(r.submittedAt)} · Submitted</small>
            <p>
              {r.status} {r.decisionReason}
            </p>
            {(
              await db.verificationCheck.findMany({
                where: { requestId: r.id },
              })
            )
              .filter(
                (x) =>
                  admin ||
                  x.provider === "file-review" ||
                  x.provider === "local-vision",
              )
              .map((x) => (
                <p key={x.id}>
                  {x.provider} / {x.checkType} · {x.result} ·{" "}
                  {(x.detail as { message: string }).message}
                </p>
              ))}
          </section>
        )),
      )}
      {open && (
        <section>
          <small>Independent portrait check</small>
          <h3>
            {issuer?.result === "PASS"
              ? "Portraits matched"
              : issuer
                ? "Mismatch · Approval blocked"
                : "Awaiting an issuer portrait"}
          </h3>
          {admin && (
            <>
              <p>
                Compare the saved selfie to a portrait obtained independently
                from an authorized issuer. Do not reuse an applicant upload. Use
                only consented test material in this local evaluation. The
                comparison image is discarded after processing.
              </p>
              {q.portrait && (
                <p className="warn">
                  Cannot compare. Check for one clear, different portrait and an
                  active request.
                </p>
              )}
              {!issuer && (
                <form
                  action="/api/issuer"
                  method="post"
                  encType="multipart/form-data"
                >
                  <input type="hidden" name="requestId" value={open.id} />
                  <label>
                    Independent portrait · JPEG or PNG, 3 MB maximum
                    <input
                      name="image"
                      type="file"
                      accept="image/jpeg,image/png"
                      required
                    />
                  </label>
                  <label>
                    Source reference · no government identifiers
                    <input
                      name="source"
                      required
                      maxLength={64}
                      placeholder="Issuer case reference"
                    />
                  </label>
                  <label>
                    <input name="authorized" type="checkbox" required /> I
                    obtained this portrait independently and have permission to
                    compare it.
                  </label>
                  <button>Compare portraits</button>
                </form>
              )}
              <a
                href="https://nmr.nmc.org.in/search-doctor"
                target="_blank"
                rel="noreferrer"
              >
                Open NMC register ↗
              </a>
            </>
          )}
        </section>
      )}
      {admin && (
        <form id="decision" {...post}>
          {hidden(d.id)}
          {open && (
            <>
              <input type="hidden" name="request" value={open.id} />
              <h2>Independent checks · evaluation only</h2>
              <p>
                Use fictional references only. Never rely on a screenshot,
                selfie, or an applicant’s link. If anything is missing or
                suspicious, request more information.
              </p>
              <p>
                Live call prompt · {promptFor(open.id)} If the call looks
                manipulated, stop the review.
              </p>
              <label>
                Registry check reference
                <input name="councilRef" placeholder="demo-register" />
              </label>
              <label>
                Issuer confirmation reference
                <input name="issuerRef" placeholder="demo-university" />
              </label>
              <label>
                Live call reference
                <input name="callRef" placeholder="demo-video" />
              </label>
              <p>
                Download and inspect each file during this review. Mark all four
                consistent before approval. Enter three distinct references and
                complete all checks. This records a reviewer’s statement only.
              </p>
              {[
                "Checked all active registrations against the NMC and council registers",
                "Confirmed each award directly with its issuer",
                "Completed live challenge and matched an independent issuer photo",
              ].map((s, i) => (
                <label key={s}>
                  <input
                    type="checkbox"
                    name={["register", "degree", "identity"][i]}
                  />{" "}
                  {s}
                </label>
              ))}
            </>
          )}
          <p>
            Decision feedback is visible to the applicant. Explain corrections
            without sensitive details.
          </p>
          <textarea
            name="notes"
            placeholder="Notes · reason required except for approval"
          />
          {open && (
            <>
              <button
                name="op"
                value="approve"
                disabled={
                  !!process.env.MEDVERIFY_POSTGRES_URL || process.env.VERIFICATION_PROVIDER === "authority" || issuer?.result !== "PASS" ||
                  !evidenceComplete(checks) || process.env.NODE_ENV==="production" || !!process.env.MEDVERIFY_POSTGRES_URL || process.env.VERIFICATION_PROVIDER==="authority" ||
                  faceBlocked ||
                  failed ||
                  files.length !== 4
                }
              >
                Approve
              </button>
              {button("info", "Request more info")}
              {button("reject", "Reject")}
            </>
          )}
          {c && ["VERIFIED", "SUSPENDED"].includes(d.status) && (
            <>
              {button("suspend", "Suspend")}
              {button("revoke", "Revoke")}
            </>
          )}
        </form>
      )}
    </article>
  );
}
