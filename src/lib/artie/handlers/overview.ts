import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireArtieReviewer } from "@/lib/artieServer";
import { cycleByKey, cycleFor, shiftCycle, removalGraceEnd, parseCuts, ARTIE_TZ, daysInMonth } from "@/lib/artie/cycle";
import { countVideos, needsLinkCheck } from "@/lib/artie/bonus";
import { paceFor } from "@/lib/artie/pace";
import { getSettings } from "@/lib/artie/sync";
import { parseJson, firstPostDates } from "@/lib/artie/views";
import { PROGRAMMES, type Programme } from "@/lib/artie/programme";
import { rampFor, rollingFor, trackingOverride, isHandled, campaignBenchmark, VERDICT_ORDER, type RampPost } from "@/lib/artie/ramp";


/** Everything the dashboard shows for one programme + cycle, as a plain object (Dates not yet serialised). */
export async function computeOverview(programme: Programme, cycleKey: string, now = new Date()) {
  const settings = await getSettings(programme);
  const cuts = parseCuts(settings.cycleCutoffs);
  const cycle = cycleByKey(cycleKey, ARTIE_TZ, cuts) ?? cycleFor(now, ARTIE_TZ, cuts);

  const creators = await prisma.artieCreator.findMany({ where: { programme, active: true }, orderBy: { name: "asc" } });
  const ids = creators.map((c) => c.id);
  const [posts, candidates, everByPlatform, firsts] = await Promise.all([
    prisma.artiePost.findMany({ where: { creatorId: { in: ids }, publishedAt: { gte: cycle.start, lt: cycle.end } } }),
    settings.bonusEnabled ? prisma.artieBonusCandidate.findMany({ where: { programme, cycleKey: cycle.key } }) : Promise.resolve([]),
    prisma.artiePost.groupBy({ by: ["creatorId", "platform"], where: { creatorId: { in: ids } }, _count: { _all: true } }),
    firstPostDates(prisma, ids),
  ]);

  const ever = new Set(everByPlatform.map((r) => `${r.creatorId}:${r.platform}`));

  const rows = creators.map((c) => {
    const mine = posts.filter((p) => p.creatorId === c.id);
    const counts = countVideos(mine.map((p) => ({ id: p.id, platform: p.platform, views: p.views, igMatchId: p.igMatchId, countDecision: p.countDecision })), settings.countMode === "instagram" ? "instagram" : "unique");
    const cs = candidates.filter((x) => x.creatorId === c.id);
    const live = cs.filter((x) => x.status !== "rejected");
    const indicative = live.reduce((s, x) => s + (x.status === "pending" ? x.initialAmount : x.approvedAmount ?? x.initialAmount), 0);
    // Potential earnings = unique videos × their per-video rate (from the payroll sheet) + bonuses.
    // No rate on the sheet → we don't guess a figure.
    const estBase = c.ratePerVideo != null ? Math.round(counts.counted * c.ratePerVideo * 100) / 100 : null;
    return {
      id: c.id, name: c.name, avatarUrl: c.avatarUrl, ratePerVideo: c.ratePerVideo, rateSource: c.rateSource,
      estBase, estTotal: estBase != null ? estBase + indicative : indicative > 0 ? indicative : null,
      // Removed from the sheet (fired/deleted) but kept until the pay cycle closes + a couple of days.
      startDate: firsts.get(c.id)?.toISOString() ?? null, // first post (not the sheet's onboarding date)
      pace: paceFor({ counted: counts.counted, cycle, firstPostAt: firsts.get(c.id) ?? null, now, perDay: settings.videosPerDay }),
      leavingAfter: c.removedAt ? removalGraceEnd(c.removedAt, ARTIE_TZ, cuts).toISOString() : null,
      handles: { instagram: c.instagram, tiktok: c.tiktok, facebook: c.facebook },
      counted: counts.counted, perPlatform: counts.perPlatform, discrepancy: counts.discrepancy,
      needsReview: counts.needsReview.length,
      bonus: {
        pending: cs.filter((x) => x.status === "pending").length,
        pendingChecks: cs.filter((x) => x.status === "pending" && needsLinkCheck(parseJson<string[]>(x.flags, []))).length,
        approved: cs.filter((x) => x.status === "approved" || x.status === "corrected").length,
        rejected: cs.filter((x) => x.status === "rejected").length,
        indicativeAmount: indicative,
      },
      // A handle on the sheet with no video ever seen usually means the account isn't tracked in ViralDeck yet.
      trackingGaps: (["instagram", "tiktok", "facebook"] as const).filter((pl) => c[pl] && !ever.has(`${c.id}:${pl}`)),
    };
  });

  // Bonuses given away this cycle (approved or corrected) vs. still waiting.
  const pending = candidates.filter((c) => c.status === "pending");
  const given = candidates.filter((c) => c.status === "approved" || c.status === "corrected");
  const bonusSummary = {
    givenCount: given.length,
    givenAmount: given.reduce((s, c) => s + (c.approvedAmount ?? c.initialAmount), 0),
    pendingCount: pending.length,
    pendingAmount: pending.reduce((s, c) => s + c.initialAmount, 0),
    pendingLinkChecks: pending.filter((c) => needsLinkCheck(parseJson<string[]>(c.flags, []))).length,
    pendingPlainAmount: pending.filter((c) => !needsLinkCheck(parseJson<string[]>(c.flags, []))).reduce((s, c) => s + c.initialAmount, 0),
    rejectedCount: candidates.filter((c) => c.status === "rejected").length,
  };

  // Creator performance check (flags only — nothing here removes anyone): new creators get a ramp-up window, everyone
  // else a rolling one. Looks back 90 days, whatever cycle is shown.
  const rampOn = settings.rampEnabled ?? PROGRAMMES[programme].defaults.rampEnabled;
  let ramp: unknown = null;
  if (rampOn) {
    const DAY = 24 * 3600 * 1000;
    const rs = {
      avgFloorViews: settings.rampAvgViews ?? null,
      days: settings.rampDays, hitViews: settings.rampHitViews, floorViews: settings.rampFloorViews, minVideos: settings.rampMinVideos,
      warnDays: settings.rampWarnDays ?? settings.rampDays, letGoDays: Math.max(settings.rampWarnDays ?? settings.rampDays, settings.rampLetGoDays ?? settings.rampDays + 14),
    };
    const recent = await prisma.artiePost.findMany({
      where: { creatorId: { in: ids }, publishedAt: { gte: new Date(now.getTime() - 90 * DAY) } },
      select: { creatorId: true, platform: true, views: true, publishedAt: true },
    });
    const benchmark = campaignBenchmark(recent, now);
    const horizon = Math.min(...Array.from(firsts.values()).map((d) => d.getTime()), now.getTime()); // earliest post we've ever stored
    const byCreator = new Map<string, RampPost[]>();
    for (const p of recent) (byCreator.get(p.creatorId) ?? byCreator.set(p.creatorId, []).get(p.creatorId)!).push(p);

    const list = [];
    for (const c of creators) {
      if (c.removedAt) continue; // already on their way out
      const first = firsts.get(c.id) ?? null;
      const joined = c.startDate ?? null;
      const mine = byCreator.get(c.id) ?? [];
      // NEW = still inside their window (plus two weeks to act). We only store posts from a while back, so someone whose
      // first stored post sits right at the start of our data may really have started earlier — treat them as established.
      const truncated = !!first && first.getTime() <= horizon + 3 * DAY && (!joined || joined.getTime() < horizon);
      const isNew = first
        ? now.getTime() - first.getTime() <= (rs.days + 14) * DAY && !truncated
        : !!joined && now.getTime() - joined.getTime() <= 45 * DAY; // on the roster, no posts yet, joined recently
      const raw = isNew
        ? rampFor({ firstPostAt: first, joinedAt: joined, posts: mine, now, settings: rs, benchmark })
        : rollingFor({ firstPostAt: first, joinedAt: joined, posts: mine, now, settings: rs, benchmark });
      const handleNames = ([["TikTok", c.tiktok], ["Instagram", c.instagram], ["Facebook", c.facebook]] as const).filter(([, h]) => h).map(([n]) => n);
      const r = trackingOverride(raw, { trackedPlatforms: c.trackedPlatforms ?? null, handles: handleNames });
      const review = c.reviewDecision ? { decision: c.reviewDecision, by: c.reviewDecidedBy, at: c.reviewDecidedAt?.toISOString() ?? null, snoozeUntil: c.reviewSnoozeUntil?.toISOString() ?? null } : null;
      const handled = isHandled(c.reviewDecision ? { decision: c.reviewDecision, snoozeUntil: c.reviewSnoozeUntil } : null, now);
      list.push({ id: c.id, name: c.name, avatarUrl: c.avatarUrl, review, handled, group: isNew ? "new" : "established", firstPostAt: first?.toISOString() ?? null, joinedAt: joined?.toISOString() ?? null, ...r });
    }
    list.sort((a, b) => VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] || b.day - a.day);
    const counts: Record<string, number> = {};
    for (const r of list) if (!r.handled) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1; // handled ones no longer count as open
    ramp = { settings: rs, benchmark, counts, creators: list };
  }

  // The goal is built on the headcount the client asked for, not on the roster (which is deliberately bigger).
  const targetCreators = settings.targetCreators ?? PROGRAMMES[programme].defaults.targetCreators;

  return {
    programme: { id: programme, label: PROGRAMMES[programme].label },
    bonusEnabled: settings.bonusEnabled,
    targetCreators,
    ramp,
    monthlyCostPerCreator: settings.monthlyCostPerCreator ?? PROGRAMMES[programme].defaults.monthlyCostPerCreator,
    bonusSummary,
    cycle: { key: cycle.key, start: cycle.start, end: cycle.end, startLabel: cycle.startLabel, endLabel: cycle.endLabel,
      // Editable closing day: the last day of this cycle that still counts (28 unless changed), and the dates it may be set to.
      lastDay: Number(cycle.endLabel.split(" ")[0]), customEnd: !!cycle.customEnd,
      endYear: Number(cycle.key.slice(0, 4)), endMonth: Number(cycle.key.slice(5)), maxDay: daysInMonth(Number(cycle.key.slice(0, 4)), Number(cycle.key.slice(5)) - 1),
      prevKey: shiftCycle(cycle, -1, ARTIE_TZ, cuts).key, nextKey: shiftCycle(cycle, 1, ARTIE_TZ, cuts).key, isCurrent: cycle.key === cycleFor(now, ARTIE_TZ, cuts).key },
    creators: rows,
    settings: {
      payrollSheetUrl: settings.payrollSheetUrl, payrollClient: settings.payrollClient, countMode: settings.countMode, videosPerDay: settings.videosPerDay, showPaceToCreators: settings.showPaceToCreators, showRankToCreators: settings.showRankToCreators, rampEnabled: rampOn, rampDays: settings.rampDays, rampHitViews: settings.rampHitViews, rampFloorViews: settings.rampFloorViews, rampWarnDays: settings.rampWarnDays, rampAvgViews: settings.rampAvgViews, rampLetGoDays: settings.rampLetGoDays, rampMinVideos: settings.rampMinVideos, bonusEnabled: settings.bonusEnabled, bonusThreshold: settings.bonusThreshold, bonusAmount: settings.bonusAmount,
      currency: settings.currency, lastRosterSyncAt: settings.lastRosterSyncAt, lastVideoSyncAt: settings.lastVideoSyncAt,
      lastSyncError: settings.lastSyncError,
      unmappedRows: parseJson(settings.unmappedRows, []), unmatchedAccounts: parseJson(settings.unmatchedAccounts, []),
    },
  };
}

export async function handleOverview(programme: Programme, req: NextRequest) {
  const auth = await requireArtieReviewer();
  if (auth.error) return auth.error;
  return NextResponse.json(await computeOverview(programme, req.nextUrl.searchParams.get("cycle") ?? ""));
}
