import "./style.css";
import "./portal.css";
import "./front.css";
import { Brand } from "./Dashboard";
import { current } from "../lib/auth";
export const metadata = { title: "MedVerify | Practitioner credentials" };
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const u = await current();
  return (
    <html lang="en">
      <body>
        {process.env.MEDVERIFY_POSTGRES_URL && (
          <div
            style={{ background: "#ffdec7", textAlign: "center", padding: 10 }}
          >
            Online preview · Use fictional information only. Official
            verification is awaiting provider access.
          </div>
        )}
        <header>
          <nav>
            <Brand />
            <a href="/search">Verify a credential</a>
            {u ? (
              <>
                <a href={u.role === "DOCTOR" ? "/account" : "/admin"}>
                  My workspace
                </a>
                <form action="/action" method="post">
                  <button name="op" value="logout">
                    Sign out
                  </button>
                </form>
              </>
            ) : (
              <>
                {" "}
                <a className="btn" href="/login">
                  Sign in
                </a>
                <a className="createNav" href="/signup">
                  Create account
                </a>
              </>
            )}
          </nav>
        </header>
        <main>{children}</main>
        <footer className="serviceFoot">
          <div>
            <strong>MedVerify India</strong>
            <p>Independent credential portal</p>
            <a href="/search">Verify a credential →</a>
            <a href="/account">Applicant workspace →</a>
            {u?.role === "DOCTOR" && (
              <a href="/account/delete">Delete my account</a>
            )}
          </div>
          <div>
            <strong>Applicant support</strong>
            <a href="/search?panel=help">Help, privacy &amp; accessibility</a>
            {process.env.SUPPORT_EMAIL && <p>{process.env.SUPPORT_EMAIL}</p>}
            {process.env.SUPPORT_PHONE && <p>{process.env.SUPPORT_PHONE}</p>}
          </div>
          {(process.env.DESK_ADDRESS || process.env.DESK_HOURS) && (
            <div>
              <strong>Grievance desk</strong>
              {process.env.DESK_HOURS && <p>{process.env.DESK_HOURS}</p>}
              {process.env.DESK_ADDRESS && <p>{process.env.DESK_ADDRESS}</p>}
            </div>
          )}
          <div>
            <strong>Portal information</strong>
            <a
              href="https://nmr.nmc.org.in/search-doctor"
              target="_blank"
              rel="noopener noreferrer"
            >
              National Medical Register ↗
            </a>
            <p>Official registry checks are unavailable in this preview.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
