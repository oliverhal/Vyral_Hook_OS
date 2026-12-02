"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Plug } from "lucide-react";

interface Metric { id?: string; value?: number; unit?: string }
interface Project { project: { id: string; name: string }; overview: { metrics: Metric[] } | null; revenue7d: number; revenue30d: number; revenueAllTime: number; newSubs30d: number }
interface AppRow { slug: string; label: string; company: string | null; configured: boolean; projects?: Project[]; error?: string }

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => n.toLocaleString("en-US");

// One card per app with its headline numbers; each links through to that app's own page.
export default function AppStudioOverview() {
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/app-studio/metrics?app=all", { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`); setApps(j.apps); })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  const metric = (p: Project, id: string) => p.overview?.metrics.find((m) => m.id === id)?.value ?? 0;
  const live = (apps ?? []).filter((a) => a.configured && !a.error);
  const total30 = live.reduce((n, a) => n + (a.projects ?? []).reduce((m, p) => m + p.revenue30d, 0), 0);

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <div className="flex items-end justify-between mb-8 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">App Studio</h1>
          <p className="text-slate-500 text-sm mt-1">Live revenue and subscribers from RevenueCat, one page per app</p>
        </div>
        {apps && live.length > 0 && (
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Revenue, last 30 days — all apps</p>
            <p className="text-3xl font-black text-slate-900">{money(total30)}</p>
          </div>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-sm text-red-700 flex gap-2"><AlertCircle className="w-4 h-4 mt-0.5" /> {error}</div>}
      {!apps && !error && <div className="grid sm:grid-cols-2 gap-4 animate-pulse">{[1, 2].map((i) => <div key={i} className="h-48 bg-slate-200 rounded-2xl" />)}</div>}

      <div className="grid sm:grid-cols-2 gap-4">
        {(apps ?? []).map((a) => {
          const p = a.projects?.[0];
          return (
            <Link key={a.slug} href={`/app-studio/${a.slug}`} className="block bg-white rounded-2xl border border-slate-200 p-5 hover:border-blue-300 hover:shadow-sm transition">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-lg font-bold text-slate-900">{a.label}</p>
                  {a.company && a.company !== a.label && <p className="text-xs text-slate-400">{a.company}</p>}
                </div>
                <ArrowRight className="w-4 h-4 text-slate-300" />
              </div>
              {!a.configured ? (
                <div className="mt-4 flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-xl p-3"><Plug className="w-4 h-4 mt-0.5 flex-shrink-0" /> Not connected to RevenueCat yet — open to see how.</div>
              ) : a.error ? (
                <div className="mt-4 text-sm text-red-600 bg-red-50 rounded-xl p-3">Couldn’t load: {a.error}</div>
              ) : p ? (
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div><dt className="text-xs text-slate-400">Revenue, 30 days</dt><dd className="text-xl font-black text-slate-900">{money(p.revenue30d)}</dd></div>
                  <div><dt className="text-xs text-slate-400">All-time revenue</dt><dd className="text-xl font-black text-slate-900">{money(p.revenueAllTime)}</dd></div>
                  <div><dt className="text-xs text-slate-400">MRR</dt><dd className="font-bold text-slate-700">{money(metric(p, "mrr"))}</dd></div>
                  <div><dt className="text-xs text-slate-400">Active subscriptions</dt><dd className="font-bold text-slate-700">{num(metric(p, "active_subscriptions"))}</dd></div>
                </dl>
              ) : <p className="mt-4 text-sm text-slate-400">No project data yet.</p>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
