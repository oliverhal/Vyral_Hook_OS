import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cycleFor, cycleByKey, shiftCycle, parseCuts, ARTIE_TZ, type Cycle } from "./cycle";
import { countVideos, type CountPost, type CountMode } from "./bonus";
import { paceFor, type PaceStatus } from "./pace";
import { rankTier, type RankTier, type RankInput } from "./rank";
import { creatorNudge, type CreatorNudge } from "./nudge";
import { PROGRAMMES, isProgramme, type Programme } from "./programme";
import { tierSettingsOf } from "./tierSync";
import { standingFor, tierMessage, fmtAdjust, type TierDef } from "./tiers";

// Minimal slice of the Prisma client these loaders use — lets tests inject an
// in-memory fake to prove one creator's token can never surface another's data.
export type Db = Pick<PrismaClient, "artieCreator" | "artiePost" | "artieBonusCandidate" | "artieSettings">;

const toCountPost = (p: { id: string; platform: string; views: number; igMatchId: string | null; countDecision: string | null }): CountPost => ({
  id: p.id, platform: p.platform, views: p.views, igMatchId: p.igMatchId, countDecision: p.countDecision,
});

export const parseJson = <T,>(s: string | null | undefined, fallback: T): T => {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
};

/** What one creator counts for in one cycle. Always filtered by creatorId. */
/** Earliest post we've ever seen per creator (any platform, any cycle) — when their posting clock starts. */
export async function firstPostDates(db: Db, creatorIds?: string[]): Promise<Map<string, Date>> {
  const rows = await db.artiePost.groupBy({ by: ["creatorId"], where: creatorIds ? { creatorId: { in: creatorIds } } : {}, _min: { publishedAt: true } });
  const m = new Map<string, Date>();
  for (const r of rows) if (r._min?.publishedAt) m.set(r.creatorId, r._min.publishedAt);
  return m;
}

export async function loadCreatorCycle(db: Db, creatorId: string, cycle: Cycle, mode: CountMode = "unique") {
  const posts = await db.artiePost.findMany({
    where: { creatorId, publishedAt: { gte: cycle.start, lt: cycle.end } },
    orderBy: { publishedAt: "desc" },
  });
  const candidates = await db.artieBonusCandidate.findMany({
    where: { creatorId, cycleKey: cycle.key },
    orderBy: { maxViews: "desc" },
  });
  return { posts, candidates, counts: countVideos(posts.map(toCountPost), mode) };
}

// ── Creator-facing ───────────────────────────────────────────────────────────

export interface ProgressBonusItem {
  url: string;
  platform: string;
  views: number;
  publishedAt: string;
  state: "under_review" | "approved" | "adjusted" | "not_approved";
  /** What counts toward the total right now (0 if not approved). */
  amount: number;
  /** What the creator saw before review changed it; only set when it differs. */
  previouslyShown: number | null;
}

export interface CreatorTier {
  views: number;
  current: { name: string; emoji: string; adjust: number; adjustLabel: string };
  next: { name: string; emoji: string; minViews: number; adjustLabel: string } | null;
  toNext: number;
  pct: number;
  daysLeft: number;
  headline: string;
  detail: string;
  ladder: { key: string; name: string; emoji: string; minViews: number; adjustLabel: string; state: "reached" | "current" | "ahead" }[];
}

export interface CreatorProgress {
  /** Which client this is for, and whether it pays bonuses at all. */
  programme: { id: Programme; label: string };
  bonusEnabled: boolean;
  name: string;
  avatarUrl: string | null;
  currency: string;
  cycle: { key: string; startLabel: string; endLabel: string };
  /** Viewing the previous cycle (read-only recap: no pace, nudge or rank). */
  isPast: boolean;
  /** Cycle links: older (not before FIRST_CREATOR_CYCLE) and newer (when viewing a past cycle). */
  prevKey: string | null;
  nextKey: string | null;
  backToCurrent: boolean;
  /** Instagram vs TikTok video counts, so a creator can see videos that weren't cross-posted. */
  crossPost: { instagram: number; tiktok: number; missingOn: "instagram" | "tiktok" | null; gap: number };
  countedVideos: number;
  bonusThreshold: number;
  bonusCount: number; // excludes ones rejected on review
  indicativeBonus: number;
  /** videos × their per-video rate + indicative bonuses; null if there's no rate on the payroll sheet. */
  potential: { videos: number; rate: number; base: number; bonus: number; tier: number; total: number } | null;
  /** Monthly view tier (only for creators the team put on the ladder, from the ladder's first cycle). */
  tier: CreatorTier | null;
  /** Where they are against the daily posting target (counted from their own start date). */
  pace: { expected: number; actual: number; delta: number; status: PaceStatus; perDay: number; startedThisCycle: boolean; startLabel: string | null;
    fullTarget: number; remaining: number; daysLeft: number; neededPerDay: number } | null;
  /** Top-10/25/50% tier among active creators this cycle (views per day), or null. Never includes anyone else's data. */
  rank: { tier: RankTier } | null;
  /** When behind: what they're missing (videos + money) and what to do about it. */
  nudge: CreatorNudge | null;
  bonusItems: ProgressBonusItem[];
}

