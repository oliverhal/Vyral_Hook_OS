// Monthly view tiers for the creators the team puts on the ladder (Pazi). Total views across Instagram, TikTok and
// Facebook for videos published in the pay cycle — every platform's views count, so posting everywhere pays off.
// The pay adjustment is a flat monthly amount relative to the creator's base rate (e.g. base + $1,000, base − $200).

export interface TierDef { key: string; name: string; emoji: string; minViews: number; adjust: number }

// Highest first. The last tier must start at 0 so everyone always lands somewhere.
export const DEFAULT_TIERS: TierDef[] = [
  { key: "legend", name: "Legend", emoji: "🚀", minViews: 5_000_000, adjust: 1000 },
  { key: "diamond", name: "Diamond", emoji: "💎", minViews: 2_000_000, adjust: 500 },
  { key: "gold", name: "Gold", emoji: "🥇", minViews: 1_000_000, adjust: 100 },
  { key: "silver", name: "Silver", emoji: "🥈", minViews: 100_000, adjust: 0 },
  { key: "bronze", name: "Bronze", emoji: "🥉", minViews: 30_000, adjust: -100 },
  { key: "starter", name: "Starter", emoji: "🌱", minViews: 0, adjust: -200 },
];

/** First cycle the ladder applies to (the one starting 28 Dec 2026 is keyed by the month it ends: 2027-01). */
export const DEFAULT_TIER_START_KEY = "2027-01";

export function parseTiers(json: string | null | undefined): TierDef[] {
  if (!json) return DEFAULT_TIERS;
  try {
    const v = JSON.parse(json);
    const clean = validateTiers(v);
    return clean.ok ? clean.tiers : DEFAULT_TIERS;
  } catch { return DEFAULT_TIERS; }
}

export function validateTiers(input: unknown): { ok: true; tiers: TierDef[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || input.length < 2 || input.length > 10) return { ok: false, error: "Need between 2 and 10 tiers" };
  const tiers: TierDef[] = [];
  for (const t of input as Record<string, unknown>[]) {
    const name = typeof t?.name === "string" ? t.name.trim() : "";
    const minViews = Math.round(Number(t?.minViews));
    const adjust = Math.round(Number(t?.adjust));
    if (!name || name.length > 24) return { ok: false, error: "Every tier needs a name (24 characters max)" };
    if (!Number.isFinite(minViews) || minViews < 0 || minViews > 1_000_000_000) return { ok: false, error: `${name}: views must be a number of 0 or more` };
    if (!Number.isFinite(adjust) || Math.abs(adjust) > 100_000) return { ok: false, error: `${name}: the pay change must be a sensible dollar amount` };
    const key = (typeof t?.key === "string" && /^[a-z0-9_-]{1,24}$/.test(t.key) ? t.key : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)) || "tier";
    tiers.push({ key, name, emoji: typeof t?.emoji === "string" && t.emoji.length <= 8 ? t.emoji : "⭐", minViews, adjust });
  }
  tiers.sort((a, b) => b.minViews - a.minViews);
  if (tiers[tiers.length - 1].minViews !== 0) return { ok: false, error: "The lowest tier has to start at 0 views so everyone is in a tier" };
  if (new Set(tiers.map((t) => t.minViews)).size !== tiers.length) return { ok: false, error: "Two tiers can't start at the same number of views" };
  if (new Set(tiers.map((t) => t.key)).size !== tiers.length) return { ok: false, error: "Tier names must be different" };
  return { ok: true, tiers };
}

export interface TierStanding {
  tier: TierDef;
  /** 0 = lowest tier. Higher is better. */
  level: number;
  views: number;
  next: TierDef | null;
  /** Views still needed for the next tier (0 when already at the top). */
  toNext: number;
  /** 0–100: how far through the climb from this tier's start to the next tier's start. */
  pct: number;
  /** The tier you'd drop to is not shown; this is the lowest tier at which pay is not reduced. */
  safe: TierDef | null;
  /** Views still needed to reach the lowest tier with no pay reduction (0 when already there). */
  toSafe: number;
}

