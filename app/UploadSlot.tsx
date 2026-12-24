"use client";
import { CameraPair } from "./CameraPair";
import { useRef, useState } from "react";
export function UploadSlot({
  kind,
  title,
  saved,
  href,
  onSaved,
}: {
  kind: string;
  title: string;
  saved?: string;
  href?: string;
  onSaved?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [stored, setStored] = useState(saved),
    [chosen, setChosen] = useState(false),
    [fresh, setFresh] = useState(false),
    [generation, setGeneration] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  async function remove() {
    if (
      !stored ||
      !window.confirm("Permanently delete the saved " + title + "?")
    )
      return;
    setBusy(true);
    try {
      const r = await fetch("/action", {
        method: "POST",
        body: new URLSearchParams({ op: "deleteFile", id: stored }),
      });
      if (r.status !== 204) throw Error();
      setStored(undefined);
      setFresh(false);
      setGeneration((v) => v + 1);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      id={kind === "SELFIE" ? "selfie" : undefined}
      className="mb-4 rounded-xl border border-emerald-900/20 px-4 py-2"
    >
      <legend className="font-semibold">{title}</legend>
      {stored && !onSaved && (
        <div>
          {href && !fresh ? (
            <a href={href}>Download saved file</a>
          ) : kind === "SELFIE" ? (
            "Face photo saved"
          ) : (
            "Portrait saved"
          )}{" "}
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={remove}
          >
            {busy ? "Deleting…" : "Delete saved file"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert">
          Could not delete this file. Refresh your workspace and check the
          application status.
        </p>
      )}
      {kind === "SELFIE" ? (
        <CameraPair
          key={generation}
          stored={stored}
          onStore={(id) => {
            setStored(id);
            setFresh(true);
          }}
          onContinue={onSaved}
        />
      ) : (
        kind !== "portrait" && (
          <>
            <label>
              {stored ? "Replacement file" : "Upload file"}
              <input
                ref={input}
                type="file"
                name={kind}
                onChange={(e) => setChosen(!!e.target.files?.length)}
                accept="image/png,image/jpeg,application/pdf"
              />
            </label>
            {chosen && (
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (input.current) input.current.value = "";
                  setChosen(false);
                }}
              >
                Clear selection
              </button>
            )}
          </>
        )
      )}
    </fieldset>
  );
}
