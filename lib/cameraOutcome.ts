import type { Signals } from "./face";

// Only a completed assessment can take this route. Approval still requires clearSignals.
export function needsImageReview(check?: Signals | null) {
  return !!check && Object.values(check).some((value) => value === false);
}
