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
  avgFloorViews?: number | null; // consistency: above the floor but averaging less than this per video = warn (not let go). null/undefined = off
  warnDays?: number; // established creators: warn after this long with nothing above the floor (default = days)
  letGoDays?: number; // …let go after this long (default = days + 14)
  minVideos: number; // mature videos needed before the "behind" comparison means anything (default 5)
}

export interface RampPost { platform: string; views: number; publishedAt: Date }

export type RampStatus = "hit" | "solid" | "building" | "behind" | "missed" | "no_posts" | "too_early";

export interface Benchmark { medianViews: number; meanViews: number; videos: number; creators: number }

/** The four plain outcomes a reviewer acts on. */
export type RampVerdict = "keep" | "wait" | "warn" | "let_go" | "check";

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
  settledVideos: number; // videos in the window old enough to have settled
  avgViews: number | null; // mean views per video over the same settled videos (what 'a typical post gets', virals included)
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
  const empty = { videos: 0, settledVideos: 0, best: null, perPlatformBest: {}, medianViews: null, avgViews: null, vsCampaign: null };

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
  const avg = settled.length ? Math.round(settled.reduce((a, b) => a + b, 0) / settled.length) : null;
  const base = { day, daysLeft, videos: inWindow.length, settledVideos: settled.length, best, perPlatformBest, medianViews: med, avgViews: avg, vsCampaign: vs };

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
/**
 * Consistency tier: one decent video isn't the same as consistently decent posts. A creator who is above the floor but
 * whose typical post is far below a "good" average gets a WARNING (never a let-go). Real viral hits are exempt.
 */
function consistency(r: RampResult, s: RampSettings): RampResult {
  if (!s.avgFloorViews || r.status !== "solid" || r.avgViews == null || r.settledVideos < s.minVideos || r.avgViews >= s.avgFloorViews) return r;
  return { ...r, verdict: "warn", action: `Warn — one decent video (${r.best ? `${fmt(r.best.views)} on ${r.best.platform}` : "—"}) but typical posts only average ${fmt(r.avgViews)}; aim for ${fmt(s.avgFloorViews)}+ per post` };
}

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
  return consistency({ ...r, verdict, action, daysSinceJoin: sinceJoin }, s);
}

/**
 * The ongoing check for everyone who is past their first weeks. Rolling, so an old viral video doesn't protect anyone:
 *   keep    – a video above the floor (any platform) in the last `days` days
 *   warn    – nothing above the floor for `days` days (the first alarm)
 *   let_go  – nothing above the floor for `days + 14` days (two more weeks after the alarm, and they have the history to judge)
 */