export function standingFor(tiers: TierDef[], views: number): TierStanding {
  const sorted = [...tiers].sort((a, b) => b.minViews - a.minViews);
  const v = Math.max(0, Math.round(views));
  const tier = sorted.find((t) => v >= t.minViews) ?? sorted[sorted.length - 1];
  const idx = sorted.indexOf(tier);
  const next = idx > 0 ? sorted[idx - 1] : null;
  const span = next ? next.minViews - tier.minViews : 0;
  const pct = next ? Math.max(0, Math.min(100, Math.round(((v - tier.minViews) / Math.max(1, span)) * 100))) : 100;
  const safe = [...sorted].reverse().find((t) => t.adjust >= 0) ?? null;
  return { tier, level: sorted.length - 1 - idx, views: v, next, toNext: next ? Math.max(0, next.minViews - v) : 0, pct, safe, toSafe: safe ? Math.max(0, safe.minViews - v) : 0 };
}

export const fmtViews = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n);

export const fmtAdjust = (n: number) => (n === 0 ? "base rate" : n > 0 ? `base rate + $${n.toLocaleString("en-US")}` : `base rate − $${Math.abs(n).toLocaleString("en-US")}`);

/** Encouraging, specific, never scolding. `daysLeft` lets us say what the climb looks like per day. */
export function tierMessage(s: TierStanding, daysLeft: number): { headline: string; detail: string } {
  const per = (n: number) => (daysLeft > 0 ? Math.ceil(n / daysLeft) : n);
  if (!s.next) return { headline: `${s.tier.emoji} You’re at the very top — ${s.tier.name}!`, detail: "Incredible work. Keep posting everywhere to hold your spot this cycle." };
  const climb = `${fmtViews(s.toNext)} more views gets you to ${s.next.emoji} ${s.next.name}`;
  const gain = s.next.adjust - s.tier.adjust;
  const pay = gain > 0 ? ` — worth $${gain.toLocaleString("en-US")} more on your base rate` : "";
  if (s.views === 0) return { headline: "Fresh start — let’s go! 🌱", detail: `Every view from every platform counts. First stop: ${fmtViews(s.next.minViews)} views for ${s.next.emoji} ${s.next.name}.` };
  const daily = daysLeft > 0 ? ` That’s about ${fmtViews(per(s.toNext))} a day over the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.` : "";
  if (s.toNext <= s.next.minViews * 0.1 || s.pct >= 80) return { headline: `So close! ${climb}${pay}.`, detail: `You’re ${s.pct}% of the way there.${daily}` };
  return { headline: `You’re ${s.tier.emoji} ${s.tier.name} — ${climb}${pay}.`, detail: `You’re ${s.pct}% of the way there.${daily} Posting on Instagram, TikTok and Facebook all add to the same total.` };
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Match pasted names ("Mia", "Laura Floerchinger") to roster creators. Never guesses between two people. */
export function matchNames(inputs: string[], roster: { id: string; name: string }[]) {
  const matched: { input: string; id: string; name: string }[] = [];
  const ambiguous: { input: string; options: { id: string; name: string }[] }[] = [];
  const missing: string[] = [];
  for (const raw of inputs) {
    const q = norm(raw);
    if (!q) continue;
    const exact = roster.filter((r) => norm(r.name) === q);
    const first = roster.filter((r) => norm(r.name).split(" ")[0] === q.split(" ")[0] && (q.split(" ").length === 1 || norm(r.name).startsWith(q)));
    const loose = roster.filter((r) => norm(r.name).includes(q));
    const hits = exact.length ? exact : first.length ? first : q.includes(" ") ? loose : [];
    if (hits.length === 1) matched.push({ input: raw, id: hits[0].id, name: hits[0].name });
    else if (hits.length > 1) ambiguous.push({ input: raw, options: hits.map((h) => ({ id: h.id, name: h.name })) });
    else missing.push(raw);
  }
  return { matched, ambiguous, missing };
}

