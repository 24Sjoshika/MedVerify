"use client";
import { useState } from "react";
export default function ReadDocument({ id }: { id: string }) {
  const [result, set] = useState("");
  async function check() {
    set("Reading…");
    try {
      set(
        (
          await (
            await fetch("/api/read-document?id=" + encodeURIComponent(id), {
              method: "POST",
            })
          ).json()
        ).message,
      );
    } catch {
      set("Check unavailable. Please retry.");
    }
  }
  return (
    <div>
      <button type="button" disabled={result === "Reading…"} onClick={check}>
        Compare document text
      </button>{" "}
      <span role="status">{result}</span>
    </div>
  );
}