export function rollingFor(o: { firstPostAt: Date | null; joinedAt: Date | null; posts: RampPost[]; now: Date; settings: RampSettings; benchmark: Benchmark }): RampResult {
  const { now, settings: s } = o;
  const warnDays = s.warnDays ?? s.days;
  const letGoDays = Math.max(warnDays, s.letGoDays ?? s.days + 14);
  const within = (d: number) => o.posts.filter((p) => now.getTime() - p.publishedAt.getTime() <= d * DAY && p.publishedAt.getTime() <= now.getTime());
  const w21 = within(warnDays), w35 = within(letGoDays);
  const top = (xs: RampPost[]) => xs.reduce<RampResult["best"]>((b, p) => (!b || p.views > b.views ? { views: p.views, platform: p.platform } : b), null);
  const best21 = top(w21), best35 = top(w35);
  const perPlatformBest: Record<string, number> = {};
  for (const p of w21) perPlatformBest[p.platform] = Math.max(perPlatformBest[p.platform] ?? 0, p.views);
  const settled = w21.filter((p) => now.getTime() - p.publishedAt.getTime() >= MATURE_AFTER_DAYS * DAY).map((p) => p.views);
  const med = settled.length ? Math.round(median(settled)) : null;
  const vs = med != null && o.benchmark.medianViews > 0 ? Math.round((med / o.benchmark.medianViews) * 100) / 100 : null;
  const history = o.firstPostAt ? Math.floor((now.getTime() - o.firstPostAt.getTime()) / DAY) : 0;
  const sinceJoin = o.joinedAt ? Math.floor((now.getTime() - o.joinedAt.getTime()) / DAY) : null;
  const avg = settled.length ? Math.round(settled.reduce((a, b) => a + b, 0) / settled.length) : null;
  const base = { day: history, daysLeft: 0, videos: w21.length, settledVideos: settled.length, best: best21, perPlatformBest, medianViews: med, avgViews: avg, vsCampaign: vs, daysSinceJoin: sinceJoin };
  const where = (b: RampResult["best"]) => (b ? `${fmt(b.views)} on ${b.platform}` : "nothing posted");

  if (best21 && best21.views >= s.hitViews) return { status: "hit", verdict: "keep", action: `Keep — viral in the last ${warnDays} days (${where(best21)})`, ...base, note: "" };
  if (best21 && best21.views >= s.floorViews) return consistency({ status: "solid", verdict: "keep", action: `Keep — best video in the last ${warnDays} days is ${where(best21)} (above the ${fmt(s.floorViews)} floor)`, ...base, note: "" }, s);

  // Nothing above the floor in the last 3 weeks. Has it been long enough (and do we have the history) to let go?
  const longEnough = history >= letGoDays || (!o.firstPostAt && sinceJoin != null && sinceJoin >= letGoDays);
  const nothingToDate = !best35 || best35.views < s.floorViews;
  if (nothingToDate && longEnough) {
    return { status: "missed", verdict: "let_go", ...base, note: "",
      action: w35.length === 0
        ? `Let go — hasn't posted anything in ${letGoDays} days`
        : `Let go — no video above ${fmt(s.floorViews)} in ${letGoDays} days (best ${where(best35)})` };
  }
  return { status: "behind", verdict: "warn", ...base, note: "",
    action: w21.length === 0
      ? `Warn — no videos at all in the last ${warnDays} days`
      : `Warn — nothing above ${fmt(s.floorViews)} in the last ${warnDays} days (best ${where(best21)}). Needs one soon or they'll be let go at ${letGoDays} days` };
}

/**
 * Has a reviewer already dealt with this creator? 'let_go' stays handled until undone (the real removal happens on the
 * payroll sheet); 'keep' is a snooze — they come back if they're still flagged once it runs out.
 */
export function isHandled(r: { decision: string | null; snoozeUntil: Date | null } | null, now: Date): boolean {
  if (!r || !r.decision) return false;
  if (r.decision === "let_go") return true;
  return r.decision === "keep" && !!r.snoozeUntil && r.snoozeUntil.getTime() > now.getTime();
}

/**
 * "No posts" only means "hasn't posted" if we can actually SEE their accounts. If none of their accounts is tracked in
 * ViralDeck (or the sheet has no handles), we know nothing — so never recommend letting them go; ask for a tracking check.
 */
export function trackingOverride(r: RampResult, t: { trackedPlatforms: string | null; handles: string[] }): RampResult {
  if (r.videos > 0 || r.best) return r; // we can see posts, so we can see them
  const tracked = (t.trackedPlatforms ?? "").split(",").filter(Boolean);
  if (tracked.length > 0) return r; // at least one account is tracked and still nothing: a genuine non-poster
  const where = t.handles.length ? t.handles.join(" / ") : null;
  return { ...r, verdict: "check", action: where
    ? `Check tracking — we can't see any posts because their ${where} ${t.handles.length === 1 ? "isn't" : "aren't"} tracked in ViralDeck yet. Add ${t.handles.length === 1 ? "it" : "them"} before judging; if they genuinely haven't posted, let them go`
    : "Check tracking — there's no TikTok / Instagram / Facebook handle for them on the payroll sheet, so we can't see any posts" };
}

/** Most urgent first. */
export const VERDICT_ORDER: Record<RampVerdict, number> = { let_go: 0, check: 1, warn: 2, wait: 3, keep: 4 };

/** Worst first, for a reviewer's attention. */
export const RAMP_ORDER: Record<RampStatus, number> = { missed: 0, no_posts: 1, behind: 2, building: 3, too_early: 4, solid: 5, hit: 6 };