function bonusState(status: string): ProgressBonusItem["state"] {
  return status === "approved" ? "approved" : status === "corrected" ? "adjusted" : status === "rejected" ? "not_approved" : "under_review";
}

/**
 * Resolve a creator by their private token and build their page data.
 * The token is the ONLY input; every query after the lookup is keyed by the
 * resolved creator id. Internal fields (flags, other platforms' counts,
 * discrepancy, rate, review reasons) are deliberately not included.
 */
/** Aggregate (id, views, days) for every active creator → this creator's tier. Only the tier leaves this function. */
async function tierFor(db: Db, programme: Programme, creatorId: string, cycle: Cycle, now: Date): Promise<RankTier | null> {
  const [creators, sums, firsts] = await Promise.all([
    db.artieCreator.findMany({ where: { programme, active: true }, select: { id: true } }),
    db.artiePost.groupBy({ by: ["creatorId"], where: { publishedAt: { gte: cycle.start, lt: cycle.end } }, _sum: { views: true } }),
    firstPostDates(db),
  ]);
  const views = new Map(sums.map((r) => [r.creatorId, r._sum.views ?? 0]));
  const DAY = 24 * 3600 * 1000;
  const end = Math.min(now.getTime(), cycle.end.getTime());
  const inputs: RankInput[] = creators.map((c) => {
    const first = firsts.get(c.id);
    const start = first ? Math.max(cycle.start.getTime(), first.getTime()) : end; // never posted → 0 active days
    return { id: c.id, totalViews: views.get(c.id) ?? 0, activeDays: Math.max(0, (end - start) / DAY) };
  });
  return rankTier(inputs, creatorId);
}

/** Creators can look back through any cycle from this one on; earlier ones weren't checked. */
/** The payroll sheet puts a flag (and sometimes a letter) before the name: "🇨🇦 Kate …", "A 🇩🇪 Ariane …". Creators should see just the name. */
const NAME_PREFIX = new RegExp("^\\s*(?:[A-Za-z]\\s+(?=[\\u{1F1E6}-\\u{1F1FF}]))?[\\u{1F1E6}-\\u{1F1FF}\\p{Extended_Pictographic}\\uFE0F\\u200D\\s]+", "u");
export function cleanCreatorName(raw: string): string {
  const n = raw.replace(NAME_PREFIX, "").trim();
  return n || raw.trim();
}

export const FIRST_CREATOR_CYCLE = "2026-12";

