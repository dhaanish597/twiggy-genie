import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "../lib/api";
import type { SafeDish, FilterSummary, ProfileResponse } from "../lib/types";
import { RecommendationCard } from "./RecommendationCard";

interface Picks {
  top_dishes: SafeDish[];
  meal_context: {label: string};
  filter_summary: FilterSummary;
}

export function MealPicks({ profile, onAdd, adding, onDiscover }: {
  profile: ProfileResponse;
  onAdd: (dish: SafeDish) => void;
  adding: string | null;
  onDiscover: () => void;
}) {
  const budget = profile.profile.defaultBudgetInr;
  const params = new URLSearchParams({limit:"1"});
  if (budget) params.set("max_price",String(budget));
  const picks = useQuery({
    queryKey: ["restaurants", "picks", profile.profile.version, profile.learned_preferences.last_order_id],
    queryFn: ({signal}) => apiFetch<Picks>(`/api/restaurants?${params}`, {signal}),
  });
  if (picks.isPending) return <div role="status" aria-label="Loading suggestions" className="mt-10 h-56 animate-pulse rounded-2xl bg-cream"/>;
  if (picks.isError) return <button className="mt-8 text-sm text-brand-dark" onClick={() => picks.refetch()}>Couldn’t load suggestions. Try again</button>;
  const first = picks.data.top_dishes.filter(d => d.eligible && d.is_open);
  if (!first.length) return <p className="mt-8 text-sm text-stone-600">No matches for your current preferences. Try changing your budget.</p>;
  return (
    <section className="mt-9">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">{picks.data.meal_context.label} picks for you</h2>
        <button onClick={onDiscover} className="inline-flex min-h-10 shrink-0 items-center gap-1 text-xs font-bold text-brand-dark">
          Browse all <ArrowRight size={15}/>
        </button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,225px),1fr))] items-start gap-4">
        {first.slice(0,6).map(d => <RecommendationCard key={d.id} dish={d} filterSummary={picks.data.filter_summary} onAddToCart={onAdd} addingDishId={adding}/>)}
      </div>
      <p className="mt-4 text-xs text-stone-600">Food photos are illustrative. Ratings and allergen information come from the supplied menu.</p>
    </section>
  );
}
