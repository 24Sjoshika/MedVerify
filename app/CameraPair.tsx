"use client";
import { useEffect, useRef, useState } from "react";

export function CaptureGuide({
  eyes = false,
  close = false,
}: {
  eyes?: boolean;
  close?: boolean;
}) {
  return (
    <svg
      className="captureGuide"
      viewBox="0 0 1000 1000"
      aria-hidden="true"
      fill="none"
      stroke="#b5fff0"
      strokeWidth="6"
    >
      {eyes ? (
        [385, 615].map((x) => (
          <g key={x} transform={"translate(" + x + " 440)"}>
            <path d="M-87 0 Q0 -100 87 0 Q0 100 -87 0Z" />
            <circle r="28" strokeDasharray="9 6" />
            <circle r="6" fill="#b5fff0" />
          </g>
        ))
      ) : (
        <g transform={close ? "translate(-95 -95) scale(1.19)" : undefined}>
          <ellipse cx="500" cy="500" rx="247" ry="354" strokeWidth="5" />
          <path
            d="M200 245v-90h90m420 0h90v90m0 510v90h-90m-420 0h-90v-90"
            stroke="#ffcdab"
            strokeWidth="11"
            strokeLinecap="round"
          />
          <path d="M260 435h480" strokeDasharray="10 14" strokeWidth="3" />
        </g>
      )}
    </svg>
  );
}

type Shot = { blob: Blob; preview: string; proof: string; expiry: number };
export function CameraPair({
  stored,
  onStore,
  onContinue,
}: {
  stored?: string;
  onStore: (id: string) => void;
  onContinue?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);

  const [active, setActive] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  const [face, setFace] = useState<Shot>(),
    [eyes, setEyes] = useState<string>(),
    [error, setError] = useState("");
  const [consent, setConsent] = useState(!!onContinue);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const form = panel.current?.closest("form");
    const pause = (event: Event) => {
      event.preventDefault();
      setError("Finish both captures or cancel the camera before continuing.");
      panel.current?.scrollIntoView({ block: "center" });
    };
    form?.addEventListener("submit", pause);
    return () => form?.removeEventListener("submit", pause);
  }, [active]);
  useEffect(() => {
    const v = video.current;
    if (!active || !v) return;
    let closed = false,
      stream: MediaStream | undefined;
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        v!.srcObject = stream;
        await v!.play();
        if (!closed) setReady(true);
      } catch {
        if (!closed) {
          setError(
            "Allow camera access, close other camera apps and try again.",
          );
          setActive(false);
        }
      }
    }
    void open();
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
      v.srcObject = null;
    };
  }, [active]);
  function reset() {
    setFace(undefined);
    setEyes(undefined);
    setError("");
  }
  async function capture() {
    const v = video.current;
    if (!v || !v.videoWidth || v.readyState < 2 || busy || document.hidden)
      return;
    setBusy(true);
    setError("");
    try {
      const size = Math.min(v.videoWidth, v.videoHeight);
      const c = document.createElement("canvas");
      c.width = c.height = Math.min(800, size);
      c.getContext("2d")!.drawImage(
        v,
        (v.videoWidth - size) / 2,
        (v.videoHeight - size) / 2,
        size,
        size,
        0,
        0,
        c.width,
        c.height,
      );
      const blob = await new Promise<Blob>((ok, no) =>
        c.toBlob(
          (b) => (b ? ok(b) : no(Error("Camera frame unavailable."))),
          "image/jpeg",
          0.93,
        ),
      );
      const body = new FormData();
      body.set("consent", "yes");
      body.set("stage", face ? "eyes" : "face");
      body.set("face", face?.blob || blob, "face.jpg");
      if (face) {
        body.set("eyes", blob, "eyes.jpg");
        body.set("proof", face.proof);
        body.set("expiry", String(face.expiry));
      }
      const res = await fetch("/api/selfie", { method: "POST", body });
      const result = await res.json();
      if (!res.ok) {
        setError(result.error || "Please try again.");
        return;
      }
      if (!face && result.ready) {
        setFace({
          blob,
          proof: result.proof,
          expiry: result.expiry,
          preview: c.toDataURL("image/jpeg", 0.9),
        });
      } else if (face && result.saved && result.id) {
        const crop = document.createElement("canvas");
        crop.width = 440;
        crop.height = 150;
        crop
          .getContext("2d")!
          .drawImage(
            c,
            c.width * 0.26,
            c.height * 0.355,
            c.width * 0.48,
            c.height * 0.17,
            0,
            0,
            440,
            150,
          );
        setEyes(crop.toDataURL("image/jpeg", 0.94));
        setReady(false);
        setActive(false);
        onStore(result.id);
      } else throw Error();
    } catch {
      setError(
        "Capture could not be confirmed. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="referencePair" ref={panel}>
      {!onContinue && !active && (
        <label>
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />{" "}
          I consent to face and eye comparison. My face photo is saved. The
          separate eye view is processed temporarily.
        </label>
      )}
      {active && (
        <>
          <small>Capture {face ? "2 of 2" : "1 of 2"}</small>
          <h3>{face ? "Align both eyes" : "Fit your face inside the oval"}</h3>
          <p>
            {face
              ? "Look straight ahead. Centre each eye inside its outline and keep both eyes open."
              : "Keep your forehead and chin inside the guide. Align your eyes with the dotted line."}
          </p>
          <div className="pairLens">
            <video ref={video} playsInline muted />
            <CaptureGuide eyes={!!face} />
          </div>
        </>
      )}
      <div className="pairButtons">
        {active ? (
          <>
            <button type="button" disabled={!ready || busy} onClick={capture}>
              {busy ? "Checking…" : face ? "Capture eyes" : "Capture face"}
            </button>
            {face && (
              <button type="button" disabled={busy} onClick={reset}>
                Retake face
              </button>
            )}
            <button
              className="danger"
              type="button"
              disabled={busy}
              onClick={() => {
                setReady(false);
                setActive(false);
                reset();
              }}
            >
              Cancel camera
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={!consent}
            onClick={() => {
              reset();
              setActive(true);
            }}
          >
            {stored ? "Retake captures" : "Open camera"}
          </button>
        )}
      </div>
      {error && (
        <p className="warn" role="alert">
          {error.replace(/^Pose: /, "")}
        </p>
      )}
      <div className="pairTray" aria-live="polite">
        {(
          [
            ["Face", face?.preview],
            ["Eyes", eyes],
          ] as const
        ).map(([title, src]) => (
          <figure key={title}>
            <div>
              {src ? (
                <img alt={title + " capture"} src={src} />
              ) : (
                <CaptureGuide eyes={title === "Eyes"} />
              )}
            </div>
            <figcaption>
              {title} · {src ? "Captured" : "Waiting"}
            </figcaption>
          </figure>
        ))}
      </div>
      {eyes && <p role="status">Face photo saved. Eye alignment confirmed.</p>}
      {eyes && onContinue && (
        <button type="button" onClick={onContinue}>
          Continue to verification →
        </button>
      )}
    </div>
  );
}
