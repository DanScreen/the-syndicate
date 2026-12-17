import type { UserRole } from "@tiki-acca/shared";

/** Pure admin-access rules, kept apart from auth.ts so tests can import them. */

export function getAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS ?? "";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  return getAdminEmails().includes(email.trim().toLowerCase());
}
/**
 * Whether an account may open the admin pages. The admin API is behind
 * requireSession, which turns unverified accounts away, so the pages do too.
 */
export function canOpenAdminPages(role: UserRole, emailVerified: boolean): boolean {
  return role === "admin" && emailVerified;
}
