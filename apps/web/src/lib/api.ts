const TOKEN_STORAGE_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && typeof init.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let code = "ERROR";
    let message = `Request failed (${res.status})`;
    try {
      const json = (await res.json()) as { error?: { code?: string; message?: string }; message?: string };
      code = json.error?.code ?? code;
      message = json.error?.message ?? json.message ?? message;
    } catch {
      // ignore parse failure
    }
    throw new ApiError(code, message, res.status);
  }

  return (await res.json()) as T;
}

export function getCuisineGradient(cuisine: string): string {
  const map: Record<string, string> = {
    "South Indian": "from-amber-100 via-orange-50 to-emerald-50",
    "North Indian": "from-orange-100 via-amber-50 to-rose-50",
    Biryani: "from-amber-200/80 via-orange-100 to-yellow-50",
    Chinese: "from-rose-100 via-orange-50 to-amber-50",
    "Street Food": "from-yellow-100 via-amber-100 to-orange-50",
    Healthy: "from-emerald-100 via-teal-50 to-lime-50",
    Desserts: "from-pink-100 via-amber-50 to-orange-50",
    Seafood: "from-sky-100 via-cyan-50 to-emerald-50",
  };
  return map[cuisine] ?? "from-orange-100 via-amber-50 to-stone-50";
}

export function formatAllergen(raw: string): string {
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDiet(diet: string): string {
  const map: Record<string, string> = {
    veg: "Vegetarian",
    jain: "Jain",
    eggetarian: "Eggetarian",
    nonveg: "Non-veg",
  };
  return map[diet] ?? diet;
}
