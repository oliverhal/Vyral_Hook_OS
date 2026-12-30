import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireArtieReviewer } from "@/lib/artieServer";
import { sheetExportUrl } from "@/lib/artie/payrollSheet";
import { getSettings, deriveAll } from "@/lib/artie/sync";
import { parseCuts, daysInMonth } from "@/lib/artie/cycle";
import { PROGRAMMES, type Programme } from "@/lib/artie/programme";

export async function handleSettingsPut(programme: Programme, req: NextRequest) {
  const auth = await requireArtieReviewer();
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  const current = await getSettings(programme);
  const data: Record<string, unknown> = {};
  let cutsChanged = false;

  // { cycleCutoffs: { "2026-12": 27 } } sets the last counted day of the cycle ending that month;
  // null for a month puts it back to the standard 28th. Other months' overrides are kept.
  if ("cycleCutoffs" in body) {
    const incoming = body.cycleCutoffs;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return NextResponse.json({ error: "cycleCutoffs must be an object like { \"2026-12\": 27 }" }, { status: 400 });
    const next = parseCuts(current.cycleCutoffs);
    for (const [k, v] of Object.entries(incoming as Record<string, unknown>)) {
      const m = /^(\d{4})-(\d{2})$/.exec(k);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return NextResponse.json({ error: `Invalid cycle ${k}` }, { status: 400 });
      if (v === null) { delete next[k]; continue; }
      const day = Number(v);
      if (!Number.isInteger(day) || day < 15 || day > daysInMonth(Number(m[1]), Number(m[2]) - 1)) {
        return NextResponse.json({ error: "The last counted day has to be a real date in that month, from the 15th onwards" }, { status: 400 });
      }
      if (day === 28) delete next[k]; // 28 is the standard — storing it adds nothing
      else next[k] = day;
    }
    data.cycleCutoffs = Object.keys(next).length ? JSON.stringify(next) : null;
    cutsChanged = true;
  }

  if ("payrollSheetUrl" in body) {
    const url = typeof body.payrollSheetUrl === "string" ? body.payrollSheetUrl.trim() : "";
    if (url && !sheetExportUrl(url)) return NextResponse.json({ error: "That doesn't look like a Google Sheets link" }, { status: 400 });
    data.payrollSheetUrl = url || null;
  }
  if ("payrollClient" in body) {
    if (typeof body.payrollClient !== "string" || body.payrollClient.length > 60) return NextResponse.json({ error: "Invalid programme name" }, { status: 400 });
    data.payrollClient = body.payrollClient.trim();
  }
  if ("countMode" in body) {
    if (body.countMode !== "unique" && body.countMode !== "instagram") return NextResponse.json({ error: "countMode must be unique or instagram" }, { status: 400 });
    data.countMode = body.countMode;
  }
  if ("showRankToCreators" in body) {
    if (typeof body.showRankToCreators !== "boolean") return NextResponse.json({ error: "showRankToCreators must be true or false" }, { status: 400 });
    data.showRankToCreators = body.showRankToCreators;
  }
  if ("showPaceToCreators" in body) {
    if (typeof body.showPaceToCreators !== "boolean") return NextResponse.json({ error: "showPaceToCreators must be true or false" }, { status: 400 });
    data.showPaceToCreators = body.showPaceToCreators;
  }
  if ("videosPerDay" in body) {
    const n = Math.round(Number(body.videosPerDay));
    if (!Number.isFinite(n) || n < 1 || n > 20) return NextResponse.json({ error: "Videos per day must be between 1 and 20" }, { status: 400 });
    data.videosPerDay = n;
  }
  if ("bonusEnabled" in body) {
    if (typeof body.bonusEnabled !== "boolean") return NextResponse.json({ error: "bonusEnabled must be true or false" }, { status: 400 });
    data.bonusEnabled = body.bonusEnabled;
  }
  if ("rampAvgViews" in body) {
    const n = body.rampAvgViews === null || body.rampAvgViews === "" ? null : Math.round(Number(body.rampAvgViews));
    if (n !== null && (!Number.isFinite(n) || n < 100 || n > 1_000_000)) return NextResponse.json({ error: "Average views per post must be between 100 and 1,000,000 (or blank to turn off)" }, { status: 400 });
    data.rampAvgViews = n;
  }
  if ("rampEnabled" in body) {
    if (body.rampEnabled !== null && typeof body.rampEnabled !== "boolean") return NextResponse.json({ error: "rampEnabled must be true, false or null" }, { status: 400 });
    data.rampEnabled = body.rampEnabled;
  }
  for (const [k, lo, hi, label] of [["rampDays", 7, 90, "Ramp-up window (days)"], ["rampHitViews", 100, 10_000_000, "Ramp-up target views"], ["rampFloorViews", 0, 10_000_000, "Ramp-up floor views"], ["rampMinVideos", 1, 50, "Ramp-up minimum videos"], ["rampWarnDays", 7, 90, "Warn after (days)"], ["rampLetGoDays", 7, 120, "Let go after (days)"]] as const) {
    if (k in body) {
      if ((k === "rampWarnDays" || k === "rampLetGoDays") && body[k] === null) { data[k] = null; continue; }
      const n = Math.round(Number(body[k]));
      if (!Number.isFinite(n) || n < lo || n > hi) return NextResponse.json({ error: `${label} must be between ${lo} and ${hi}` }, { status: 400 });
      data[k] = n;
    }
  }
  if ("targetCreators" in body) {
    const n = body.targetCreators === null || body.targetCreators === "" ? null : Math.round(Number(body.targetCreators));
    if (n !== null && (!Number.isFinite(n) || n < 1 || n > 1000)) return NextResponse.json({ error: "Target creators must be between 1 and 1000" }, { status: 400 });
    data.targetCreators = n;
  }
  if ("monthlyCostPerCreator" in body) {
    const n = body.monthlyCostPerCreator === null ? null : Number(body.monthlyCostPerCreator);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 1_000_000)) return NextResponse.json({ error: "Invalid monthly cost per creator" }, { status: 400 });
    data.monthlyCostPerCreator = n;
  }
  if ("bonusThreshold" in body) {
    const n = Math.round(Number(body.bonusThreshold));
    if (!Number.isFinite(n) || n < 1 || n > 100_000_000) return NextResponse.json({ error: "Invalid bonus threshold" }, { status: 400 });
    data.bonusThreshold = n;
  }
  if ("bonusAmount" in body) {
    const n = Number(body.bonusAmount);
    if (!Number.isFinite(n) || n < 0 || n > 100000) return NextResponse.json({ error: "Invalid bonus amount" }, { status: 400 });
    data.bonusAmount = n;
  }
  if ("currency" in body) {
    if (typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency)) return NextResponse.json({ error: "Currency must be a 3-letter code like USD" }, { status: 400 });
    data.currency = body.currency;
  }
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  await prisma.artieSettings.update({ where: { id: PROGRAMMES[programme].settingsId }, data });
  // Moving a cutoff moves videos between cycles, so bonus candidates for the open cycles need redoing.
  if (cutsChanged) await deriveAll(programme);
  return NextResponse.json({ ok: true });
}
