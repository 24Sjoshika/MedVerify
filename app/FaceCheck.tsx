"use client";
import { needsImageReview } from "../lib/cameraOutcome";
import { CaptureGuide } from "./CameraPair";
import { UploadSlot } from "./UploadSlot";
import { useRouter } from "next/navigation";
import { useRef, useState, useEffect } from "react";
import type { Signals } from "../lib/face";
const prompts: Record<string, string> = {
  centre:
    "Look straight at the camera. Keep your face inside the oval for a moment.",
  left: "Turn slightly to your left ←",
  right: "Turn slightly to your right →",
};
const labels: Record<keyof Signals, string> = {
  movement: "Requested movements",
  sameFace: "Same face across frames",
  reference: "Match to camera photo",
  presentation: "Print and screen replay check",
  synthetic: "Synthetic image check",
};
async function post(op: string, data = new FormData()) {
  data.set("op", op);
  data.set("consent", "yes");
  const res = await fetch("/api/face", { method: "POST", body: data });
  if(res.status===413) throw Error("Camera images are too large. Restart at a lower resolution.");
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Capture unavailable.");
  return result;
}
export function FaceCheck({
  initial,
  initialMissing = [],
  review = false,

  initialAttempts = 0,
}: {
  initial: Signals | null;
  initialMissing?: string[];
  review?: boolean;
  initialAttempts?: number;
}) {
  const router = useRouter();

  const [missing, setMissing] = useState<string[]>(initialMissing);
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    run = useRef(0);
  const [status, setStatus] = useState("Checking camera access…");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    let permission: PermissionStatus | undefined;
    const media = navigator.mediaDevices;
    async function inspect() {
      if (!media?.getUserMedia) {
        setStatus(
          "Camera access is unavailable here. Open this page in Chrome or Edge on localhost.",
        );
        return;
      }
      try {
        permission = await navigator.permissions.query({
          name: "camera" as PermissionName,
        });
        if (!active) return;
        permission.onchange = () => setRefresh((n) => n + 1);
      } catch {
        /* Some browsers only expose permission at capture time. */
      }
      let cameras: MediaDeviceInfo[] = [];
      try {
        cameras = (await media.enumerateDevices()).filter(
          (d) => d.kind === "videoinput" && !!d.deviceId,
        );
      } catch {}
      if (!active) return;
      setDevices(cameras);
      if (device && !cameras.some((c) => c.deviceId === device)) setDevice("");
      setStatus(
        permission?.state === "denied"
          ? "Camera blocked in this browser. Allow Camera for localhost in site settings, then retry. If there is no camera setting, use Chrome or Edge."
          : permission?.state === "granted"
            ? cameras.length
              ? "Camera permission granted. Ready to start."
              : "Permission granted, but no camera is visible. Check Windows camera privacy settings."
            : "Select Start camera and allow access when prompted.",
      );
    }
    const update = () => setRefresh((n) => n + 1);
    void inspect();
    media?.addEventListener?.("devicechange", update);
    window.addEventListener("focus", update);
    return () => {
      active = false;
      if (permission) permission.onchange = null;
      media?.removeEventListener?.("devicechange", update);
      window.removeEventListener("focus", update);
    };
  }, [refresh, device]);
  const [attempts, setAttempts] = useState(
    Math.max(
      initialAttempts,
      initial && !Object.values(initial).every(Boolean) ? 1 : 0,
    ),
  );
  const [auto, setAuto] = useState(false);
  const poseFailures = useRef(0);
  const [replace, setReplace] = useState(false);
  const [savedNow, setSavedNow] = useState(false);
  const [deviceIssue, setDeviceIssue] = useState(false);
  const [technical, setTechnical] = useState(false);
  const [attached, setAttached] = useState(false);
  const [busy, setBusy] = useState(false),
    [prompt, setPrompt] = useState(""),
    [error, setError] = useState(""),
    [consent, setConsent] = useState(false),
    [result, setResult] = useState(initial);
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }
  useEffect(() => {
    const token = run;
    return () => {
      token.current++;
      stop();
    };
  }, []);
  const [plan, setPlan] = useState<string[]>([]),
    [index, setIndex] = useState(0),
    [checking, setChecking] = useState(false),
    [photos, setPhotos] = useState<string[]>([]);
  const token = useRef(""),
    frames = useRef<Blob[]>([]);
  const needsReview = needsImageReview(result);
  const pose = plan[index] || "centre",
    accepted = photos.length > index;
  const title = (k: string, i: number) =>
    i === 3
      ? "Align your eyes"
      : {
          centre: "Face forward",
          left: "Turn left",
          right: "Turn right",
        }[k] || k;
  function resetPhotos() {
    frames.current = [];
    setPhotos([]);

    setIndex(0);
    setPlan([]);
    setChecking(false);
  }
  useEffect(() => {
    if (!busy || !plan.length) return;
    const timer = setTimeout(() => {
      run.current++;
      stop();
      resetPhotos();
      setBusy(false);
      setPrompt("");
      setError("The 10-minute check expired. Start again.");
    }, 600000);
    return () => clearTimeout(timer);
  }, [busy, plan]);
  const autoReady =
    (index === 0 || auto) &&
    busy &&
    plan.length > 0 &&
    !checking &&
    !accepted &&
    !error;
  const autoTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!autoReady) return;
    const timer = setTimeout(
      () => autoTrigger.current?.click(),
      index === 0 ? 900 : 4200,
    );
    return () => clearTimeout(timer);
  }, [autoReady, index]);
  async function capture() {
    const id = run.current;
    if (checking || accepted || !plan.length) return;
    setChecking(true);
    setError("");
    setPrompt(index === 0 ? "Capturing your face…" : "Hold this pose…");
    try {
      const v = video.current!,
        c = document.createElement("canvas");
      c.width = Math.round(v.videoWidth * Math.min(1, 720 / Math.max(v.videoWidth,v.videoHeight)));
      c.height = Math.round((c.width * v.videoHeight) / v.videoWidth);
      const pair: Blob[] = [];
      for (const delay of index === 0 ? [100, 420] : [300, 650]) {
        await new Promise((r) => setTimeout(r, delay));
        if (run.current !== id) return;
        if (document.hidden || v.readyState < 2)
          throw Error("Keep this tab visible and retry.");
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        pair.push(
          await new Promise<Blob>((ok, no) =>
            c.toBlob(
              (b) => (b ? ok(b) : no(Error("Frame unavailable"))),
              "image/jpeg",
              0.93,
            ),
          ),
        );
      }
      if (run.current !== id) return;
      setPrompt("Checking this pose…");
      const data = new FormData();
      data.set("token", token.current);
      data.set("index", String(index));
      for (const b of [...frames.current.slice(0, 2), ...pair])
        data.append("frame", b, "capture.jpg");
      const response = await post("pose", data);
      if (run.current !== id) return;
      if (!response.accepted) throw Error("Try this pose again.");
      poseFailures.current = 0;
      setTechnical(false);
      frames.current.push(pair[0], pair[pair.length - 1]);
      let preview = c;
      if (pose === "eyes") {
        const [x, y, w, h] = response.eyeBox;
        const crop = document.createElement("canvas");
        crop.width = 300;
        crop.height = 90;
        crop
          .getContext("2d")!
          .drawImage(
            c,
            (x - w) * c.width,
            (y - 0.3 * h) * c.height,
            2 * w * c.width,
            0.6 * h * c.height,
            0,
            0,
            300,
            90,
          );
        preview = crop;
      }
      setPhotos((old) => [...old, preview.toDataURL("image/jpeg", 0.83)]);
      setPrompt(
        pose === "eyes"
          ? "✓ Both eyes aligned and captured"
          : "✓ Pose accepted",
      );
      if (pose === "eyes") {
        stop();
        await finish();
      }
    } catch (e) {
      if (id === run.current) {
        poseFailures.current++;
        if (poseFailures.current >= 2) setTechnical(true);
        const message = e instanceof Error ? e.message : "Retry this pose.";
        if (
          index === 0 &&
          poseFailures.current < 3 &&
          /no face detected|centre your whole face|face too small|face forward|lighting|face is in shadow/i.test(
            message,
          )
        ) {
          setPrompt(
            message.replace(/^Pose: /, "") + " Retrying automatically…",
          );
        } else {
          setError(message);
          setPrompt("");
        }
      }
    } finally {
      if (id === run.current) setChecking(false);
    }
  }
  async function finish() {
    const id = run.current;
    setChecking(true);
    setError("");
    setPrompt(
      "Checking your face, movement and image authenticity. Borderline results are rechecked automatically…",
    );
    try {
      const data = new FormData();
      data.set("token", token.current);
      for (const b of frames.current) data.append("frame", b, "capture.jpg");
      const answer = await post("finish", data);
      if (id === run.current) {
        setMissing(answer.missing || []);

        setAttempts(
          Math.min(2, (answer.failedAttempts || 0) + (review ? 1 : 0)),
        );
        setAttached(!!answer.attached);
        setResult(answer.signals);
      }
    } catch (e) {
      if (id === run.current) {
        setTechnical(true);
        setError(e instanceof Error ? e.message : "Restart the camera.");
      }
    } finally {
      if (id === run.current) {
        frames.current = [];
        stop();
        setBusy(false);
        setChecking(false);
        setPrompt("");
      }
    }
  }
  async function start() {
    resetPhotos();
    const id = ++run.current;
    setResult(null);
    setMissing([]);

    poseFailures.current = 0;
    setTechnical(false);
    setBusy(true);
    setError("");
    setSavedNow(false);
    setDeviceIssue(false);
    setPrompt("Preparing the camera check…");
    try {
      const challenge = await post("start");
      if (run.current !== id) return;
      setPrompt("Allow camera access");
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error(
          "Open on localhost or HTTPS in a browser with camera access.",
        );
      const media = navigator.mediaDevices;
      let camera: MediaStream;
      try {
        camera = await media.getUserMedia({
          video: {
            ...(device
              ? { deviceId: { exact: device } }
              : { facingMode: { ideal: "user" } }),
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch (e) {
        if (
          run.current !== id ||
          !(e instanceof DOMException) ||
          ![
            "OverconstrainedError",
            "NotFoundError",
            "AbortError",
            "NotReadableError",
          ].includes(e.name)
        )
          throw e;
        setPrompt("Retrying with the default camera…");
        setDevice("");
        camera = await media.getUserMedia({ video: true, audio: false });
      }
      if (run.current !== id) {
        camera.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = camera;
      const v = video.current!;
      v.muted = true;
      v.playsInline = true;
      v.srcObject = camera;
      await Promise.race([
        v.play(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                Error(
                  "Camera preview timed out. Close other camera apps and retry.",
                ),
              ),
            10000,
          ),
        ),
      ]);
      if (run.current !== id) return;
      if (!v.videoWidth || !v.videoHeight)
        throw Error("No video received. Select a different camera or retry.");
      v.scrollIntoView({ block: "center" });
      if (run.current !== id) return;
      token.current = challenge.token;
      setPlan(challenge.poses);
      setPrompt("");
    } catch (e) {
      if (run.current === id) {
        const referenceError = e instanceof Error && /selfie/i.test(e.message);
        setReplace(referenceError && !review);
        setTechnical(!referenceError);
        setDeviceIssue(e instanceof DOMException);
        setRefresh((n) => n + 1);
        const issues: Record<string, string> = {
          NotAllowedError:
            "Camera permission denied. Allow camera access for localhost or open this page in Chrome or Edge.",
          SecurityError:
            "This browser blocks camera access. Try Chrome or Edge.",
          NotFoundError:
            "No camera found. Connect a webcam or enable the built-in camera.",
          NotReadableError:
            "Camera could not start. Close other camera apps and check the laptop privacy shutter.",
          OverconstrainedError:
            "This camera cannot provide video. Choose another camera.",
          AbortError:
            "Camera startup was interrupted. Close other camera apps and retry.",
        };
        setError(
          e instanceof DOMException
            ? issues[e.name] ||
                "Camera error (" + e.name + "). Retry in Chrome or Edge."
            : e instanceof Error
              ? e.message
              : "Try again.",
        );
      }
      if (run.current === id) {
        stop();
        setBusy(false);
        setPrompt("");
      }
    }
  }
  return (
    <section className="faceCheck">
      {result && !busy && (
        <section aria-label="Camera results" className="checkSummary">
          <strong>
            {Object.values(result).every(Boolean)
              ? "✓ Camera verified"
              : "Camera check results"}
          </strong>
          {(Object.keys(labels) as (keyof Signals)[]).map((k) => (
            <div key={k}>
              <span>{labels[k]}</span>
              <b className={result[k] ? "ok" : "unresolved"}>
                {result[k] ? "Passed" : "Unresolved"}
              </b>
            </div>
          ))}
          {!result.synthetic && (
            <p>
              Image authenticity remains uncertain. This does not establish that
              an image was altered.
            </p>
          )}
        </section>
      )}
      {review && !busy && !attached && (
        <p>
          Optional retest · A passing result updates this case automatically.
        </p>
      )}
      <small>Identity check · 4 views</small>
      <h2>Face verification</h2>
      <p>
        Stay at a comfortable distance throughout. Your first photo is captured
        automatically. Follow the examples for the remaining views. Select Next
        after each accepted view. Allow up to 10 minutes.
      </p>
      <details>
        <summary>How the camera check works</summary>
        <p>
          We compare your live frames with your saved selfie. The final view
          checks eye alignment. The server retains the results and your
          reference selfie. Live frames are processed temporarily. Automated
          screening can make mistakes.
        </p>
      </details>
      <label>
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(e) => setConsent(e.target.checked)}
        />{" "}
        I consent to facial processing and saving my first accepted forward
        photo as my reference if I have no saved selfie.
      </label>
      {replace && !busy && (
        <div className="selfieFix">
          <strong>Retake your reference photo</strong>
          <p role="alert">{error}</p>
          <p>
            Your other documents will stay in place. A new photo replaces your
            saved selfie only after it passes the face check.
          </p>
          {consent ? (
            <UploadSlot
              kind="SELFIE"
              title="Face and eye capture"
              onSaved={() => {
                setReplace(false);
                setError("");
                setTechnical(false);
                setResult(null);
                setSavedNow(true);
                resetPhotos();
              }}
            />
          ) : (
            <p>Confirm camera consent above to capture a new photo.</p>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => {
              setReplace(false);
              setError("");
            }}
          >
            Cancel replacement
          </button>
        </div>
      )}
      {savedNow && (
        <p role="status">
          Selfie saved. Select Start camera to begin the four views.
        </p>
      )}
      {!busy && !replace && (
        <>
          <p role="status">{status}</p>
          {devices.length > 1 && (
            <label>
              Camera
              <select
                value={device}
                onChange={(e) => setDevice(e.target.value)}
              >
                <option value="">Default camera</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || "Camera " + (i + 1)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(deviceIssue ||
            status.includes("blocked") ||
            status.includes("unavailable") ||
            status.includes("no camera")) && (
            <div className="testNote">
              Windows Settings → Privacy &amp; security → Camera → allow desktop
              apps. If using the in-app browser, open{" "}
              <strong>the current application URL</strong> in Chrome or Edge and
              sign in with the same account. Your application progress is saved.
              <br />
              <button type="button" onClick={() => setRefresh((n) => n + 1)}>
                Recheck camera
              </button>
            </div>
          )}
        </>
      )}
      {!busy && !result && !replace && (
        <label>
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => setAuto(e.target.checked)}
          />{" "}
          Automatically capture the remaining poses after four seconds. You can
          retry before moving on.
        </label>
      )}
      {busy && plan.length > 0 && (
        <div className="poseTop">
          <small>
            Pose {index + 1} of {plan.length}
          </small>
          <h3>{title(pose, index)}</h3>
          {index < plan.length - 1 && !accepted && (
            <small>Next unlocks when this pose passes.</small>
          )}
          <p>
            {pose === "eyes"
              ? "Look straight ahead. Place each eye inside its outline, keep your whole face visible and press Capture eyes. Hold still for one second."
              : prompts[pose]}
          </p>
        </div>
      )}
      <div
        className={pose === "eyes" ? "poseLayout eyeStep" : "poseLayout"}
        hidden={!busy}
      >
        <div className="cameraWindow">
          <video ref={video} muted playsInline hidden={accepted} />
          {index === 0 && checking && !accepted && prompt && (
            <div className="gestureCue" role="status" key={prompt}>
              {prompt}
            </div>
          )}
          {accepted ? (
            <div
              className={pose === "eyes" ? "frozen eyeStill" : "frozen"}
              style={{ backgroundImage: "url(" + photos[index] + ")" }}
            />
          ) : (
            <CaptureGuide eyes={pose === "eyes"} />
          )}
        </div>
        {pose !== "eyes" && (
          <figure>
            <div
              className={"poseExample " + pose}
              role="img"
              aria-label={"Example for " + pose}
            />
            <figcaption>Example</figcaption>
          </figure>
        )}
      </div>
      {prompt && !(index === 0 && checking && !accepted && busy) && (
        <p className="capturePrompt" role="status">
          {prompt}
        </p>
      )}
      {busy ? (
        <div className="captureControls">
          {plan.length > 0 && (
            <>
              {!accepted && (
                <button
                  ref={autoTrigger}
                  type="button"
                  disabled={checking}
                  onClick={capture}
                >
                  {checking
                    ? "Checking…"
                    : error
                      ? "Retry pose"
                      : pose === "eyes"
                        ? "Capture eyes"
                        : "Capture"}
                </button>
              )}
              {index < plan.length - 1 && (
                <button
                  className="poseNext"
                  type="button"
                  disabled={checking || !accepted}
                  onClick={() => {
                    if (!accepted || checking) return;
                    setIndex(index + 1);
                    setPrompt("");
                    setError("");
                  }}
                >
                  Next →
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="danger"
            disabled={checking && accepted}
            onClick={() => {
              run.current++;
              stop();
              resetPhotos();
              setBusy(false);
              setPrompt("");
              setError("");
            }}
          >
            Cancel check
          </button>
        </div>
      ) : (
        !replace && (
          <button type="button" disabled={!consent || attached} onClick={start}>
            {review
              ? "Optional retest"
              : result || photos.length
                ? "Retake"
                : "Start camera"}
          </button>
        )
      )}
      {photos.length > 0 && (
        <div className="poseGallery">
          <strong>Your captures · {photos.length}/4</strong>
          <div>
            {photos.slice(0, 3).map((src, i) => (
              <figure key={i}>
                <div style={{ backgroundImage: "url(" + src + ")" }} />
                <figcaption>{title(plan[i], i)}</figcaption>
              </figure>
            ))}
          </div>
          {photos.length === 4 && (
            <figure>
              <div
                className="eyePhoto"
                style={{ backgroundImage: "url(" + photos[3] + ")" }}
              />
              <figcaption>Eye capture · Step 4</figcaption>
            </figure>
          )}
          {!busy && (
            <button type="button" className="danger" onClick={resetPhotos}>
              Remove previews
            </button>
          )}
        </div>
      )}
      {error && !replace && (
        <p className="warn" role="alert">
          {error}
          {!review && error.includes("saved selfie") && (
            <>
              <br />
              <a href="/account">Manage saved photo →</a>
            </>
          )}
        </p>
      )}
      {result && (
        <>
          {Object.values(result).every(Boolean) ? (
            <p role="status">
              {attached
                ? "Your case has been updated."
                : "Your registration and evidence are evaluated separately."}
            </p>
          ) : (
            <div role="alert" className="warn">
              <strong>
                {result.movement &&
                result.reference &&
                result.sameFace &&
                result.presentation &&
                !result.synthetic
                  ? "Face placement and selfie match passed."
                  : "Camera assessment unresolved."}
              </strong>
              {!result.movement && (
                <p>
                  {missing.length
                    ? "Movements missed: " +
                      missing
                        .map(
                          (p) =>
                            ({
                              centre: "face forward",
                              eyes: "align both eyes",
                              left: "turn left",
                              right: "turn right",
                            })[p],
                        )
                        .join(", ") +
                      "."
                    : "Movement sequence incomplete."}{" "}
                  If you retry, hold each pose until it is accepted.
                </p>
              )}
              {(Object.keys(labels) as (keyof Signals)[])
                .filter((k) => k !== "movement" && !result[k])
                .map((k) => (
                  <p key={k}>
                    {k === "synthetic"
                      ? review
                        ? "Your case is already in review."
                        : "Image authenticity needs review."
                      : labels[k] + " needs review."}
                  </p>
                ))}
            </div>
          )}
          <button
            type="button"
            disabled={busy || attached}
            className="danger"
            onClick={async () => {
              try {
                await post("clear");
                resetPhotos();
                setResult(null);
              } catch {
                setError("Unable to clear the result.");
              }
            }}
          >
            Clear local result
          </button>
        </>
      )}
      {!review &&
        !busy &&
        !replace &&
        (result || technical || attempts >= 2) && (
          <>
            <div className="consentPanel">
              <label>
                <input required type="checkbox" name="consent" /> I consent to
                MedVerify reading my documents and comparing my ID portrait with
                my selfie for identity and licence checks. I agree to
                publication of my name, portrait, registrations, qualifications
                and credential status if approved.
              </label>
              <details>
                <summary>How your evidence is used</summary>
                <p>
                  Staff can review saved uploads. MedVerify records screening
                  results and retains audit history. You can withdraw a pending
                  application in your workspace or request withdrawal through
                  the report form.
                </p>
              </details>
            </div>
            <p className="reviewTiming">
              Document screening can take up to two minutes after you submit.
              Keep this tab open.
            </p>
          </>
        )}
      {!review && !result && (busy || !(technical || attempts >= 2)) && (
        <p>Finish the four camera views to continue to submission.</p>
      )}
      {attached ? (
        <a className="btn" href="/account">
          View updated results →
        </a>
      ) : review ? (
        <>
          {result && Object.values(result).every(Boolean) && (
            <button
              type="button"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                try {
                  await post("attach");
                  router.push("/account");
                  router.refresh();
                } catch {
                  setError("Retest expired. Start a new check.");
                } finally {
                  setChecking(false);
                }
              }}
            >
              Save previous passing result
            </button>
          )}
          {!busy && (technical || attempts >= 2) && (
            <p>
              No further camera attempt is required for the existing review.
            </p>
          )}
        </>
      ) : !busy && result && Object.values(result).every(Boolean) ? (
        <>
          <p>
            Submit within 15 minutes to run the registration and evidence
            checks.
          </p>
          <button type="submit" name="op" value="submit">
            Next → Submit application
          </button>
        </>
      ) : !busy && !replace && needsReview ? (
        <>
          <p>
            Your camera check needs review. You can submit now without repeating
            the poses. Approval remains blocked until the outstanding checks are
            resolved.
          </p>
          <button name="op" type="submit" value="screenReview">
            Next → Submit application for review
          </button>
        </>
      ) : !busy && !replace && (technical || attempts >= 2) ? (
        <details>
          <summary>Still unable to complete the camera check?</summary>
          <p>
            Retry first. If the check remains unresolved, you can send the case
            to a reviewer. This does not grant approval.
          </p>
          <button
            name="op"
            value={technical ? "cameraUnavailable" : "fallback"}
            type="submit"
          >
            Request manual review
          </button>
        </details>
      ) : null}
    </section>
  );
}
