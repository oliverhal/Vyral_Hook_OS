import type { CreatorProgress, ProgressBonusItem } from "@/lib/artie/views";
import ArtieAvatar from "./ArtieAvatar";

const PLATFORM: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook" };

const STATE: Record<ProgressBonusItem["state"], { label: string; cls: string }> = {
  under_review: { label: "Awaiting review", cls: "bg-amber-100 text-amber-800" },
  approved: { label: "Approved", cls: "bg-emerald-100 text-emerald-800" },
  adjusted: { label: "Adjusted after review", cls: "bg-blue-100 text-blue-800" },
  not_approved: { label: "Not approved after review", cls: "bg-slate-200 text-slate-600" },
};

export default function ArtieProgressView({ progress: p }: { progress: CreatorProgress }) {
  const money = (n: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: p.currency, minimumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  const views = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
  const first = p.name.split(" ")[0];
  const threshold = views(p.bonusThreshold);

  return (
    <main className="min-h-screen bg-slate-50 pt-6 sm:pt-10 px-4 sm:px-5 pb-[max(2rem,env(safe-area-inset-bottom))] overflow-x-hidden">
      <div className="max-w-xl mx-auto space-y-4 sm:space-y-5">
        <header className="flex items-center gap-3 sm:gap-4">
          <ArtieAvatar name={p.name} url={p.avatarUrl} size={64} className="ring-2 ring-white shadow-sm" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{p.programme.label} creator progress</p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5 break-words">Hi {first} 👋</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              {p.isPast ? "Past cycle" : "Current cycle"}: <strong className="text-slate-700">{p.cycle.startLabel} → {p.cycle.endLabel}</strong>
            </p>
            {(p.prevKey || p.nextKey || p.backToCurrent) && (
              <p className="text-xs mt-1 flex flex-wrap gap-x-3">
                {p.prevKey && <a href={`?cycle=${p.prevKey}`} className="text-sky-700 font-semibold underline">← Earlier cycle</a>}
                {p.nextKey && <a href={`?cycle=${p.nextKey}`} className="text-sky-700 font-semibold underline">Later cycle →</a>}
                {p.backToCurrent && <a href="?" className="text-sky-700 font-semibold underline">Current cycle</a>}
              </p>
            )}
          </div>
        </header>

        {p.tier && (
          <section className="rounded-2xl overflow-hidden border border-emerald-200 bg-white shadow-sm">
            <div className="p-5 bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-500 text-white">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/80">Your monthly tier</p>
              <p className="text-3xl font-black leading-tight mt-1">{p.tier.current.emoji} {p.tier.current.name}</p>
              <p className="text-sm text-white/90 mt-1">{views(p.tier.views)} views so far this cycle · {p.tier.current.adjustLabel}</p>
            </div>
            <div className="p-5">
              <p className="text-base font-bold text-slate-900 leading-snug">{p.tier.headline}</p>
              <p className="text-sm text-slate-600 mt-1.5">{p.tier.detail}</p>
              {p.tier.next && (
                <div className="mt-3">
                  <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-500" style={{ width: `${Math.max(4, p.tier.pct)}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                    <span>{p.tier.current.emoji} {p.tier.current.name}</span>
                    <span>{p.tier.next.emoji} {p.tier.next.name} · {views(p.tier.next.minViews)}</span>
                  </div>
                </div>
              )}
              <ul className="mt-4 space-y-1.5">
                {[...p.tier.ladder].reverse().map((t) => (
                  <li key={t.key} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${t.state === "current" ? "bg-emerald-50 border border-emerald-200 font-semibold text-emerald-900" : t.state === "reached" ? "text-slate-400" : "text-slate-700"}`}>
                    <span>{t.emoji} {t.name} <span className="text-xs font-normal text-slate-400">· {t.minViews === 0 ? "start" : `${views(t.minViews)}+ views`}</span></span>
                    <span className="text-xs">{t.adjustLabel}{t.state === "current" ? " ← you" : ""}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-400 mt-3">Views from Instagram, TikTok and Facebook all count towards the same total. Your tier pay is added to (or taken from) your base rate once a month, and everyone starts fresh on the 28th.</p>
            </div>
          </section>
        )}
        {p.rank && (
          <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-amber-400 via-orange-400 to-rose-400 shadow-sm">
            <p className="text-2xl font-black leading-tight">
              {p.rank.tier === 10 ? "🏆 You’re in the top 10%" : p.rank.tier === 25 ? "⭐ You’re in the top 25%" : "👍 You’re in the top half"} of {p.programme.label} creators this cycle
            </p>
            <p className="text-sm text-white/90 mt-1.5">Based on the views your videos are getting each day since you started, compared with every active {p.programme.label} creator.</p>
          </section>
        )}
        {p.nudge && (
          <section className="rounded-2xl border border-rose-200 bg-rose-50 p-4 sm:p-5" role="alert">
            <p className="text-lg font-bold text-rose-900 leading-snug">{p.nudge.headline}</p>
            <ul className="mt-2.5 space-y-2 text-sm text-rose-900/90">
              {p.nudge.points.map((pt) => (
                <li key={pt} className="flex gap-2"><span aria-hidden className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" /><span>{pt}</span></li>
              ))}
              {p.nudge.best && (
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" />
                  <a href={p.nudge.best.url} target="_blank" rel="noopener noreferrer" className="underline font-semibold py-0.5">{p.nudge.best.label}</a></li>
              )}
            </ul>
            {p.pace?.startedThisCycle && p.pace.startLabel && <p className="mt-2.5 text-xs text-rose-900/70">Counted from your first post on {p.pace.startLabel}.</p>}
          </section>
        )}
        {p.crossPost.missingOn && (
          <section className="rounded-2xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">
            <strong>{p.crossPost.gap} video{p.crossPost.gap === 1 ? "" : "s"} not cross-posted</strong> — you have {p.crossPost.instagram} on Instagram and {p.crossPost.tiktok} on TikTok. Post {p.crossPost.gap === 1 ? "that one" : "those"} on {p.crossPost.missingOn === "tiktok" ? "TikTok" : "Instagram"} too so both accounts match.
          </section>
        )}
        {p.pace && p.pace.status === "on_track" && (
          <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"><strong>You’re on track</strong> — {p.pace.actual} of {p.pace.expected} video{p.pace.expected === 1 ? "" : "s"} expected so far. Keep it up!</section>
        )}
        {p.pace && p.pace.status === "ahead" && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><strong>You’re ahead of schedule</strong> — {p.pace.actual} videos against {p.pace.expected} expected so far. Great work! 🎉</section>
        )}

        <section className={p.bonusEnabled ? "grid grid-cols-2 gap-2.5 sm:gap-3" : "grid grid-cols-1 gap-2.5 sm:gap-3"}>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Unique videos</p>
            <p className="text-3xl sm:text-4xl font-black text-slate-900 mt-2">{p.countedVideos}</p>
            <p className="text-xs text-slate-400 mt-1">counted this cycle · a video on several platforms counts once</p>
          </div>
          {p.bonusEnabled && <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{threshold}+ view bonuses</p>
            <p className="text-3xl sm:text-4xl font-black text-slate-900 mt-2">{p.bonusCount}</p>
            <p className="text-xs text-slate-400 mt-1">
              {p.bonusCount ? <>Indicative: <strong className="text-slate-600">{money(p.indicativeBonus)}</strong></> : "none yet"}
            </p>
          </div>}
        </section>

        {p.pace && p.pace.expected > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">Posting pace</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                p.pace.status === "behind" ? "bg-rose-100 text-rose-700" : p.pace.status === "on_track" ? "bg-sky-100 text-sky-700" : "bg-emerald-100 text-emerald-700"}`}>
                {p.pace.status === "behind" ? `${Math.abs(p.pace.delta)} behind` : p.pace.status === "on_track" ? "On track" : p.pace.status === "ahead" ? "Ahead of pace" : "Just started"}
              </span>
            </div>
            <div className="mt-3 h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full ${p.pace.status === "behind" ? "bg-rose-400" : p.pace.status === "on_track" ? "bg-sky-400" : "bg-emerald-500"}`}
                style={{ width: `${Math.min(100, Math.round((p.pace.actual / Math.max(1, p.pace.expected)) * 100))}%` }} />
            </div>
            <p className="text-xs text-slate-500 mt-2">
              <strong className="text-slate-700">{p.pace.actual}</strong> of <strong className="text-slate-700">{p.pace.expected}</strong> video{p.pace.expected === 1 ? "" : "s"} expected so far at {p.pace.perDay} a day
              {p.pace.startedThisCycle && p.pace.startLabel && <> — counted from your first post on {p.pace.startLabel}</>}.
            </p>
            <p className="text-sm text-slate-700 mt-2">
              {p.pace.status === "behind" ? `The target is ${p.pace.perDay} video${p.pace.perDay === 1 ? "" : "s"} a day, counted from your first day.`
                : p.pace.status === "just_started" ? "Welcome aboard! Your target starts from your first day." : `The target is ${p.pace.perDay} video${p.pace.perDay === 1 ? "" : "s"} a day.`}
            </p>
          </section>
        )}

        {p.potential && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Potential earnings this cycle</p>
            <p className="text-3xl sm:text-4xl font-black text-slate-900 mt-2 break-words">{money(p.potential.total)}</p>
            <p className="text-xs text-slate-500 mt-2">
              {p.potential.videos} unique video{p.potential.videos === 1 ? "" : "s"} × {money(p.potential.rate)} = {money(p.potential.base)}
              {p.bonusEnabled && p.potential.bonus > 0 && <> + {money(p.potential.bonus)} in bonuses</>}
              {p.tier && p.potential.tier !== 0 && <> {p.potential.tier > 0 ? "+" : "−"} {money(Math.abs(p.potential.tier))} {p.tier.current.name} tier ({p.tier.current.adjustLabel})</>}
            </p>
          </section>
        )}

        {p.bonusEnabled && <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-sm font-bold text-slate-900">Videos that reached {threshold} views</h2>
          {p.bonusItems.length === 0 ? (
            <p className="text-sm text-slate-400 mt-3">No videos have reached {threshold} views in this cycle yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {p.bonusItems.map((b) => (
                <li key={b.url} className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-3">
                  <div className="min-w-0">
                    <a href={b.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-blue-600 hover:underline inline-block py-1">
                      {PLATFORM[b.platform] ?? b.platform} video · {views(b.views)} views
                    </a>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Posted {new Date(b.publishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                    </p>
                  </div>
                  <div className="sm:text-right flex-shrink-0 flex sm:block items-center gap-2 flex-wrap">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE[b.state].cls}`}>{STATE[b.state].label}</span>
                    <p className="text-sm font-bold text-slate-800 sm:mt-1">
                      {b.state === "not_approved" ? "—" : money(b.amount)}
                    </p>
                    {b.previouslyShown != null && (
                      <p className="text-xs text-slate-400">previously shown {money(b.previouslyShown)}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>}

        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs leading-relaxed text-amber-900 space-y-2">
          <p><strong>These figures are indicative, not a payment promise.</strong> They show what you could earn this cycle so far from your videos and your per-video rate. Final numbers are checked and approved by the team at the end of the cycle.</p>
          {p.bonusEnabled && <p>Bonuses apply to eligible <strong>unique</strong> videos. If the same video is posted on both Instagram and Facebook, the views can overlap, so the final total may change after review.</p>}
        </section>

        <p className="text-center text-xs text-slate-400 pt-2">This is your private link — please don&apos;t share it.</p>
      </div>
    </main>
  );
}