export async function getCreatorProgress(token: string, db: Db = prisma, now = new Date(), cycleKey?: string | null): Promise<CreatorProgress | null> {
  if (!token || token.length < 20) return null;
  const creator = await db.artieCreator.findUnique({ where: { accessToken: token } });
  if (!creator || !creator.active) return null;
  // A creator of a programme that no longer exists (e.g. Ecosia, ended): their private link stops working.
  if (!isProgramme(creator.programme)) return null;
  const programme: Programme = creator.programme;
  const settings = await db.artieSettings.findUnique({ where: { id: PROGRAMMES[programme].settingsId } });
  const bonusEnabled = settings?.bonusEnabled !== false;
  const threshold = settings?.bonusThreshold ?? 100000;
  const mode: CountMode = settings?.countMode === "instagram" ? "instagram" : "unique";

  const cuts = parseCuts(settings?.cycleCutoffs);
  const live = cycleFor(now, ARTIE_TZ, cuts);
  // Any earlier cycle can be viewed, back to FIRST_CREATOR_CYCLE (older ones haven't been checked).
  const asked = cycleKey && cycleKey >= FIRST_CREATOR_CYCLE && cycleKey < live.key ? cycleByKey(cycleKey, ARTIE_TZ, cuts) : null;
  const isPast = !!asked;
  const current = asked ?? live;
  const olderKey = shiftCycle(current, -1, ARTIE_TZ, cuts).key;
  const newerKey = shiftCycle(current, 1, ARTIE_TZ, cuts).key;
  const firstPostAt = (await firstPostDates(db, [creator.id])).get(creator.id) ?? null;
  const { posts, candidates, counts } = await loadCreatorCycle(db, creator.id, current, mode);
  const postById = new Map(posts.map((p) => [p.id, p]));

  const bonusItems: ProgressBonusItem[] = [];
  for (const c of candidates) {
    const p = postById.get(c.primaryPostId);
    if (!p) continue;
    const state = bonusState(c.status);
    const amount = state === "under_review" ? c.initialAmount : state === "not_approved" ? 0 : c.approvedAmount ?? c.initialAmount;
    bonusItems.push({
      url: p.url, platform: p.platform, views: c.maxViews, publishedAt: p.publishedAt.toISOString(),
      state, amount, previouslyShown: amount !== c.initialAmount ? c.initialAmount : null,
    });
  }
  if (!bonusEnabled) bonusItems.length = 0; // no bonuses for this programme — never surface any
  const liveItems = bonusItems.filter((b) => b.state !== "not_approved");

  const indicativeBonus = liveItems.reduce((s, b) => s + b.amount, 0);
  const ts = tierSettingsOf(settings);
  let tier: CreatorTier | null = null;
  if (!isPast && ts.enabled && creator.tierEnabled && current.key >= ts.startKey) {
    const agg = await db.artiePost.aggregate({ where: { creatorId: creator.id, publishedAt: { gte: current.start, lt: current.end } }, _sum: { views: true } });
    const st = standingFor(ts.tiers, agg._sum.views ?? 0);
    const daysLeft = Math.max(0, Math.ceil((current.end.getTime() - now.getTime()) / (24 * 3600 * 1000)));
    const msg = tierMessage(st, daysLeft);
    const asc = [...ts.tiers].sort((a, b) => a.minViews - b.minViews);
    const pack = (t: TierDef) => ({ name: t.name, emoji: t.emoji, adjust: t.adjust, adjustLabel: fmtAdjust(t.adjust) });
    tier = {
      views: st.views, current: pack(st.tier), next: st.next ? { name: st.next.name, emoji: st.next.emoji, minViews: st.next.minViews, adjustLabel: fmtAdjust(st.next.adjust) } : null,
      toNext: st.toNext, pct: st.pct, daysLeft, headline: msg.headline, detail: msg.detail,
      ladder: asc.map((t) => ({ key: t.key, name: t.name, emoji: t.emoji, minViews: t.minViews, adjustLabel: fmtAdjust(t.adjust),
        state: t.key === st.tier.key ? "current" as const : t.minViews < st.tier.minViews ? "reached" as const : "ahead" as const })),
    };
  }
  const tierPay = tier?.current.adjust ?? 0;
  const potential = creator.ratePerVideo != null
    ? (() => { const base = Math.round(counts.counted * creator.ratePerVideo! * 100) / 100; return { videos: counts.counted, rate: creator.ratePerVideo!, base, bonus: indicativeBonus, tier: tierPay, total: base + indicativeBonus + tierPay }; })()
    : null;

  return {
    programme: { id: programme, label: PROGRAMMES[programme].label }, bonusEnabled,
    name: cleanCreatorName(creator.name), avatarUrl: creator.avatarUrl ?? null, currency: settings?.currency ?? "USD",
    cycle: { key: current.key, startLabel: current.startLabel, endLabel: current.endLabel },
    isPast, prevKey: olderKey >= FIRST_CREATOR_CYCLE ? olderKey : null, nextKey: isPast ? (newerKey >= live.key ? null : newerKey) : null, backToCurrent: isPast,
    crossPost: (() => {
      const ig = counts.perPlatform.instagram ?? 0, tt = counts.perPlatform.tiktok ?? 0;
      return { instagram: ig, tiktok: tt, missingOn: ig === tt ? null : ig > tt ? "tiktok" as const : "instagram" as const, gap: Math.abs(ig - tt) };
    })(),
    countedVideos: counts.counted, bonusThreshold: threshold,
    bonusCount: liveItems.length, indicativeBonus,
    pace: (isPast || settings?.showPaceToCreators === false) ? null : (() => {
      const perDay = settings?.videosPerDay ?? 2;
      const p = paceFor({ counted: counts.counted, cycle: current, firstPostAt, now, perDay });
      return { expected: p.expected, actual: p.actual, delta: p.delta, status: p.status, perDay, startedThisCycle: p.startedThisCycle,
        fullTarget: p.fullTarget, remaining: p.remaining, daysLeft: p.daysLeft, neededPerDay: p.neededPerDay,
        startLabel: p.startedThisCycle && firstPostAt ? firstPostAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" }) : null };
    })(),
    rank: (isPast || settings?.showRankToCreators === false) ? null : await tierFor(db, programme, creator.id, current, now).then((tier) => (tier ? { tier } : null)),
    nudge: (isPast || settings?.showPaceToCreators === false) ? null : (() => {
      const perDay = settings?.videosPerDay ?? 2;
      const pc = paceFor({ counted: counts.counted, cycle: current, firstPostAt, now, perDay });
      const top = posts.reduce<typeof posts[number] | null>((m, x) => (!m || x.views > m.views ? x : m), null);
      return creatorNudge({ pace: pc, rate: creator.ratePerVideo ?? null, currency: settings?.currency ?? "USD", bonusAmount: settings?.bonusAmount ?? 50, threshold, bonusEnabled,
        cycleEndLabel: current.endLabel, best: top && top.views >= 1000 ? { views: top.views, platform: top.platform, url: top.url } : null });
    })(),
    tier, potential, bonusItems,
  };
}
