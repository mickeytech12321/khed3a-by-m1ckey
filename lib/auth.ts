import { safeReturnPath } from "@/lib/central-auth";

/**
 * Khed3a has no in-game login form: sign-in lives on the central accounts
 * page (see lib/central-auth.ts). What remains here is the legacy email
 * callback's safe `next` handling for old confirmation links.
 */
export function safeNextPath(next: string | null | undefined): string {
  return safeReturnPath(next);
}
