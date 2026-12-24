export function Brand() {
  return (
    <a href="/" className="brandMV" aria-label="MedVerify home">
      <svg
        viewBox="0 0 48 48"
        width="44"
        height="44"
        fill="none"
        aria-hidden="true"
      >
        <rect width="48" height="48" rx="14" fill="#00685d" />
        <path
          d="M9 32V15l10 12 6-8"
          stroke="white"
          strokeWidth="4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d="m20 29 6 6 13-22"
          stroke="#ffd3ab"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      MedVerify
    </a>
  );
}
export function Dashboard({ role }: { role?: string }) {
  const workspace = role === "DOCTOR" ? "/account" : role ? "/admin" : "/login";
  return (
    <div className="frontMV">
      <div className="frontHero">
        <div className="frontWords">
          <div className="frontLabel">
            Medical registration &amp; credential verification
          </div>
          <h1>
            Doctor verification
            <br />
            dashboard
          </h1>
          <p>
            Review a MedVerify credential or sign in to complete your own
            verification.
          </p>
          <div className="frontLinks">
            <a href="/search">
              Verify a doctor <span>→</span>
            </a>
            <a href={workspace}>
              {role ? "My workspace" : "Doctor & staff sign in"} <span>↗</span>
            </a>
            {!role && (
              <a className="createMV" href="/signup">
                Create account <span>+</span>
              </a>
            )}
          </div>
        </div>
        <svg
          className="ribbon"
          viewBox="0 0 860 500"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          fill="none"
        >
          <defs>
            <linearGradient id="sea">
              <stop stopColor="#50ae9f" />
              <stop offset=".52" stopColor="#99e5ce" />
              <stop offset="1" stopColor="#ffcca0" />
            </linearGradient>
          </defs>
          {[0, 1].map((g) => (
            <g
              key={g}
              className={"wave wave" + g}
              stroke={g ? "#ffa975" : "url(#sea)"}
              opacity={g ? ".52" : ".74"}
              strokeWidth={g ? ".95" : "1.2"}
            >
              {Array.from({ length: g ? 17 : 42 }, (_, i) => (
                <path
                  key={i}
                  d={
                    g
                      ? `M-100 ${350 + i * 4} C260 ${480 - i * 19} 328 ${-135 + i * 12} 535 ${225 + i * 6} S840 ${360 - i * 9} 1000 42`
                      : `M-100 ${380 - i * 3} C180 ${220 + i * 10} 298 ${-162 + i * 15} 485 ${175 + i * 5} S740 ${446 - i * 11} 1000 ${-15 + i * 6}`
                  }
                />
              ))}
            </g>
          ))}
        </svg>
      </div>
      <div className="frontBody">
        <div className="frontLabel">Quick access</div>
        <div className="frontCards">
          {[
            [
              role ? "Application workspace" : "Doctor registration",
              role
                ? "Review your current tasks and verification status."
                : "Create an account and verify your email.",
              role ? workspace : "/signup",
              "M4 21v-2a6 6 0 0 1 12 0v2 M10 11a4 4 0 1 0 0-8 4 4 0 1 0 0 8 M17 9h6m-3-3v6",
            ],
            [
              "Sign in with an email code",
              "Receive a one-time code at your registered email address.",
              "/code-login",
              "M4 11h16v11H4z M7 11V7a5 5 0 0 1 10 0v4 M12 15v3",
            ],
            [
              "National Medical Register",
              "Check a real registration on the official NMC website.",
              "https://nmr.nmc.org.in/search-doctor",
              "M2 8l10-6 10 6H2 M5 11v7m5-7v7m4-7v7m5-7v7M2 21h20",
            ],
          ].map(([title, copy, path, d]) => (
            <a href={path} key={title}>
              <svg
                width="29"
                height="29"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={d} />
              </svg>
              <span>{path.startsWith("http") ? "↗" : "→"}</span>
              <h2>{title}</h2>
              <p>{copy}</p>
            </a>
          ))}
        </div>
        <div className="frontNote">
          Independent preview · Use fictional applicant information only.
          MedVerify checks issued portal IDs and sample records. Live council
          verification is unavailable.
        </div>
      </div>
    </div>
  );
}
