import { createHash } from "node:crypto";

/**
 * Short, non-reversible marker of a password hash. Stored in the JWT so a
 * password change invalidates sessions issued before it; the raw hash never
 * leaves the database.
 */
export function passwordFingerprint(hash: string): string {
  return createHash("sha256").update(hash).digest("hex").slice(0, 16);
}
