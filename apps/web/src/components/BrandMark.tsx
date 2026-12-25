import { Flame, Leaf, ShieldCheck } from "lucide-react";

export function BrandMark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? 44 : size === "sm" ? 34 : 38;
  return (
    <div className="flex items-center gap-2 select-none">
      <img src="/mark.svg" alt="" width={dim} height={dim} />
      <span
        className={`font-display font-bold tracking-tight whitespace-nowrap ${size === "lg" ? "text-2xl" : "text-xl"}`}
      >
        Twiggy <span className="text-brand-dark">Genie</span>
      </span>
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
  const fill = vegType === "veg" ? "bg-emerald-600" : vegType === "egg" ? "bg-amber-600" : "bg-rose-600";

  return (
    <span
      className="inline-flex items-center gap-1"
      title={vegType === "veg" ? (jainFriendly ? "Jain-friendly Vegetarian" : "Vegetarian") : vegType}
    >
      <span className="sr-only">{vegType}</span>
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
    <span
      className="inline-flex items-center gap-0.5 text-xs text-stone-600"
      title={`Spice level ${level}/5`}
    >
      <Flame
        className={`h-3.5 w-3.5 ${level >= 4 ? "text-rose-600" : level >= 3 ? "text-orange-500" : "text-amber-500"}`}
      />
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
