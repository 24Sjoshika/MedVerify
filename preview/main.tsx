import { createRoot } from "react-dom/client";
import { Brand, Dashboard } from "../app/Dashboard";
import { RegistryHome } from "../app/RegistryHome";
import "../app/style.css";
import "../app/portal.css";
import "../app/front.css";

const search = location.pathname.startsWith("/search");
const home = location.pathname === "/";
createRoot(document.getElementById("root")!).render(
  <>
    <aside
      style={{
        padding: 12,
        textAlign: "center",
        background: "#ffe6cf",
        color: "#173e39",
      }}
    >
      Public preview · Fictional records only · Account access and uploads are
      closed
    </aside>
    {!search && (
      <header>
        <nav>
          <Brand />
          <a href="/search">Verify a credential →</a>
        </nav>
      </header>
    )}
    <main>
      {home ? (
        <Dashboard />
      ) : search ? (
        <RegistryHome
          signedIn={false}
          searched={false}
          help={new URLSearchParams(location.search).get("panel") === "help"}
        />
      ) : (
        <article>
          <small>MedVerify preview</small>
          <h1>Practitioner workspace</h1>
          <p>
            Account access and uploads are closed in this public preview.
            Explore the credential search with fictional sample records.
          </p>
          <a className="btn" href="/search">
            Explore credential search →
          </a>
        </article>
      )}
    </main>
  </>,
);
