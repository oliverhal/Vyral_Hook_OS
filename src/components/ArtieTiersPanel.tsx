"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtViews, fmtAdjust, type TierDef } from "@/lib/artie/tiers";

interface Member { id: string; name: string; views: number; tier: string; toNext: number; nextTier: string | null; pct: number }
interface Ev { id: string; name: string; cycleKey: string; kind: string; from: string | null; to: string; direction: string; views: number; at: string }
interface TiersData {
  enabled: boolean; tiers: TierDef[]; startKey: string; live: boolean;
  cycle: { key: string; startLabel: string; endLabel: string };
  members: Member[]; others: { id: string; name: string }[]; events: Ev[];
}
interface MatchResult { matched: { input: string; id: string; name: string }[]; ambiguous: { input: string; options: { id: string; name: string }[] }[]; missing: string[] }

export default function ArtieTiersPanel({ api, notify }: { api: string; notify: (msg: string, ok?: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<TiersData | null>(null);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const [match, setMatch] = useState<MatchResult | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ name: string; emoji: string; minViews: string; adjust: string; key: string }[]>([]);
  const [addId, setAddId] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`${api}/tiers`);
    if (res.ok) setD(await res.json());
  }, [api]);
  useEffect(() => { if (open && !d) void load(); }, [open, d, load]);

  async function put(body: Record<string, unknown>, okMsg: string) {
    setBusy(true);
    const res = await fetch(`${api}/tiers`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return notify(json?.error ?? "Couldn't save that", false);
    setD(json); notify(okMsg);
  }

  async function findNames() {
    const names = paste.split(/[\n,;]+/).map((x) => x.replace(/[:\d,.\s]+$/g, "").replace(/^[+\-•\s]+/, "").trim()).filter(Boolean);
    if (!names.length) return;
    setBusy(true);
    const res = await fetch(`${api}/tiers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names }) });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return notify(json?.error ?? "Couldn't look those up", false);
    setMatch(json); setPicked({});
  }

  async function addMatched() {
    if (!match) return;
    const ids = [...match.matched.map((m) => m.id), ...Object.values(picked).filter(Boolean)];
    if (!ids.length) return;
    await put({ add: ids }, `${ids.length} creator${ids.length === 1 ? "" : "s"} added to the tiers`);
    setMatch(null); setPaste("");
  }

  const tierOf = (key: string) => d?.tiers.find((t) => t.key === key);
  const label = (key: string | null) => { const t = key ? tierOf(key) : null; return t ? `${t.emoji} ${t.name}` : "—"; };
  const startEdit = () => {
    if (!d) return;
    setDraft([...d.tiers].sort((a, b) => b.minViews - a.minViews).map((t) => ({ key: t.key, name: t.name, emoji: t.emoji, minViews: String(t.minViews), adjust: String(t.adjust) })));
    setEditing(true);
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left">
        <div>
          <h2 className="text-sm font-bold text-slate-900">🏆 Monthly view tiers</h2>
          <p className="text-xs text-slate-500 mt-0.5">A ladder for chosen creators: total views across Instagram, TikTok and Facebook each pay cycle move their pay up or down from their base rate.</p>
        </div>
        <span className="text-slate-400 text-sm">{open ? "Hide" : "Open"}</span>
      </button>
      {open && !d && <p className="px-5 pb-5 text-sm text-slate-400">Loading…</p>}
      {open && d && (
        <div className="px-5 pb-5 space-y-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={d.enabled} disabled={busy} onChange={(e) => put({ enabled: e.target.checked }, e.target.checked ? "Tiers switched on" : "Tiers switched off")} />
              <span className="font-semibold text-slate-800">Tiers are on</span>
            </label>
            <span className="text-xs text-slate-500">
              {d.live ? <>Live this cycle ({d.cycle.startLabel} → {d.cycle.endLabel}).</> : <>Starts with the cycle ending <strong>{d.startKey}</strong> — creators see nothing before then.</>}
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">The ladder (total views per cycle)</h3>
              {!editing && <button onClick={startEdit} className="text-xs text-blue-600 hover:underline">Edit tiers</button>}
            </div>
            {!editing ? (
              <ul className="mt-2 grid sm:grid-cols-2 gap-1.5">
                {d.tiers.map((t) => (
                  <li key={t.key} className="flex justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-sm"><span>{t.emoji} <strong>{t.name}</strong> <span className="text-xs text-slate-400">{t.minViews === 0 ? "below the next tier" : `${fmtViews(t.minViews)}+`}</span></span><span className="text-xs text-slate-600">{fmtAdjust(t.adjust)}</span></li>
                ))}
              </ul>
            ) : (
              <div className="mt-2 space-y-2">
                {draft.map((t, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                    <input className="w-12 border rounded px-2 py-1 text-center" value={t.emoji} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, emoji: e.target.value } : x)))} />
                    <input className="w-28 border rounded px-2 py-1" value={t.name} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <label className="text-xs text-slate-500">from <input className="w-28 border rounded px-2 py-1 text-sm" inputMode="numeric" value={t.minViews} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, minViews: e.target.value.replace(/[^\d]/g, "") } : x)))} /> views</label>
                    <label className="text-xs text-slate-500">pay <input className="w-20 border rounded px-2 py-1 text-sm" inputMode="numeric" value={t.adjust} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, adjust: e.target.value.replace(/[^\d-]/g, "") } : x)))} /> $</label>
                    <button className="text-xs text-rose-600" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                ))}
                <div className="flex gap-3 items-center">
                  <button className="text-xs text-blue-600" onClick={() => setDraft([...draft, { key: "", name: "New tier", emoji: "⭐", minViews: "0", adjust: "0" }])}>+ Add a tier</button>
                  <button disabled={busy} className="rounded-lg bg-slate-900 text-white text-xs px-3 py-1.5" onClick={async () => { await put({ tiers: draft.map((t) => ({ key: t.key || undefined, name: t.name, emoji: t.emoji, minViews: Number(t.minViews), adjust: Number(t.adjust) })) }, "Tiers saved"); setEditing(false); }}>Save tiers</button>
                  <button className="text-xs text-slate-500" onClick={() => setEditing(false)}>Cancel</button>
                </div>
                <p className="text-[11px] text-slate-400">The lowest tier must start at 0 views. A negative pay change is taken off the creator’s base rate; changes apply straight away to everyone’s link.</p>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Creators on the ladder ({d.members.length})</h3>
            {d.members.length === 0 ? <p className="text-sm text-slate-400 mt-2">Nobody yet — add creators below.</p> : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-400"><th className="py-1 pr-3">Creator</th><th className="pr-3">Tier</th><th className="pr-3 text-right">Views this cycle</th><th className="pr-3 text-right">To next tier</th><th /></tr></thead>
                  <tbody>
                    {[...d.members].sort((a, b) => b.views - a.views).map((m) => (
                      <tr key={m.id} className="border-t border-slate-100">
                        <td className="py-1.5 pr-3 font-medium text-slate-800">{m.name}</td>
                        <td className="pr-3">{label(m.tier)}</td>
                        <td className="pr-3 text-right tabular-nums">{m.views.toLocaleString("en-US")}</td>
                        <td className="pr-3 text-right text-xs text-slate-500">{m.nextTier ? `${fmtViews(m.toNext)} to ${label(m.nextTier)}` : "top tier"}</td>
                        <td className="text-right"><button className="text-xs text-rose-600 hover:underline" disabled={busy} onClick={() => confirm(`Take ${m.name} off the tiers?`) && put({ remove: [m.id] }, `${m.name} removed from the tiers`)}>Remove</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Add creators</h3>
            <div className="flex gap-2">
              <select className="border rounded-lg px-2 py-1.5 text-sm flex-1 min-w-0" value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">Pick a creator…</option>
                {d.others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <button disabled={!addId || busy} className="rounded-lg bg-slate-900 text-white text-sm px-3 disabled:opacity-40" onClick={async () => { await put({ add: [addId] }, "Creator added to the tiers"); setAddId(""); }}>Add</button>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-blue-600 text-xs">Or paste a list of names (one per line — numbers are ignored)</summary>
              <textarea className="mt-2 w-full border rounded-lg p-2 text-sm h-28" placeholder={"Mia: 84,126\nAriane: 60,616\nJulia Bode"} value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button disabled={busy || !paste.trim()} onClick={findNames} className="mt-1 rounded-lg border border-slate-300 text-sm px-3 py-1 disabled:opacity-40">Find them</button>
              {match && (
                <div className="mt-3 space-y-2 text-sm">
                  {match.matched.length > 0 && <p className="text-emerald-700">✓ {match.matched.map((m) => `${m.input} → ${m.name}`).join(" · ")}</p>}
                  {match.ambiguous.map((a) => (
                    <div key={a.input} className="flex items-center gap-2"><span className="text-amber-700">“{a.input}” could be:</span>
                      <select className="border rounded px-2 py-1 text-sm" value={picked[a.input] ?? ""} onChange={(e) => setPicked({ ...picked, [a.input]: e.target.value })}>
                        <option value="">skip</option>{a.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select></div>
                  ))}
                  {match.missing.length > 0 && <p className="text-rose-600">Not found on the roster: {match.missing.join(", ")}</p>}
                  <button disabled={busy} className="rounded-lg bg-slate-900 text-white text-sm px-3 py-1.5" onClick={addMatched}>Add the matched creators</button>
                </div>
              )}
            </details>
          </div>

          {d.events.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Recent tier changes</h3>
              <ul className="mt-2 space-y-1 text-sm max-h-56 overflow-y-auto">
                {d.events.map((e) => (
                  <li key={e.id} className="text-slate-700">
                    <span className={e.direction === "up" ? "text-emerald-600" : e.direction === "down" ? "text-rose-600" : "text-slate-400"}>{e.direction === "up" ? "▲" : e.direction === "down" ? "▼" : "•"}</span>{" "}
                    <strong>{e.name}</strong> {e.kind === "final" ? `finished ${e.cycleKey} in` : "reached"} {label(e.to)}{e.from && e.from !== e.to ? ` (from ${label(e.from)})` : ""} · {fmtViews(e.views)} views
                    <span className="text-xs text-slate-400"> · {new Date(e.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
