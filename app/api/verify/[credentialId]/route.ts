import { allow } from "../../../../lib/core";
import { lookup } from "../../../../lib/db";
import { z } from "zod";
export async function GET(
  req: Request,
  c: { params: Promise<{ credentialId: string }> },
) {
  if (!allow("verify" + (req.headers.get("x-real-ip") || "local"), 60))
    return new Response(null, { status: 429 });
  const id = z.uuid().safeParse((await c.params).credentialId);
  const result = id.success ? await lookup(id.data) : null;
  return Response.json(result ?? { status: "NOT_FOUND" }, {
    status: result ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}
