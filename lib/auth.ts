import { translate, type Lang } from "@/lib/i18n";
import { getSupabaseClient } from "@/lib/supabase";

/**
 * عمليات الحساب الموحد لألعاب M1ckey (نفس مشروع Supabase لكل الألعاب).
 * الدوال ترمي Error برسالة الخادم الأصلية، والواجهة تترجمها عبر mapAuthError.
 */

export function safeNextPath(next: string | null | undefined): string {
  if (!next) return "/online";
  if (next.startsWith("/") && !next.startsWith("//")) return next;
  return "/online";
}

function authCallbackUrl(next: string): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/auth/callback?next=${encodeURIComponent(safeNextPath(next))}`;
}

function requireClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured");
  }
  return client;
}

export async function signInWithPassword(
  email: string,
  password: string,
  captchaToken: string
) {
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
    options: {
      captchaToken,
    },
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signUpWithPassword(
  email: string,
  password: string,
  next: string,
  captchaToken: string
) {
  const client = requireClient();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: authCallbackUrl(next),
      captchaToken,
    },
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signInWithGoogle(next: string) {
  const client = requireClient();
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: authCallbackUrl(next),
    },
  });
  if (error) throw new Error(error.message);
}

export async function resendConfirmation(
  email: string,
  next: string,
  captchaToken: string
) {
  const client = requireClient();
  const { error } = await client.auth.resend({
    type: "signup",
    email: email.trim(),
    options: {
      emailRedirectTo: authCallbackUrl(next),
      captchaToken,
    },
  });
  if (error) throw new Error(error.message);
}

function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string"
  ) {
    return (err as { message: string }).message;
  }
  return "";
}

export function mapAuthError(err: unknown, lang: Lang = "ar"): string {
  const message = errorMessageOf(err);
  const lower = message.toLowerCase();

  if (lower.includes("captcha")) {
    return translate(lang, "error.auth.captcha");
  }
  if (message.includes("Invalid login credentials")) {
    return translate(lang, "error.auth.invalidCredentials");
  }
  if (message.includes("Email not confirmed")) {
    return translate(lang, "error.auth.emailNotConfirmed");
  }
  if (
    lower.includes("already registered") ||
    lower.includes("already exists")
  ) {
    return translate(lang, "error.auth.alreadyRegistered");
  }
  if (message.includes("Password should be at least")) {
    return translate(lang, "error.auth.passwordShort");
  }
  if (
    lower.includes("rate limit") ||
    lower.includes("too many") ||
    lower.includes("you can only request")
  ) {
    return translate(lang, "error.auth.rateLimit");
  }
  if (
    lower.includes("unable to validate email") ||
    lower.includes("invalid email") ||
    lower.includes("email address")
  ) {
    return translate(lang, "error.auth.invalidEmail");
  }
  return translate(lang, "error.auth.generic");
}
