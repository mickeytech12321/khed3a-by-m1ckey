import { Sparkles } from "lucide-react";

interface LogoProps {
  size?: "sm" | "lg";
  subtitle?: boolean;
}

export function Logo({ size = "lg", subtitle = false }: LogoProps) {
  const isLarge = size === "lg";

  return (
    <div className="flex flex-col items-center gap-2 text-center select-none">
      <div className="inline-flex items-center gap-3">
        <span
          className={`flex items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-amber-400 shadow-lg shadow-violet-500/25 ring-1 ring-white/20 ${
            isLarge ? "h-12 w-12 sm:h-14 sm:w-14" : "h-9 w-9 rounded-xl"
          }`}
          aria-hidden="true"
        >
          <Sparkles
            className={`text-white ${isLarge ? "h-6 w-6 sm:h-7 sm:w-7" : "h-5 w-5"}`}
            strokeWidth={2.4}
          />
        </span>

        <div className="flex flex-col items-start leading-none">
          <span
            className={`font-black tracking-tight bg-gradient-to-l from-white via-violet-100 to-fuchsia-200 bg-clip-text text-transparent ${
              isLarge ? "text-4xl sm:text-5xl" : "text-2xl"
            }`}
          >
            خدعة
          </span>
          <span
            className={`font-bold tracking-[0.22em] text-violet-300/80 uppercase ${
              isLarge ? "mt-1 text-xs" : "text-[10px]"
            }`}
            dir="ltr"
          >
            Khed3a
          </span>
        </div>
      </div>

      {subtitle && (
        <p className="mt-1 max-w-sm text-sm text-slate-400 sm:text-base">
          ألغاز سريعة، خدع ذكية، ومنافسة مباشرة مع أصحابك!
        </p>
      )}
    </div>
  );
}
