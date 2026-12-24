"use client";
import { useEffect, useRef, useState } from "react";

// Split a batch across requests so each stays below the hosted request limit.
export function HostedUpload() {
  const status = useRef<HTMLParagraphElement>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const form = status.current?.closest("form");
    if (!form) return;
    let busy = false;
    async function save(event: SubmitEvent) {
      if (!form) return;
      if (busy) {
        event.preventDefault();
        return;
      }
      const entries = Array.from(new FormData(form)).filter(
        (entry): entry is [string, File] =>
          entry[1] instanceof File && entry[1].size > 0,
      );
      if (!entries.length) return;
      event.preventDefault();
      if (entries.some(([, f]) => f.size > 4000000)) {
        setMessage("Choose files up to 4 MB each.");
        return;
      }

      busy = true;
      const controls = Array.from(
        form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
          "button:enabled,input:enabled",
        ),
      );
      controls.forEach((el) => (el.disabled = true));
      try {
        for (const [index, [kind, file]] of entries.entries()) {
          setMessage(
            "Processing document " +
              (index + 1) +
              " of " +
              entries.length +
              "…",
          );
          const body = new FormData();
          body.set("op", "files");
          body.set(kind, file);
          const res = await fetch("/action", { method: "POST", body });
          const url = new URL(res.url);
          if (!res.ok || !res.redirected || url.origin !== location.origin)
            throw Error();
          if (
            url.pathname !== "/apply/files" ||
            !url.searchParams.has("missing") ||
            index === entries.length - 1
          ) {
            if (url.pathname === "/apply/submit" && index < entries.length - 1)
              continue;
            location.assign(url.href);
            return;
          }
        }
      } catch {
        busy = false;
        controls.forEach((el) => (el.disabled = false));
        setMessage("Upload interrupted. Check your connection and try again.");
      }
    }
    form.addEventListener("submit", save);
    return () => form.removeEventListener("submit", save);
  }, []);
  return (
    <p role="status" ref={status}>
      {message}
    </p>
  );
}
