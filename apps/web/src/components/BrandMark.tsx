import { Flame, Leaf, ShieldCheck } from "lucide-react";

export function BrandMark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "h-11 w-11 rounded-2xl" : size === "sm" ? "h-7 w-7 rounded-lg" : "h-9 w-9 rounded-xl";
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg";

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`${dim} bg-gradient-to-br from-[#EA580C] to-[#C2410C] flex items-center justify-center shadow-sm shadow-orange-900/20`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M4 13a8 8 0 0 1 16 0" strokeLinecap="round" />
          <path d="M2 13h20" strokeLinecap="round" />
          <path d="M12 5V3" strokeLinecap="round" />
          <path d="M7 17h10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2Z" />
        </svg>
      </div>
      <div className="leading-none">
        <span className={`font-display font-semibold tracking-tight text-[#1C1917] ${text}`}>
          Twiggy <span className="text-[#EA580C]">Genie</span>
        </span>
      </div>
    </div>
  );
}

export function DietDot({ vegType, jainFriendly }: { vegType: string; jainFriendly?: boolean }) {
  const color =
    vegType === "veg"
      ? "border-emerald-600 text-emerald-600"
      : vegType === "egg"
        ? "border-amber-600 text-amber-600"
        : "border-rose-600 text-rose-600";
  const fill =
    vegType === "veg" ? "bg-emerald-600" : vegType === "egg" ? "bg-amber-600" : "bg-rose-600";

  return (
    <span className="inline-flex items-center gap-1" title={vegType === "veg" ? (jainFriendly ? "Jain-friendly Vegetarian" : "Vegetarian") : vegType}>
      <span className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border ${color}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${fill}`} />
      </span>
      {jainFriendly && (
        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 border border-emerald-200">
          <Leaf className="h-2.5 w-2.5" /> Jain
        </span>
      )}
    </span>
  );
}

export function SpicePips({ level }: { level: number }) {
  if (level <= 0) {
    return <span className="text-[11px] text-stone-500">No spice</span>;
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-stone-600" title={`Spice level ${level}/5`}>
      <Flame className={`h-3.5 w-3.5 ${level >= 4 ? "text-rose-600" : level >= 3 ? "text-orange-500" : "text-amber-500"}`} />
      <span className="font-medium tabular-nums">{level}/5</span>
    </span>
  );
}

export function SafetyBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
      <ShieldCheck className="h-3 w-3 text-emerald-600" />
      {label}
    </span>
  );
}
