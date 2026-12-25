import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "../lib/api";
import type { SafeDish, FilterSummary, ProfileResponse } from "../lib/types";
import { RecommendationCard } from "./RecommendationCard";

interface Picks {
  top_dishes: SafeDish[];
  meal_context: { label: string };
  filter_summary: FilterSummary;
}

export function feedbackKey(userId: string) {
  return `twiggy-meal-feedback:${userId}`;
}

type Feedback = Record<string, "liked" | "hidden">;

export function MealPicks({
  profile,
  onAdd,
  adding,
  onDiscover,
}: {
  profile: ProfileResponse;
  onAdd: (dish: SafeDish) => void;
  adding: string | null;
  onDiscover: () => void;
}) {
  const key = feedbackKey(profile.user.id);
  const [feedback, setFeedback] = useState<Feedback>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  });
  const update = (next: Feedback) => {
    setFeedback(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Session storage can be unavailable in private browsing. */
    }
  };
  const budget = profile.profile.defaultBudgetInr;
  const params = new URLSearchParams({ limit: "1" });
  if (budget) params.set("max_price", String(budget));
  const picks = useQuery({
    queryKey: ["restaurants", "picks", profile.profile.version, profile.learned_preferences.last_order_id],
    queryFn: ({ signal }) => apiFetch<Picks>(`/api/restaurants?${params}`, { signal }),
  });
  if (picks.isPending)
    return (
      <div
        role="status"
        aria-label="Loading suggestions"
        className="mt-10 h-56 animate-pulse rounded-2xl bg-cream"
      />
    );
  if (picks.isError)
    return (
      <button className="mt-8 text-sm text-brand-dark" onClick={() => picks.refetch()}>
        Couldn’t load suggestions. Try again
      </button>
    );
  const eligible = picks.data.top_dishes.filter((d) => d.eligible && d.is_open);
  if (!eligible.length)
    return (
      <p className="mt-8 text-sm text-stone-600">
        No matches for your current preferences. Try changing your budget.
      </p>
    );
  const first = eligible
    .filter((d) => feedback[d.id] !== "hidden")
    .sort((a, b) => Number(feedback[b.id] === "liked") - Number(feedback[a.id] === "liked"));

  return (
    <section className="mt-9">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
          {picks.data.meal_context.label} picks for you
        </h2>
        <button
          onClick={onDiscover}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 text-xs font-bold text-brand-dark"
        >
          Browse all <ArrowRight size={15} />
        </button>
      </div>
      {Object.keys(feedback).length > 0 && (
        <p role="status" className="mb-3 text-xs text-stone-600">
          Picks adjusted for this tab.{" "}
          <button className="font-semibold text-brand-dark underline" onClick={() => update({})}>
            Reset feedback
          </button>
        </p>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,225px),1fr))] items-start gap-4">
        {first.slice(0, 6).map((d) => (
          <RecommendationCard
            key={d.id}
            dish={d}
            liked={feedback[d.id] === "liked"}
            onLike={() => {
              const next = { ...feedback };
              if (next[d.id] === "liked") delete next[d.id];
              else next[d.id] = "liked";
              update(next);
            }}
            onHide={() => update({ ...feedback, [d.id]: "hidden" })}
            filterSummary={picks.data.filter_summary}
            onAddToCart={onAdd}
            addingDishId={adding}
          />
        ))}
      </div>
      <p className="mt-4 text-xs text-stone-600">
        Food photos are illustrative. Ratings and allergen information come from the supplied menu.
      </p>
    </section>
  );
}
