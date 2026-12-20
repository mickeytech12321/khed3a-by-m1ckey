import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

interface ToastProps {
  message: string;
  variant?: "error" | "success" | "info";
}

export function Toast({ message, variant = "info" }: ToastProps) {
  const styles =
    variant === "error"
      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
      : variant === "success"
        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
        : "border-violet-500/30 bg-violet-500/10 text-violet-200";

  const Icon =
    variant === "error"
      ? AlertTriangle
      : variant === "success"
        ? CheckCircle2
        : Info;

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`animate-fade-up flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed ${styles}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
