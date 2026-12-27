import { prisma } from "@/lib/prisma";
import { cycleFor, shiftCycle, parseCuts, ARTIE_TZ, type Cycle } from "./cycle";
import { ARTIE_REVIEWER_NAMES } from "@/lib/artieAccess";
import { parseTiers, standingFor, fmtViews, DEFAULT_TIER_START_KEY, type TierDef } from "./tiers";
import type { Programme } from "./programme";

export interface TierSettings { enabled: boolean; tiers: TierDef[]; startKey: string }

export const tierSettingsOf = (s: { tiersEnabled: boolean | null; tierConfig: string | null; tierStartKey: string | null } | null | undefined): TierSettings => ({
  enabled: s?.tiersEnabled === true,
  tiers: parseTiers(s?.tierConfig),
  startKey: s?.tierStartKey || DEFAULT_TIER_START_KEY,
});

/** Total views (every platform, every copy) of videos published in the cycle, per creator. */
export async function cycleViews(creatorIds: string[], cycle: Cycle): Promise<Map<string, number>> {
  if (!creatorIds.length) return new Map();
  const rows = await prisma.artiePost.groupBy({ by: ["creatorId"], where: { creatorId: { in: creatorIds }, publishedAt: { gte: cycle.start, lt: cycle.end } }, _sum: { views: true } });
  return new Map(rows.map((r) => [r.creatorId, r._sum.views ?? 0]));
}

const levelOf = (tiers: TierDef[], key: string | null | undefined) => {
  const sorted = [...tiers].sort((a, b) => a.minViews - b.minViews);
  const i = sorted.findIndex((t) => t.key === key);
  return i; // -1 = unknown (tier since edited/removed)
};

/**
 * After each refresh: work out every laddered creator's tier, record moves, and tell the reviewers in the Hook OS bell.
 *  • mid-cycle: a creator reaching a higher tier is logged and notified;
 *  • at cycle close: their final tier is compared with the previous cycle's final tier (up / down / same).
 * The cycle a ladder starts in begins silently — everyone starts the cycle fresh, so that isn't a "move".
 */
export async function updateTiers(programme: Programme, now = new Date()) {
  const settings = await prisma.artieSettings.findUnique({ where: { id: programme === "artie" ? "singleton" : programme } });
  const ts = tierSettingsOf(settings);
  if (!ts.enabled) return { events: 0 };
  const cuts = parseCuts(settings?.cycleCutoffs);
  const current = cycleFor(now, ARTIE_TZ, cuts);
  const previous = shiftCycle(current, -1, ARTIE_TZ, cuts);

  const members = await prisma.artieCreator.findMany({ where: { programme, active: true, tierEnabled: true } });
  if (!members.length) return { events: 0 };
  const ids = members.map((m) => m.id);
  const lines: string[] = [];
  const events: { creatorId: string; creatorName: string; cycleKey: string; kind: string; fromTier: string | null; toTier: string; direction: string; views: number }[] = [];
  const updates: ReturnType<typeof prisma.artieCreator.update>[] = [];
  const name = (key: string | null | undefined) => ts.tiers.find((t) => t.key === key);
  const label = (key: string | null | undefined) => { const t = name(key); return t ? `${t.emoji} ${t.name}` : "—"; };

  // 1) The cycle that just closed.
  const prevViews = previous.key >= ts.startKey ? await cycleViews(ids, previous) : null;
  // 2) The open cycle.
  const curViews = current.key >= ts.startKey ? await cycleViews(ids, current) : null;

  for (const m of members) {
    const data: { lastTierKey?: string; lastTierCycle?: string; lastFinalTierKey?: string } = {};

    // Final result of the previous cycle: only once per cycle (marked by lastFinalTierKey = "<cycle>:<tier>").
    if (prevViews) {
      const [doneCycle, doneTier] = (m.lastFinalTierKey ?? "").split(":");
      if (doneCycle !== previous.key && m.lastTierCycle != null && m.lastTierCycle >= ts.startKey) {
        const st = standingFor(ts.tiers, prevViews.get(m.id) ?? 0);
        const from = doneTier ?? null;
        const dir = from == null ? "first" : levelOf(ts.tiers, st.tier.key) > levelOf(ts.tiers, from) ? "up" : levelOf(ts.tiers, st.tier.key) < levelOf(ts.tiers, from) ? "down" : "same";
        events.push({ creatorId: m.id, creatorName: m.name, cycleKey: previous.key, kind: "final", fromTier: from, toTier: st.tier.key, direction: dir, views: st.views });
        lines.push(dir === "first" ? `${m.name} finished ${previous.endLabel} in ${label(st.tier.key)} (${fmtViews(st.views)} views)`
          : dir === "same" ? `${m.name} stayed ${label(st.tier.key)} (${fmtViews(st.views)} views)`
          : `${m.name} ${dir === "up" ? "▲ moved up" : "▼ moved down"}: ${label(from)} → ${label(st.tier.key)} (${fmtViews(st.views)} views)`);
        data.lastFinalTierKey = `${previous.key}:${st.tier.key}`;
      }
    }

    if (curViews) {
      const st = standingFor(ts.tiers, curViews.get(m.id) ?? 0);
      if (m.lastTierCycle === current.key && m.lastTierKey && m.lastTierKey !== st.tier.key) {
        const dir = levelOf(ts.tiers, st.tier.key) > levelOf(ts.tiers, m.lastTierKey) ? "up" : "down";
        events.push({ creatorId: m.id, creatorName: m.name, cycleKey: current.key, kind: "moved", fromTier: m.lastTierKey, toTier: st.tier.key, direction: dir, views: st.views });
        lines.push(`${m.name} ${dir === "up" ? "▲ reached" : "▼ dropped to"} ${label(st.tier.key)} this cycle (${fmtViews(st.views)} views)`);
      }
      if (m.lastTierKey !== st.tier.key || m.lastTierCycle !== current.key) { data.lastTierKey = st.tier.key; data.lastTierCycle = current.key; }
    }
    if (Object.keys(data).length) updates.push(prisma.artieCreator.update({ where: { id: m.id }, data }));
  }

  for (let i = 0; i < updates.length; i += 50) await prisma.$transaction(updates.slice(i, i + 50));
  if (events.length) {
    await prisma.artieTierEvent.createMany({ data: events.map((e) => ({ ...e, programme })) });
    // One bell notification per reviewer per refresh — a summary, not a flood.
    const users = await prisma.user.findMany({ where: { OR: [{ role: "admin" }, { name: { in: ARTIE_REVIEWER_NAMES } }] }, select: { id: true } });
    const text = lines.slice(0, 12).join("\n") + (lines.length > 12 ? `\n…and ${lines.length - 12} more (see the Tiers panel)` : "");
    if (users.length) await prisma.notification.createMany({ data: users.map((u) => ({ userId: u.id, fromName: `${programme === "pazi" ? "Pazi" : "Artie"} tiers`, hookText: text, type: "tier" })) });
  }
  return { events: events.length };
}
