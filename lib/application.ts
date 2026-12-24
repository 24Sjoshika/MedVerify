import { z } from "zod";
export function confirmed(draft: unknown, mode: string) {
  const r = z
    .object({
      contactMode: z.enum(["demo", "live"]),
      confirmedAt: z.iso.datetime(),
      phoneType: z.string().min(1),
    })
    .safeParse(draft);
  return r.success && r.data.contactMode === mode;
}
export function columns(form: FormData, names: string[]) {
  const cols = names.map((n) => form.getAll(n));
  const size = cols[0].length;
  if (!size || size > 10 || cols.some((c) => c.length !== size))
    throw Error("Incomplete form");
  return Array.from({ length: size }, (_, i) => cols.map((c) => c[i]));
}

export function practiceDraft(email: string, draft: unknown) {
  return (
    process.env.NODE_ENV === "development" &&
    email === "practice@example.com" &&
    z.object({ contactMode: z.literal("practice") }).safeParse(draft).success
  );
}
