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

export function mapAuthError(err: unknown): string {
  const message = errorMessageOf(err);
  const lower = message.toLowerCase();

  if (lower.includes("captcha")) {
    return "التحقق الأمني انتهى أو ما كملش، حاول تاني.";
  }
  if (message.includes("Invalid login credentials")) {
    return "الإيميل أو كلمة السر غلط.";
  }
  if (message.includes("Email not confirmed")) {
    return "لسه ما أكدتش إيميلك، افتح الرسالة اللي وصلتك واضغط رابط التأكيد.";
  }
  if (
    lower.includes("already registered") ||
    lower.includes("already exists")
  ) {
    return "الإيميل ده مسجل قبل كده، سجل دخول.";
  }
  if (message.includes("Password should be at least")) {
    return "كلمة السر لازم تكون 8 حروف على الأقل.";
  }
  if (
    lower.includes("rate limit") ||
    lower.includes("too many") ||
    lower.includes("you can only request")
  ) {
    return "حاولت كتير، استنى شوية وحاول تاني.";
  }
  if (
    lower.includes("unable to validate email") ||
    lower.includes("invalid email") ||
    lower.includes("email address")
  ) {
    return "اتأكد إن الإيميل مكتوب صح.";
  }
  return "حصلت مشكلة، حاول تاني.";
}
