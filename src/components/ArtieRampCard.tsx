"use client";

import { useState } from "react";
import Link from "next/link";
import { Rocket, ChevronDown, Check, X, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type Verdict = "keep" | "wait" | "warn" | "let_go" | "check";
export interface RampRow {
  id: string; name: string; avatarUrl: string | null;
  verdict: Verdict; action: string; status: string; group?: "new" | "established";
  handled?: boolean; review?: { decision: "keep" | "let_go"; by: string | null; at: string | null; snoozeUntil: string | null } | null;
  day: number; daysLeft: number; videos: number;
  best: { views: number; platform: string } | null;
  perPlatformBest?: Record<string, number>;
  medianViews: number | null; avgViews?: number | null; vsCampaign: number | null;
}
export interface RampData {
  settings: { days: number; hitViews: number; floorViews: number; minVideos: number; warnDays?: number; letGoDays?: number; avgFloorViews?: number | null };
  benchmark: { medianViews: number; meanViews: number; videos: number; creators: number };
  counts: Record<string, number>;
  creators: RampRow[];
}

const views = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n));
const PLAT: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook" };
const V: Record<Verdict, { label: string; cls: string; tile: string }> = {
  let_go: { label: "Let go", cls: "bg-rose-100 text-rose-700", tile: "border-rose-200 bg-rose-50 text-rose-700" },
  check: { label: "Check", cls: "bg-sky-100 text-sky-700", tile: "border-sky-200 bg-sky-50 text-sky-700" },
  warn: { label: "Warn", cls: "bg-amber-100 text-amber-800", tile: "border-amber-200 bg-amber-50 text-amber-800" },
  wait: { label: "Wait", cls: "bg-slate-100 text-slate-600", tile: "border-slate-200 bg-slate-50 text-slate-600" },
  keep: { label: "Keep", cls: "bg-emerald-100 text-emerald-700", tile: "border-emerald-200 bg-emerald-50 text-emerald-700" },
};

