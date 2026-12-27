import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireArtieReviewer } from "@/lib/artieServer";
import { cycleFor, parseCuts, ARTIE_TZ } from "@/lib/artie/cycle";
import { getSettings } from "@/lib/artie/sync";
import { tierSettingsOf, cycleViews, updateTiers } from "@/lib/artie/tierSync";
import { standingFor, validateTiers, matchNames, DEFAULT_TIERS, DEFAULT_TIER_START_KEY } from "@/lib/artie/tiers";
import type { Programme } from "@/lib/artie/programme";

export async function handleTiersGet(programme: Programme) {
  const auth = await requireArtieReviewer();
  if (auth.error) return auth.error;
  const settings = await getSettings(programme);
  const ts = tierSettingsOf(settings);
  const cycle = cycleFor(new Date(), ARTIE_TZ, parseCuts(settings.cycleCutoffs));
  const creators = await prisma.artieCreator.findMany({ where: { programme, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, tierEnabled: true, ratePerVideo: true } });
  const members = creators.filter((c) => c.tierEnabled);
  const views = await cycleViews(members.map((m) => m.id), cycle);
  const live = cycle.key >= ts.startKey;
  const events = await prisma.artieTierEvent.findMany({ where: { programme }, orderBy: { createdAt: "desc" }, take: 40 });
  return NextResponse.json({
    enabled: ts.enabled, tiers: ts.tiers, startKey: ts.startKey, defaults: { tiers: DEFAULT_TIERS, startKey: DEFAULT_TIER_START_KEY },
    cycle: { key: cycle.key, startLabel: cycle.startLabel, endLabel: cycle.endLabel }, live,
    members: members.map((m) => {
      const st = standingFor(ts.tiers, views.get(m.id) ?? 0);
      return { id: m.id, name: m.name, views: st.views, tier: st.tier.key, toNext: st.toNext, nextTier: st.next?.key ?? null, pct: st.pct };
    }),
    others: creators.filter((c) => !c.tierEnabled).map((c) => ({ id: c.id, name: c.name })),
    events: events.map((e) => ({ id: e.id, name: e.creatorName, cycleKey: e.cycleKey, kind: e.kind, from: e.fromTier, to: e.toTier, direction: e.direction, views: e.views, at: e.createdAt.toISOString() })),
  });
}

export async function handleTiersPut(programme: Programme, req: NextRequest) {
  const auth = await requireArtieReviewer();
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  await getSettings(programme); // make sure the row exists

  if ("enabled" in body) {
    if (typeof body.enabled !== "boolean") return NextResponse.json({ error: "enabled must be true or false" }, { status: 400 });
    data.tiersEnabled = body.enabled;
  }
  if ("tiers" in body) {
    const v = validateTiers(body.tiers);
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    data.tierConfig = JSON.stringify(v.tiers);
  }
  if ("startKey" in body) {
    if (typeof body.startKey !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.startKey)) return NextResponse.json({ error: "Start cycle must look like 2027-01" }, { status: 400 });
    data.tierStartKey = body.startKey;
  }
  if (Object.keys(data).length) await prisma.artieSettings.update({ where: { id: programme === "artie" ? "singleton" : programme }, data });

  const ids = (k: string) => (Array.isArray(body[k]) ? (body[k] as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 500) : []);
  if (ids("add").length) await prisma.artieCreator.updateMany({ where: { programme, id: { in: ids("add") } }, data: { tierEnabled: true } });
  if (ids("remove").length) await prisma.artieCreator.updateMany({ where: { programme, id: { in: ids("remove") } }, data: { tierEnabled: false, lastTierKey: null, lastTierCycle: null } });

  await updateTiers(programme).catch(() => null); // baseline for anyone just added
  return handleTiersGet(programme);
}

/** { names: ["Mia", "Laura Floerchinger"] } → who they match, who's ambiguous, who's missing. Changes nothing. */
export async function handleTiersMatch(programme: Programme, req: NextRequest) {
  const auth = await requireArtieReviewer();
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  const names: string[] = Array.isArray(body.names) ? body.names.filter((n: unknown): n is string => typeof n === "string").slice(0, 200) : [];
  const roster = await prisma.artieCreator.findMany({ where: { programme, active: true }, select: { id: true, name: true } });
  return NextResponse.json(matchNames(names, roster));
}
