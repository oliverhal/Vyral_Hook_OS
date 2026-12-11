// Ramp-up check for NEW creators: did they hit the ground running?
//
// The rule, in one line: within `days` of their first post, at least one video on ANY platform should have reached
// the `floorViews` (an acceptable start) — and `hitViews` marks a viral hit. Best-of, not average — one platform being weak must not count against a creator whose other platform
// is doing well (we want videos to go viral). Averages are only used for a softer "watch" flag, measured against the
// campaign's own median so the bar moves with how the campaign is performing.
//
// Nothing here removes anyone. It produces a status for a reviewer to act on.

const DAY = 24 * 3600 * 1000;

export interface RampSettings {
  days: number; // length of the window from their first post (default 21)
  hitViews: number; // one video this big on any platform = a viral 'hit' (default 10,000)
  floorViews: number; // best video under this when the window ends = review (default 3,000)
  minVideos: number; // mature videos needed before the "behind" comparison means anything (default 5)
}

export interface RampPost { platform: string; views: number; publishedAt: Date }

export type RampStatus = "hit" | "solid" | "building" | "behind" | "missed" | "no_posts" | "too_early";

export interface Benchmark { medianViews: number; meanViews: number; videos: number; creators: number }

/** The four plain outcomes a reviewer acts on. */
export type RampVerdict = "keep" | "wait" | "warn" | "let_go";

export interface RampResult {
  status: RampStatus;
  verdict: RampVerdict;
  /** One plain sentence saying what to do. */
  action: string;
  daysSinceJoin: number | null;
  /** Days since their first post (0 if they haven't posted). */
  day: number;
  daysLeft: number;
  videos: number; // videos in their window
  best: { views: number; platform: string } | null;
  perPlatformBest: Record<string, number>;
  medianViews: number | null; // of videos old enough to have settled
  vsCampaign: number | null; // their median ÷ campaign median
  note: string;
}

/** Videos younger than this are still gathering views, so they're left out of medians. */
export const MATURE_AFTER_DAYS = 3;

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The campaign's typical video: median and mean views of settled videos from the last 30 days, all creators. */
export function campaignBenchmark(posts: (RampPost & { creatorId: string })[], now: Date): Benchmark {
  const from = now.getTime() - 30 * DAY, settled = now.getTime() - MATURE_AFTER_DAYS * DAY;
  const used = posts.filter((p) => p.publishedAt.getTime() >= from && p.publishedAt.getTime() <= settled);
  const views = used.map((p) => p.views);
  return {
    medianViews: Math.round(median(views)),
    meanViews: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : 0,
    videos: views.length,
    creators: new Set(used.map((p) => p.creatorId)).size,
  };
}

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n));