// New creators, each with one plain verdict and what to do about it. Flags only — nothing here removes anyone.
export default function ArtieRampCard({ ramp, programme, onDecide }: { ramp: RampData; programme: string; onDecide: (r: RampRow, decision: "keep" | "let_go" | null) => Promise<void> }) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<"decide" | "all" | "handled">("decide");
  const [busy, setBusy] = useState<string | null>(null);
  const { settings: s, benchmark: b, counts: c } = ramp;
  const open_ = ramp.creators.filter((r) => !r.handled);
  const handled = ramp.creators.filter((r) => r.handled);
  const decide = (r: RampRow) => r.verdict === "let_go" || r.verdict === "warn" || r.verdict === "check";
  const rows = filter === "decide" ? open_.filter(decide) : filter === "handled" ? handled : open_;
  const act = async (r: RampRow, d: "keep" | "let_go" | null) => { setBusy(r.id); try { await onDecide(r, d); } finally { setBusy(null); } };

  return (
    <section className="mb-4 bg-white rounded-2xl border border-slate-200">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 p-4 sm:p-5 text-left" aria-expanded={open}>
        <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center flex-shrink-0"><Rocket className="w-5 h-5" /></div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-slate-900 leading-tight">Creator performance — keep, warn or let go</p>
          <p className="text-xs text-slate-500">A video above {views(s.floorViews)} views on TikTok, Instagram or Facebook: new creators get {s.days} days from their first post; everyone else is checked on a rolling basis (warn after {s.warnDays ?? s.days} days without one, let go after {s.letGoDays ?? s.days + 14})</p>
        </div>
        <ChevronDown className={cn("w-4 h-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-5">
          <div className={cn("grid grid-cols-2 gap-2.5 mb-3", (c.check ?? 0) > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
            {(["let_go", "check", "warn", "wait", "keep"] as const).filter((k) => k !== "check" || (c.check ?? 0) > 0).map((k) => (
              <div key={k} className={cn("rounded-xl border px-3 py-2.5", V[k].tile)}>
                <p className="text-2xl font-black leading-none">{c[k] ?? 0}</p>
                <p className="text-xs font-bold mt-1">{V[k].label}</p>
                <p className="text-[11px] opacity-80 leading-snug mt-0.5">
                  {k === "check" ? "we can’t see their accounts in ViralDeck — fix before judging" : k === "let_go" ? `nothing above ${views(s.floorViews)} for too long (new: ${s.days} days, others: ${s.letGoDays ?? s.days + 14})` : k === "warn" ? `nothing above ${views(s.floorViews)} for ${s.warnDays ?? s.days} days (new: past halfway)${s.avgFloorViews ? `, or one good video but typical posts under ${views(s.avgFloorViews)}` : ""}` : k === "wait" ? "new creator, still early — no action" : `recent video above ${views(s.floorViews)} (${views(s.hitViews)}+ = viral)`}
                </p>
              </div>
            ))}
          </div>

          <div className="flex gap-1.5 mb-3">
            {(["decide", "all", "handled"] as const).map((k) => (
              <button key={k} onClick={() => setFilter(k)} className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border", filter === k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400")}>
                {k === "decide" ? `Needs a decision (${open_.filter(decide).length})` : k === "all" ? `Everyone open (${open_.length})` : `Handled (${handled.length})`}
              </button>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">{filter === "decide" ? "Nobody needs a decision right now." : filter === "handled" ? "Nothing handled yet — use the tick or cross on a creator." : "No creators to show."}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.id} className="py-2.5 flex items-start gap-3">
                  <span className={cn("badge w-16 justify-center flex-shrink-0 mt-0.5", V[r.verdict].cls)}>{V[r.verdict].label}</span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/${programme}/${r.id}`} className="text-sm font-semibold text-slate-800 hover:text-blue-600">{r.name}</Link>
                    {r.group === "new" && <span className="badge bg-violet-50 text-violet-700 ml-2 align-middle">new · day {r.day}</span>}
                    <p className="text-xs text-slate-500 leading-snug">{r.action}</p>
                  </div>
                  {r.handled && r.review ? (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-[11px] text-slate-400 text-right leading-tight">{r.review.decision === "keep" ? "Kept" : "Let go"}{r.review.by ? ` by ${r.review.by.split(" ")[0]}` : ""}<br />{r.review.at ? new Date(r.review.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}{r.review.decision === "keep" && r.review.snoozeUntil ? ` · back ${new Date(r.review.snoozeUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span>
                      <button disabled={busy === r.id} onClick={() => act(r, null)} className="btn-secondary text-xs flex items-center gap-1"><Undo2 className="w-3 h-3" /> Undo</button>
                    </div>
                  ) : decide(r) ? (
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button disabled={busy === r.id} onClick={() => act(r, "keep")} title="Keep them — hides the flag for 3 weeks" className="px-2.5 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-50 flex items-center gap-1 disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Keep</button>
                      <button disabled={busy === r.id} onClick={() => act(r, "let_go")} title="Mark as let go — then set them to Offboarded on the payroll sheet" className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 flex items-center gap-1 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Let go</button>
                    </div>
                  ) : null}
                  <div className="text-right text-xs text-slate-400 flex-shrink-0 hidden sm:block">
                    <p>{r.day > 0 ? `Day ${r.day}` : "not started"} · {r.videos} video{r.videos === 1 ? "" : "s"}</p>
                    {r.perPlatformBest && Object.keys(r.perPlatformBest).length > 0 && (
                      <p>{(["tiktok", "instagram", "facebook"] as const).filter((k) => r.perPlatformBest![k] != null).map((k) => `${PLAT[k]} ${views(r.perPlatformBest![k])}`).join(" · ")}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-slate-400 mt-3">
            The best video across TikTok, Instagram and Facebook counts, so a weak platform isn’t held against someone whose other one is working (each row shows the best video per platform). For context, the campaign’s typical video gets {views(b.medianViews)} views (average {views(b.meanViews)}). Nothing happens automatically. ✓ Keep hides the flag for 3 weeks; ✗ Let go moves them to Handled — then mark them Offboarded on the payroll sheet to actually remove them.
          </p>
        </div>
      )}
    </section>
  );
}
