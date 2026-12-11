"use client";

import { useState } from "react";
import Link from "next/link";
import { Rocket, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface RampRow {
  id: string; name: string; avatarUrl: string | null;
  status: "hit" | "solid" | "building" | "behind" | "missed" | "no_posts" | "too_early";
  day: number; daysLeft: number; videos: number;
  best: { views: number; platform: string } | null;
  perPlatformBest: Record<string, number>;
  medianViews: number | null; vsCampaign: number | null; note: string;
}
export interface RampData {
  settings: { days: number; hitViews: number; floorViews: number; minVideos: number };
  benchmark: { medianViews: number; meanViews: number; videos: number; creators: number };
  counts: Record<string, number>;
  creators: RampRow[];
}

const views = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n));
const PLAT: Record<string, string> = { instagram: "IG", tiktok: "TikTok", facebook: "FB" };
const BADGE: Record<RampRow["status"], { label: string; cls: string }> = {
  missed: { label: "Review", cls: "bg-rose-100 text-rose-700" },
  no_posts: { label: "No posts", cls: "bg-rose-50 text-rose-600" },
  behind: { label: "Watch", cls: "bg-amber-100 text-amber-800" },
  building: { label: "Building", cls: "bg-sky-50 text-sky-700" },
  too_early: { label: "Too early", cls: "bg-slate-100 text-slate-500" },
  solid: { label: "Solid", cls: "bg-emerald-50 text-emerald-700" },
  hit: { label: "Viral hit", cls: "bg-emerald-100 text-emerald-800" },
};

// New creators and whether they've hit the ground running. Flags only — nothing here removes anyone.
export default function ArtieRampCard({ ramp, programme }: { ramp: RampData; programme: string }) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<"attention" | "all">("attention");
  const { settings: s, benchmark: b, counts: c } = ramp;
  const attention = (r: RampRow) => r.status === "missed" || r.status === "no_posts" || r.status === "behind";
  const rows = filter === "attention" ? ramp.creators.filter(attention) : ramp.creators;
  const chip = (k: RampRow["status"]) => (c[k] ? <span key={k} className={cn("badge", BADGE[k].cls)}>{c[k]} {BADGE[k].label.toLowerCase()}</span> : null);

  return (
    <section className="mb-4 bg-white rounded-2xl border border-slate-200">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 p-4 sm:p-5 text-left" aria-expanded={open}>
        <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center flex-shrink-0"><Rocket className="w-5 h-5" /></div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-slate-900 leading-tight">New creators — ramp-up</p>
          <p className="text-xs text-slate-500">First {s.days} days after their first post: best video on any platform above {views(s.floorViews)} to stay, {views(s.hitViews)}+ = viral · {ramp.creators.length} creator{ramp.creators.length === 1 ? "" : "s"} tracked</p>
        </div>
        <div className="hidden sm:flex gap-1.5 flex-wrap justify-end">{(["missed", "no_posts", "behind", "building", "too_early", "solid", "hit"] as const).map(chip)}</div>
        <ChevronDown className={cn("w-4 h-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-5">
          <p className="text-xs text-slate-500 mb-3">
            Campaign benchmark (settled videos, last 30 days): <strong className="text-slate-700">median {views(b.medianViews)}</strong> · mean {views(b.meanViews)} per video across {b.creators} creators.
            The best video on either platform counts, so a strong TikTok isn’t held back by a weak Instagram. “Watch” = typical video under half the campaign median after the halfway point. “Review” = the window ended with no video above {views(s.floorViews)}. “Solid” = above the floor but not viral. Your call — nothing is removed automatically.
          </p>
          <div className="flex gap-1.5 mb-3">
            {(["attention", "all"] as const).map((k) => (
              <button key={k} onClick={() => setFilter(k)} className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border", filter === k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400")}>
                {k === "attention" ? `Needs attention (${ramp.creators.filter(attention).length})` : `Everyone (${ramp.creators.length})`}
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">{filter === "attention" ? "Nobody needs attention right now." : "No new creators in the last 75 days."}</p>
          ) : (
            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-xs min-w-[680px]">
                <thead><tr className="text-left text-slate-400">
                  <th className="font-medium px-1 py-1.5">Creator</th><th className="font-medium px-1">Status</th><th className="font-medium px-1 text-right">Day</th>
                  <th className="font-medium px-1 text-right">Videos</th><th className="font-medium px-1 text-right">Best video</th><th className="font-medium px-1 text-right">Typical vs campaign</th><th className="font-medium px-1 pl-3">Note</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-1 py-2 font-semibold text-slate-800"><Link href={`/${programme}/${r.id}`} className="hover:text-blue-600">{r.name}</Link></td>
                      <td className="px-1"><span className={cn("badge", BADGE[r.status].cls)}>{BADGE[r.status].label}</span></td>
                      <td className="px-1 text-right text-slate-500">{r.day}/{s.days}</td>
                      <td className="px-1 text-right text-slate-500">{r.videos}</td>
                      <td className="px-1 text-right font-semibold text-slate-700">{r.best ? <>{views(r.best.views)} <span className="font-normal text-slate-400">{PLAT[r.best.platform] ?? r.best.platform}</span></> : "—"}</td>
                      <td className="px-1 text-right text-slate-500">{r.vsCampaign != null ? `${Math.round(r.vsCampaign * 100)}%` : "—"}</td>
                      <td className="px-1 pl-3 text-slate-500">{r.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