function rampCore(o: {
  firstPostAt: Date | null; joinedAt: Date | null; posts: RampPost[]; now: Date; settings: RampSettings; benchmark: Benchmark;
}): Omit<RampResult, "verdict" | "action" | "daysSinceJoin"> {
  const { firstPostAt, joinedAt, now, settings: s, benchmark } = o;
  const empty = { videos: 0, best: null, perPlatformBest: {}, medianViews: null, vsCampaign: null };

  // Haven't posted at all: only a concern once they've been on the roster for a week.
  if (!firstPostAt) {
    const sinceJoin = joinedAt ? Math.floor((now.getTime() - joinedAt.getTime()) / DAY) : 0;
    return { status: sinceJoin >= 7 ? "no_posts" : "too_early", day: 0, daysLeft: s.days, ...empty,
      note: sinceJoin >= 7 ? `Joined ${sinceJoin} days ago and hasn't posted yet` : "Just joined — hasn't posted yet" };
  }

  const start = firstPostAt.getTime();
  const day = Math.max(0, Math.floor((now.getTime() - start) / DAY));
  const daysLeft = Math.max(0, s.days - day);
  const inWindow = o.posts.filter((p) => p.publishedAt.getTime() >= start && p.publishedAt.getTime() < start + s.days * DAY);

  let best: RampResult["best"] = null;
  const perPlatformBest: Record<string, number> = {};
  for (const p of inWindow) {
    if (!best || p.views > best.views) best = { views: p.views, platform: p.platform };
    perPlatformBest[p.platform] = Math.max(perPlatformBest[p.platform] ?? 0, p.views);
  }
  const settled = inWindow.filter((p) => now.getTime() - p.publishedAt.getTime() >= MATURE_AFTER_DAYS * DAY).map((p) => p.views);
  const med = settled.length ? Math.round(median(settled)) : null;
  const vs = med != null && benchmark.medianViews > 0 ? Math.round((med / benchmark.medianViews) * 100) / 100 : null;
  const base = { day, daysLeft, videos: inWindow.length, best, perPlatformBest, medianViews: med, vsCampaign: vs };

  if (best && best.views >= s.hitViews) {
    return { status: "hit", ...base, note: `Hit the target: ${fmt(best.views)} on ${best.platform}` };
  }
  // Above the floor: a decent start even though it isn't viral. Nobody here is a removal candidate.
  if (best && best.views >= s.floorViews) {
    return { status: "solid", ...base, note: `Best video ${fmt(best.views)} on ${best.platform} — above the ${fmt(s.floorViews)} floor${day < s.days ? `, ${daysLeft} days left to go viral` : ""}` };
  }
  if (day >= s.days) {
    return { status: "missed", ...base,
      note: `${s.days} days since first post and no video above ${fmt(s.floorViews)}${best ? ` (best ${fmt(best.views)} on ${best.platform})` : " — nothing posted in the window"}` };
  }
  // Still inside the window. "behind" is only a watch flag: past the halfway point, enough settled videos, and
  // typical views under half the campaign's — and no video above the floor yet.
  if (day >= s.days / 2 && settled.length >= s.minVideos && vs != null && vs < 0.5) {
    return { status: "behind", ...base, note: `Typical video is ${Math.round(vs * 100)}% of the campaign median and nothing above ${fmt(s.floorViews)} yet — ${daysLeft} days left` };
  }
  return { status: settled.length < 3 ? "too_early" : "building", ...base,
    note: `${daysLeft} days left to get a video above ${fmt(s.floorViews)}${best ? ` (best so far ${fmt(best.views)})` : ""}` };
}

/**
 * The detailed status plus a plain verdict:
 *   keep    – has a video above the floor on either platform (solid or viral)
 *   wait    – too early to judge, nothing to do yet
 *   warn    – past the halfway point with nothing above the floor yet (or hasn't started posting): send a warning
 *   let_go  – the window is over with nothing above the floor (or joined a full window ago and never posted)
 */
export function rampFor(o: Parameters<typeof rampCore>[0]): RampResult {
  const r = rampCore(o);
  const s = o.settings;
  const sinceJoin = o.joinedAt ? Math.floor((o.now.getTime() - o.joinedAt.getTime()) / DAY) : null;
  const best = r.best ? `${fmt(r.best.views)} on ${r.best.platform}` : "nothing posted";
  let verdict: RampVerdict, action: string;

  if (r.status === "hit") { verdict = "keep"; action = `Keep — viral hit (${best})`; }
  else if (r.status === "solid") { verdict = "keep"; action = `Keep — best video ${best}, above the ${fmt(s.floorViews)} floor`; }
  else if (r.status === "missed") { verdict = "let_go"; action = `Let go — ${s.days} days since their first post and best video is only ${best} (needs ${fmt(s.floorViews)})`; }
  else if (r.status === "no_posts") {
    if (sinceJoin != null && sinceJoin >= s.days) { verdict = "let_go"; action = `Let go — joined ${sinceJoin} days ago and has never posted`; }
    else { verdict = "warn"; action = `Warn — joined ${sinceJoin ?? "?"} days ago and hasn't posted yet`; }
  } else if (r.day >= Math.ceil(s.days / 2)) {
    verdict = "warn"; action = `Warn — day ${r.day} of ${s.days}, best video only ${best}. Needs a video above ${fmt(s.floorViews)} in ${r.daysLeft} days`;
  } else { verdict = "wait"; action = `Wait — day ${r.day} of ${s.days}, no action yet (needs a video above ${fmt(s.floorViews)} by day ${s.days})`; }
  return { ...r, verdict, action, daysSinceJoin: sinceJoin };
}

/** Most urgent first. */
export const VERDICT_ORDER: Record<RampVerdict, number> = { let_go: 0, warn: 1, wait: 2, keep: 3 };

/** Worst first, for a reviewer's attention. */
export const RAMP_ORDER: Record<RampStatus, number> = { missed: 0, no_posts: 1, behind: 2, building: 3, too_early: 4, solid: 5, hit: 6 };
