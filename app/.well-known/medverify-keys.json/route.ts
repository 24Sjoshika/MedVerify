import { pub } from "../../../lib/core";
export function GET() {
  return Response.json({
    keys: [{ ...pub().export({ format: "jwk" }), alg: "EdDSA", use: "sig" }],
  });
}
