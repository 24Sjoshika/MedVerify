"use client";
import { useRef, useState } from "react";
const registration = [
  ["council", "Medical council", "Issuing state medical council"],
  ["registrationNumber", "Registration number", "As printed on the certificate"],
  ["registrationYear", "Registration year", "2015"],
  ["qualification", "Qualification", "MBBS"],
];
const education = [
  ["degree", "Degree", "MBBS"],
  ["institution", "College or university", "Awarding university"],
  ["year", "Year awarded", "2014"],
];
export function ClaimFields({
  kind,
  initial,
}: {
  kind: "registration" | "qualification";
  initial: string[][];
}) {
  const fields = kind === "registration" ? registration : education;
  const [items, setItems] = useState(() =>
    (initial.length ? initial : [[]]).map((values, key) => ({ key, values })),
  );
  const next = useRef(items.length);
  return (
    <>
      <p>
        All fields are required. Enter one record per certificate.
      </p>
      {items.map(({ key, values }, i) => (
        <fieldset
          key={key}
          className="mb-5 rounded-xl border border-emerald-900/20 px-5 pb-3"
        >
          <legend className="px-2 font-semibold capitalize">
            {kind} {i + 1}
          </legend>
          {fields.map(([name, label, example], j) => {
            const year = name.toLowerCase().endsWith("year");
            return (
              <label key={name}>
                {label}
                <input
                  name={name}
                  required
                  type={year ? "number" : "text"}
                  min={year ? 1900 : undefined}
                  max={year ? new Date().getFullYear() : undefined}
                  maxLength={160}
                  placeholder={example}
                  defaultValue={values[j] ?? ""}
                />
              </label>
            );
          })}
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => setItems(items.filter((x) => x.key !== key))}
            >
              Remove {kind} {i + 1}
            </button>
          )}
        </fieldset>
      ))}
      {items.length < 10 && (
        <div className="mb-4">
          <button
            type="button"
            onClick={() =>
              setItems([...items, { key: next.current++, values: [] }])
            }
          >
            + Add another {kind}
          </button>
        </div>
      )}
    </>
  );
}
