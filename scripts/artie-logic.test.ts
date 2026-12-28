import { standingFor, validateTiers, parseTiers, DEFAULT_TIERS, fmtAdjust, tierMessage, matchNames } from "../src/lib/artie/tiers";
import { cycleFor, shiftCycle, cycleByKey, inCycle, zonedMidnight, removalGraceEnd, parseCuts, ARTIE_TZ } from "../src/lib/artie/cycle";
import { matchCrossPosts } from "../src/lib/artie/match";
import { parseCsv, parseRoster, sheetExportUrl, extractHandle, parseRate, resolveFacebookShares, FB_SHARE_PREFIX, parseStartDate } from "../src/lib/artie/payrollSheet";
import { paceFor } from "../src/lib/artie/pace";
import { rankTier, viewsPerDay, MIN_RANK_POOL } from "../src/lib/artie/rank";
import { goalFor } from "../src/lib/artie/goal";
import { nudgeFacts, creatorNudge, nudgeMessage } from "../src/lib/artie/nudge";
import { summariseProgramme, publicView, type OverviewLike } from "../src/lib/artie/summary";
import { secretMatches, bearerFrom } from "../src/lib/artie/trackerAuth";
import { EUR_TO_USD, PROGRAMMES, isProgramme } from "../src/lib/artie/programme";
import { rampFor, rollingFor, isHandled, trackingOverride, campaignBenchmark, median, type RampSettings } from "../src/lib/artie/ramp";
import { isArtieReviewer, isArtieOnly } from "../src/lib/artieAccess";
import { STUDIO_APPS, studioApp, appKey } from "../src/lib/appStudio";
import { needsLinkCheck, SIMILAR_VIEWS_RATIO, countVideos, detectCandidates, type CountPost } from "../src/lib/artie/bonus";

let failed = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "ok  " : "FAIL", m); if (!c) failed++; };
const iso = (d: Date) => d.toISOString();

// ── cycle ──────────────────────────────────────────────────────────────────
// Nov 2026: London is on GMT (UTC+0) → 28 Nov 23:59 London == 23:59Z.
const lastMoment = new Date("2026-11-28T23:59:00Z");
const firstMoment = new Date("2026-11-29T00:00:00Z");
ok(cycleFor(lastMoment).key === "2026-11", "28 Nov 23:59 belongs to the cycle closing in Nov");
ok(cycleFor(firstMoment).key === "2026-12", "29 Nov 00:00 belongs to the next cycle");
const nov = cycleFor(lastMoment);
ok(iso(nov.start) === "2026-10-29T00:00:00.000Z" && iso(nov.end) === "2026-11-29T00:00:00.000Z", "Nov cycle spans 29 Oct 00:00 → 29 Nov 00:00 (excl.)");
ok(nov.startLabel === "29 Oct" && nov.endLabel === "28 Nov", "labels read 29 Oct → 28 Nov");
// BST: 28 Jul 23:59 London == 22:59Z; 29 Jul 00:00 London == 23:00Z on the 28th.
ok(cycleFor(new Date("2026-07-28T22:59:00Z")).key === "2026-07", "BST: 28 Jul 23:59 London still closing cycle");
ok(cycleFor(new Date("2026-07-28T23:00:00Z")).key === "2026-08", "BST: 29 Jul 00:00 London starts next cycle");
// February (non-leap): cutoff is end of 28 Feb.
ok(cycleFor(new Date("2027-02-28T23:59:00Z")).key === "2027-02", "Feb 28 23:59 is the closing cycle");
ok(cycleFor(new Date("2027-03-01T00:00:00Z")).key === "2027-03", "1 Mar starts the next cycle (no 29 Feb)");
const mar = cycleByKey("2027-03")!;
ok(iso(mar.start) === "2027-03-01T00:00:00.000Z" && mar.startLabel === "1 Mar", "Mar cycle starts 1 Mar after a 28-day Feb");
// Leap year.
ok(cycleFor(new Date("2028-02-28T23:59:00Z")).key === "2028-02" && cycleFor(new Date("2028-02-29T00:00:00Z")).key === "2028-03", "leap Feb: 29 Feb opens the next cycle");
// Year rollover + shifting.
ok(cycleFor(new Date("2026-12-29T00:00:00Z")).key === "2027-01", "29 Dec rolls into the Jan cycle");
ok(shiftCycle(cycleByKey("2027-01")!, -1).key === "2026-12" && shiftCycle(cycleByKey("2026-12")!, 1).key === "2027-01", "shiftCycle crosses year boundaries");
ok(cycleByKey("2026-13") === null && cycleByKey("nope") === null, "cycleByKey rejects bad keys");
ok(inCycle(lastMoment, nov) && !inCycle(firstMoment, nov), "inCycle boundary is [start, end)");
ok(iso(zonedMidnight(2026, 6, 29)) === "2026-07-28T23:00:00.000Z", "London midnight in BST is 23:00Z the day before");

// ── match ──────────────────────────────────────────────────────────────────
const H = 3600e3, t0 = Date.parse("2026-11-05T10:00:00Z");
const ig = { id: "ig1", platform: "instagram", publishedAt: t0, durationSeconds: 21, caption: "Learning piano with Artie #piano" };
const tt = { id: "tt1", platform: "tiktok", publishedAt: t0 + 2 * H, durationSeconds: 21.4, caption: "Learning piano with Artie #piano #fyp" };
const fb = { id: "fb1", platform: "facebook", publishedAt: t0 + 1 * H, durationSeconds: 20.9, caption: null };
const other = { id: "tt2", platform: "tiktok", publishedAt: t0 + 3 * H, durationSeconds: 45, caption: "totally different" };
const m = matchCrossPosts([ig, tt, fb, other]);
ok(m.some((x) => x.postId === "tt1" && x.igId === "ig1"), "TikTok with same runtime + close time matches the IG post");
ok(m.some((x) => x.postId === "fb1" && x.igId === "ig1"), "FB with same runtime matches even with no caption");
ok(!m.some((x) => x.postId === "tt2"), "different runtime does not match");
ok(matchCrossPosts([ig, { ...tt, publishedAt: t0 + 3 * 24 * H }]).length === 0, "posted 3 days apart is not a cross-post");
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null, publishedAt: t0 + 8 * H, caption: "unrelated words here" }]).length === 0, "no runtime + dissimilar captions + 8h apart: no match");
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null }]).length === 1, "no runtime but matching captions: match");
// Template captions: identical caption on a different video 5h later must NOT be treated as a cross-post.
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null, publishedAt: t0 + 8 * H, caption: ig.caption }]).length === 0, "same template caption but 8h apart: not a cross-post (beyond the 6h leftover window)");
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null, publishedAt: t0 + 5 * H, caption: ig.caption }]).length === 1, "5h apart, both otherwise unmatched: paired in the leftover pass");
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null, publishedAt: t0 + 10 * 60000, caption: "Learning piano with Artie" }]).length === 1, "posted 10 min apart with overlapping caption: match");
ok(matchCrossPosts([{ ...ig, durationSeconds: null }, { ...tt, durationSeconds: null, publishedAt: t0 + 90 * 60000, caption: "Learning piano" }]).length === 1, "90 min apart with a weak caption match: still paired, because both are otherwise unmatched leftovers");
const twoTT = matchCrossPosts([ig, tt, { ...tt, id: "tt3", publishedAt: t0 + 20 * H }]);
ok(twoTT.filter((x) => x.igId === "ig1").length === 1, "one IG post takes at most one TikTok match");


// ── leftover pass ───────────────────────────────────────────────────────────
const L = (id: string, platform: string, mins: number, cap: string | null, dur: number | null = null) => ({ id, platform, publishedAt: t0 + mins * 60000, durationSeconds: dur, caption: cap });
const lo = matchCrossPosts([L("i1", "instagram", 0, "alpha beta gamma"), L("t1", "tiktok", 25, "completely different words")]);
ok(lo.length === 1 && lo[0].igId === "i1", "leftover pass: different captions 25 min apart but both unmatched → paired");
ok(matchCrossPosts([L("i1", "instagram", 0, "alpha beta gamma"), L("t1", "tiktok", 7 * 60, "completely different words")]).length === 0, "leftover pass: 7h apart → not paired");
ok(matchCrossPosts([L("i1", "instagram", 0, "alpha", 20), L("t1", "tiktok", 25, "other", 45)]).length === 0, "leftover pass: runtimes known and different → not paired");
const best = matchCrossPosts([L("i1", "instagram", 0, "aa bb"), L("i2", "instagram", 60, "cc dd"), L("t1", "tiktok", 50, "zz yy")]);
ok(best.length === 1 && best[0].igId === "i2", "leftover pass: pairs with the nearest-in-time IG post");
const strictFirst = matchCrossPosts([L("i1", "instagram", 0, "same caption text"), L("i2", "instagram", 30, "other words here"), L("t1", "tiktok", 1, "same caption text"), L("t2", "tiktok", 31, "unrelated zzz")]);
ok(strictFirst.find((m) => m.postId === "t1")!.igId === "i1" && strictFirst.find((m) => m.postId === "t2")!.igId === "i2", "strict matches win first; leftovers then pair with what's left");

// ── payroll sheet ──────────────────────────────────────────────────────────
const csv = [
  "Artie creator payroll,,,,,",
  "Creator Name,Email,Rate per video,Instagram,TikTok,Facebook",
  '"Smith, Jo",jo@x.com,$12.50,@jo.piano,https://www.tiktok.com/@jopiano?lang=en,https://facebook.com/profile.php?id=1000123',
  'Maria Lopez,,"€ 15",https://instagram.com/maria.l/,N/A,',
  'No Handles,,10,n/a,none,',
  ',,10,@ghost,,',
  '"Multi\nLine Name",ml@x.com,9,@ml,@ml_tt,',
  "Maria Lopez,,15,@maria2,,",
  ",,,,,",
].join("\n");
const rows = parseCsv(csv);
ok(rows[2][0] === "Smith, Jo", "CSV: quoted comma stays in one cell");
ok(rows.some((r) => r[0] === "Multi\nLine Name"), "CSV: quoted newline stays in one cell");
const ro = parseRoster(rows);
ok(!ro.error && ro.columns.instagram === "Instagram" && ro.columns.rate === "Rate per video", "roster: header row found below a title row, columns detected");
const jo = ro.creators.find((c) => c.name === "Smith, Jo")!;
ok(jo.sheetKey === "jo@x.com" && jo.ratePerVideo === 12.5, "roster: email becomes the stable key, $12.50 parsed");
ok(jo.instagram === "jo.piano" && jo.tiktok === "jopiano" && jo.facebook === "1000123", "roster: @handle, TikTok URL and FB profile.php?id= all normalised");
const maria = ro.creators.find((c) => c.name === "Maria Lopez")!;
ok(maria.instagram === "maria.l" && maria.tiktok === null && maria.facebook === null && maria.ratePerVideo === 15, "roster: IG URL parsed, N/A and blank become null, '€ 15' parsed");
ok(ro.unmapped.some((u) => /No Instagram/.test(u.reason)), "roster: row with no usable handle is listed as unmapped, not dropped");
ok(ro.unmapped.some((u) => u.reason === "No creator name"), "roster: row with no name is listed as unmapped");
ok(ro.unmapped.some((u) => /Duplicate/.test(u.reason)), "roster: duplicate creator is listed as unmapped");
ok(ro.creators.length === 3, "roster: three real creators (Jo, Maria, Multi-line)");
ok(parseRoster(parseCsv("a,b\n1,2")).error != null, "roster: no recognisable header gives a clear error");
ok(sheetExportUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=42")?.endsWith("export?format=csv&gid=42") === true, "sheet URL: keeps the tab gid");
ok(sheetExportUrl("nonsense") === null, "sheet URL: rejects non-sheet input");
ok(extractHandle("@Foo_Bar", "instagram") === "foo_bar" && extractHandle("don't have one", "tiktok") === null, "handles: lower-cased, 'don't have' ignored");
ok(parseRate("n/a") === null && parseRate("1,250.50 USD") === 1250.5, "rate: n/a is null, thousands separators handled");

// ── the real payroll sheet's layout (multi-programme, with sensitive columns) ─
const real = [
  " Creator ID,Creator Full Name,Client Name,Tiktok,Instagram,Facebook,Email,Password,Status,Monthly Rate ($),Per-Video Rate ($) (Tiktok only),Payment Details,Notes",
  "C-001,Kira Piano,Artie,https://www.tiktok.com/@kirapiano,https://www.instagram.com/kira.piano,https://www.facebook.com/profile.php?id=9001,kira@x.com,hunter2,Active,€500,8.33,IBAN DE00 SECRET,secret note",
  "C-002,Blank Status,Artie,https://www.tiktok.com/@blank,https://www.instagram.com/blank.ig,,b@x.com,pw2,,€500,8.33,acct 999,",
  "C-003,Fired Person,Artie,https://www.tiktok.com/@fired,https://www.instagram.com/fired.ig,,f@x.com,pw3,Fired,€500,8.33,acct 111,",
  "C-004,Ecosia Creator,Ecosia,https://www.tiktok.com/@eco,https://www.instagram.com/eco.ig,,e@x.com,pw4,Active,€500,8.33,acct 222,",
  "C-005,No Handles Artie,Artie,N/A,none,,n@x.com,pw5,Active,€500,8.33,PAYPAL SECRET,",
  "C-006,artie lower,artie,https://www.tiktok.com/@lowercase,,,l@x.com,pw6,Active,€800,13.33,acct 333,",
].join("\n");
const rr = parseRoster(parseCsv(real), { client: "Artie" });
ok(!rr.error && rr.columns.name === "Creator Full Name" && rr.columns.id === "Creator ID", "real sheet: name is 'Creator Full Name', not 'Creator ID' (leading space in header tolerated)");
ok(rr.columns.rate === "Per-Video Rate ($) (Tiktok only)", "real sheet: reads the per-video rate, not the monthly retainer");
ok(rr.creators.map((c) => c.name).sort().join("|") === "Blank Status|Kira Piano|artie lower", "real sheet: Artie only, case-insensitive; Fired and other programmes excluded; blank status kept");
ok(rr.skipped.otherClient === 1 && rr.skipped.inactive === 1, "real sheet: counts what it skipped (1 other programme, 1 fired)");
ok(rr.creators.find((c) => c.name === "Kira Piano")!.sheetKey === "id:C-001" && rr.creators.find((c) => c.name === "Kira Piano")!.ratePerVideo === 8.33, "real sheet: Creator ID is the stable key; per-video rate 8.33");
ok(rr.creators.find((c) => c.name === "Kira Piano")!.facebook === "9001", "real sheet: Facebook profile.php?id= becomes the page id");
ok(rr.unmapped.length === 1 && rr.unmapped[0].label === "No Handles Artie", "real sheet: unusable row is listed by name only");
const blob = JSON.stringify(rr);
ok(!/hunter2|pw\d|SECRET|acct \d+|IBAN|PAYPAL/i.test(blob), "real sheet: no passwords, bank/payment details or notes appear anywhere in the parsed result");
ok(parseRoster(parseCsv(real), { client: "Nope" }).creators.length === 0, "client filter with no matches imports nobody (and doesn't fall back to everyone)");
ok(parseRoster(parseCsv(real), {}).creators.length === 4, "blank client filter imports every non-fired row with a handle (4)");
ok(parseRoster(parseCsv("Creator Name,Instagram\nA,@a"), { client: "Artie" }).error?.includes("Client Name") === true, "a client filter on a sheet with no client column errors instead of importing everyone");
const monthlyOnly = parseRoster(parseCsv("Creator Name,Instagram,Monthly Rate\nA,@a,€500"));
ok(monthlyOnly.creators[0].ratePerVideo === null && monthlyOnly.columns.rate === null, "a monthly-only sheet leaves the per-video rate empty rather than mislabelling it");

// ── Facebook links ──────────────────────────────────────────────────────────
ok(extractHandle("https://www.facebook.com/people/Heidi-Plays/61596075565168/", "facebook") === "61596075565168", "FB /people/Name/<id> → the numeric page id");
ok(extractHandle("https://www.facebook.com/people/Dustin-Keys/pfbid0Yr51EFHwahAv8Q4heiob1o6GjcMGuptt4eFJs9vcmQ8BNLU7FtNKCaqtXjmVxasMl/", "facebook") === "dustin-keys", "FB /people/Name/<pfbid> → the page name (no numeric id available)");
ok(extractHandle("https://www.facebook.com/pages/Some-Page/1234567890/", "facebook") === "1234567890", "FB /pages/Name/<id> → id");
ok(extractHandle("https://www.facebook.com/share/1Ap2H8DK95/?mibextid=x", "facebook")?.startsWith(FB_SHARE_PREFIX) === true, "FB share link is flagged for resolution, not read as the page 'share'");
ok(extractHandle("https://www.facebook.com/profile.php?id=9001", "facebook") === "9001" && extractHandle("https://www.facebook.com/andrealearnspiano", "facebook") === "andrealearnspiano", "FB profile.php?id= and plain page URLs still work");
const shareRows = [{ sheetKey: "a", name: "A", ratePerVideo: null, rateSource: null, instagram: null, tiktok: null, facebook: `${FB_SHARE_PREFIX}https://www.facebook.com/share/abc/` }, { sheetKey: "b", name: "B", ratePerVideo: null, rateSource: null, instagram: null, tiktok: null, facebook: `${FB_SHARE_PREFIX}https://www.facebook.com/share/zzz/` }, { sheetKey: "c", name: "C", ratePerVideo: null, rateSource: null, instagram: null, tiktok: null, facebook: "kept" }] as any;
(async () => {
  await resolveFacebookShares(shareRows, (async (u: string) => { if (String(u).includes("zzz")) throw new Error("blocked"); return { url: "https://www.facebook.com/people/Geraldpiano/61576486175052/?mibextid=x" } as any; }) as any);
  ok(shareRows[0].facebook === "61576486175052", "share link followed → the page id from where it lands");
  ok(shareRows[1].facebook === null, "a share link that can't be followed becomes null, not a wrong handle");
  ok(shareRows[2].facebook === "kept", "non-share values are untouched");
})();

// ── per-video rates (sheet vs derived) ──────────────────────────────────────
const derived = parseRoster(parseCsv("Creator Full Name,Instagram,Monthly Rate ($),Expected Videos / Cyclen on tiktok,Per-Video Rate ($) (Tiktok only)\nA,@a,€500,60,\nB,@b,€500,60,8.33\nC,@c,€500,,\nD,@d,,,"));
const rateOf = (n: string) => derived.creators.find((c) => c.name === n)!;
ok(rateOf("A").ratePerVideo === 8.33 && rateOf("A").rateSource === "derived", "blank per-video rate falls back to monthly ÷ expected videos (€500 ÷ 60 = 8.33)");
ok(rateOf("B").ratePerVideo === 8.33 && rateOf("B").rateSource === "sheet", "a per-video rate on the sheet is used as-is");
ok(rateOf("C").ratePerVideo === null && rateOf("D").ratePerVideo === null, "no expected videos, or no rate at all → no rate (never guessed)");

// ── removed creators stay until the cycle closes ────────────────────────────
ok(removalGraceEnd(new Date("2026-11-10T12:00:00Z")).toISOString() === "2026-12-01T00:00:00.000Z", "removed mid-cycle (10 Nov): stays until the cycle closes (28 Nov) + 2 days = 1 Dec");
ok(removalGraceEnd(new Date("2026-11-30T09:00:00Z")).toISOString() === "2026-12-01T00:00:00.000Z", "removed 1 day after the cycle closed: still belongs to that cycle → gone 1 Dec");
ok(removalGraceEnd(new Date("2026-12-05T09:00:00Z")).toISOString() === "2026-12-31T00:00:00.000Z", "removed early in a new cycle: stays through that cycle + 2 days");
ok(removalGraceEnd(new Date("2026-11-28T23:30:00Z")).toISOString() === "2026-12-01T00:00:00.000Z", "removed on the last day of a cycle: that cycle's grace");

// ── start dates ─────────────────────────────────────────────────────────────
const NOW = new Date("2026-11-17T15:30:00Z");
const sd = (v: string) => parseStartDate(v, NOW)?.toISOString() ?? null;
ok(sd("Nov 11") === "2026-11-11T00:00:00.000Z", "start date 'Nov 11' → 11 Nov this year (London midnight)");
ok(sd("Aug16") === "2026-08-15T23:00:00.000Z", "'Aug16' (no space) → 16 Aug, London summer time");
ok(sd("9 Oct") === "2026-10-08T23:00:00.000Z", "'9 Oct' (day first) → 9 Oct");
ok(sd("Dec 5") === "2025-12-05T00:00:00.000Z", "'Dec 5' is in the future, so it means last year");
ok(sd("Nov 20") === "2026-11-20T00:00:00.000Z", "a start a few days ahead (within a week) keeps this year");
ok(sd("Nov 11, 2025") === "2025-11-11T00:00:00.000Z" && sd("2025-03-04") === "2025-03-04T00:00:00.000Z", "explicit years are used as written");
ok(sd("soon") === null && sd("") === null && sd("31/12/2025") === null, "unreadable or ambiguous values → null, never a guess");
const sheetWithStart = parseRoster(parseCsv("Creator Full Name,Instagram,Start Date (when they joined slack)\nA,@a,Nov 11\nB,@b,"), { now: NOW });
ok(sheetWithStart.creators[0].startDate?.toISOString() === "2026-11-11T00:00:00.000Z" && sheetWithStart.creators[1].startDate === null, "roster reads the start-date column; blank stays null");

// ── statuses that mean "gone": the sheet now says Offboarded ───────────────
const stat = parseRoster(parseCsv("Creator Full Name,Client Name,Instagram,Status\nA,Pazi,@a,Active\nB,Pazi,@b,Offboarded\nC,Pazi,@c,Fired\nD,Pazi,@d,\nE,Pazi,@e,offboarding\nF,Pazi,@f,Removed"), { client: "Pazi", now: NOW });
ok(stat.creators.map((c) => c.name).join() === "A,D" && stat.skipped.inactive === 4, "Active and blank-status creators are imported; Offboarded / Fired / Removed are skipped");

// ── pace (2 a day, from their own start date) ───────────────────────────────
const cyc2 = cycleFor(NOW); // 29 Oct → 28 Nov
const pc = (counted: number, startDate: string | null, now = new Date("2026-11-17T12:00:00Z"), cycle = cyc2) => paceFor({ counted, cycle, firstPostAt: new Date(startDate ?? cycle.start), now, perDay: 2 });
ok(pc(40, null).expected === 39 && pc(40, null).status === "ahead" && pc(40, null).delta === 1, "full-cycle creator, 19.5 days in: 39 expected; 40 posted → ahead");
ok(pc(36, null).status === "on_track" && pc(30, null).status === "behind" && pc(30, null).delta === -9, "36/39 is on track (within 10%); 30/39 is 9 behind");
const newbie = pc(12, "2026-11-11T00:00:00Z");
ok(newbie.expected === 13 && newbie.startedThisCycle && newbie.status === "on_track", "joined 11 Nov: only 6.5 days counted → 13 expected, not 39");
ok(pc(12, "2026-09-20T00:00:00Z").expected === 39 && !pc(12, "2026-09-20T00:00:00Z").startedThisCycle, "started before the cycle: measured from the cycle start");
ok(pc(0, "2026-11-20T00:00:00Z").status === "not_started" && pc(0, "2026-11-20T00:00:00Z").expected === 0, "start date in the future: no expectation yet");
ok(pc(1, "2026-11-17T08:00:00Z").status === "just_started", "under a day in: just started, not judged");
const closed = pc(60, null, new Date("2026-11-17T12:00:00Z"), shiftCycle(cyc2, -1));
ok(closed.expected === 60 && closed.status === "ahead", "a closed cycle expects the full 30 days × 2 = 60");

ok(paceFor({ counted: 0, cycle: cyc2, firstPostAt: null, now: new Date("2026-11-17T12:00:00Z"), perDay: 2 }).status === "not_started", "no post yet: the clock hasn't started — never 'behind'");
ok(paceFor({ counted: 0, cycle: cyc2, firstPostAt: null, now: new Date("2026-11-17T12:00:00Z"), perDay: 2 }).fullTarget === 0, "…and nothing is owed");
ok(creatorNudge({ pace: paceFor({ counted: 0, cycle: cyc2, firstPostAt: null, now: new Date("2026-11-17T12:00:00Z"), perDay: 2 }), rate: 8, currency: "USD", bonusAmount: 50, threshold: 100000, cycleEndLabel: "28 Nov" }) === null, "a creator who hasn't posted yet isn't nudged");

// ── catch-up maths (what a creator is told when behind) ─────────────────────
const behindPace = pc(30, null); // 19.5 days into a 31-day cycle
ok(behindPace.fullTarget === 62 && behindPace.remaining === 32 && behindPace.daysLeft === 11.5 && behindPace.neededPerDay === 2.8, "behind by 9: 32 more needed over 11.5 days = 2.8 a day to finish on target (62)");
const lateJoiner = pc(2, "2026-11-11T00:00:00Z");
ok(lateJoiner.fullTarget === 36 && lateJoiner.remaining === 34 && lateJoiner.neededPerDay === 3, "joined 11 Nov: whole-cycle target is 18 days × 2 = 36, not 62");
ok(pc(70, null).remaining === 0 && pc(70, null).neededPerDay === 0, "already past the full target: nothing more needed");
ok(closed.daysLeft === 0 && closed.neededPerDay === closed.remaining, "a closed cycle has no days left to catch up");

// ── "top X% of creators" ────────────────────────────────────────────────────
const pool = (n: number, mk: (i: number) => { totalViews: number; activeDays: number }) => Array.from({ length: n }, (_, i) => ({ id: "c" + i, ...mk(i) }));
const tenFull = pool(20, (i) => ({ totalViews: (20 - i) * 1000, activeDays: 20 })); // c0 best … c19 worst
ok(rankTier(tenFull, "c0") === 10 && rankTier(tenFull, "c1") === 10, "20 creators: ranks 1–2 are the top 10%");
ok(rankTier(tenFull, "c2") === 25 && rankTier(tenFull, "c4") === 25, "ranks 3–5 are the top 25%");
ok(rankTier(tenFull, "c5") === 50 && rankTier(tenFull, "c9") === 50, "ranks 6–10 are the top half");
ok(rankTier(tenFull, "c10") === null && rankTier(tenFull, "c19") === null, "below the middle: nothing is shown (only positive tiers)");
ok(rankTier(pool(MIN_RANK_POOL - 1, (i) => ({ totalViews: 1000 * (i + 1), activeDays: 20 })), "c8") === null, "a pool under the minimum is never ranked");
const withNewbie = [...tenFull, { id: "new", totalViews: 999999, activeDays: 3 }];
ok(rankTier(withNewbie, "new") === null && rankTier(withNewbie, "c0") === 10, "someone with under 7 days of activity isn't ranked, and doesn't distort the others");
const normalised = [...pool(12, (i) => ({ totalViews: 10000, activeDays: 20 })), { id: "late", totalViews: 4000, activeDays: 8 }];
ok(rankTier(normalised, "late") === 10, "views are per active day: 4,000 views in 8 days (500/day) beats 10,000 over 20 days (500/day, tie) — shares the better rank");
ok(viewsPerDay(700, 2) === 100 && viewsPerDay(700, 14) === 50, "under 7 days is floored at 7 so a hot first day can't dominate");
const ties = pool(10, () => ({ totalViews: 5000, activeDays: 10 }));
ok(rankTier(ties, "c3") === 10, "a full tie: everyone shares rank 1");

// ── nudges for creators who are behind ──────────────────────────────────────
const behindIn = (actual: number, rate: number | null, over: Partial<{ best: any }> = {}) => ({
  pace: paceFor({ counted: actual, cycle: cyc2, firstPostAt: cyc2.start, now: new Date("2026-11-17T12:00:00Z"), perDay: 2 }),
  rate, currency: "USD", bonusAmount: 50, threshold: 100000, cycleEndLabel: "28 Nov", ...over,
});
const nz = creatorNudge(behindIn(30, 8.33))!;
ok(!!nz && nz.points[0].includes("30 videos") && nz.points[0].includes("39") && nz.points[0].includes("9 behind"), "behind creator: told how many videos they have vs need, and how far behind");
ok(nz.missed === 74.97 && nz.points[1].includes("$74.97"), "money they haven't earned yet = 9 videos × $8.33 = $74.97");
// Catching up fully here needs 2.8/day, which is faster than the agreed 2/day — we never ask for that.
ok(nz.capped === true && nz.available === 266.56 && nz.points[2].includes("usual 2 a day") && nz.points[2].includes("$266.56") && !nz.points.join(" ").includes("2.8"), "capped: told to keep their usual pace, never a faster catch-up rate");
ok(nz.points.some((x) => x.includes("$50") && x.includes("100K")), "reminds them a 100K video earns the bonus");
const notCappedPace = { status: "behind", actual: 10, expected: 12, delta: -2, remaining: 5, daysLeft: 10, neededPerDay: 0.5, perDay: 2 };
const notCapped = creatorNudge({ pace: notCappedPace, rate: 8.33, currency: "USD", bonusAmount: 50, threshold: 100000, cycleEndLabel: "28 Nov" })!;
ok(notCapped.capped === false && notCapped.points.some((x) => x.includes("0.5 a day") && x.includes("finish on target")), "when the catch-up rate is under the agreed pace, it's still shown as normal");
const cappedPace = { status: "behind", actual: 10, expected: 12, delta: -2, remaining: 40, daysLeft: 5, neededPerDay: 8, perDay: 2 };
const cappedHard = creatorNudge({ pace: cappedPace, rate: 8.33, currency: "USD", bonusAmount: 50, threshold: 100000, cycleEndLabel: "28 Nov" })!;
ok(cappedHard.capped === true && cappedHard.points.some((x) => x.includes("usual 2 a day")) && !cappedHard.points.join(" ").includes("8 a day"), "far behind: never told to post 8 a day — only the usual 2");
ok(creatorNudge(behindIn(10, 8.33))!.headline.includes("missing out"), "far behind (<50%): the strongest headline");
ok(creatorNudge(behindIn(33, 8.33))!.headline.includes("close"), "close (≥75%): an encouraging headline, not a scolding one");
const noRate = creatorNudge(behindIn(30, null))!;
ok(noRate.missed === null && noRate.available === null && !noRate.points.some((x) => x.includes("$") && !x.includes("bonus")), "no rate on the sheet: no money figures are invented");
ok(creatorNudge(behindIn(45, 8.33)) === null && creatorNudge(behindIn(39, 8.33)) === null, "creators who are on track or ahead get no nudge");
ok(nudgeFacts({ ...behindIn(30, 8.33), pace: { ...behindIn(30, 8.33).pace, daysLeft: 3 } })!.urgent === true, "inside the last 5 days it's flagged as the final stretch");
const withBest = creatorNudge(behindIn(30, 8.33, { best: { views: 458000, platform: "instagram", url: "https://x/y" } }))!;
ok(!!(withBest.best?.label.includes("458K") && withBest.best.url === "https://x/y"), "their own best video is called out as inspiration");
const msg = nudgeMessage({ ...behindIn(30, 8.33), firstName: "Alex", link: "https://link/abc" })!;
ok(msg.startsWith("Hi Alex!") && msg.includes("https://link/abc") && msg.includes("$74.97") && msg.includes("30 videos"), "copy-paste message: personal, with their numbers and their link");
ok(nudgeMessage({ ...behindIn(45, 8.33), firstName: "Alex", link: "l" }) === null, "no message for someone who isn't behind");

// ── counting + bonuses ─────────────────────────────────────────────────────
const P = (id: string, platform: string, views: number, igMatchId: string | null = null, countDecision: string | null = null): CountPost =>
  ({ id, platform, views, igMatchId, countDecision });
const ctx = { threshold: 100000, hasFacebookAccount: true, facebookLinked: null as boolean | null };

let posts = [P("ig1", "instagram", 120000), P("tt1", "tiktok", 90000, "ig1"), P("fb1", "facebook", 130000, "ig1")];
let c = countVideos(posts);
ok(c.counted === 1 && !c.discrepancy && c.needsReview.length === 0, "same video on 3 platforms counts once, no discrepancy");
let cand = detectCandidates(posts, ctx);
ok(cand.length === 1 && cand[0].primaryPostId === "ig1" && cand[0].flags.includes("similar_views_ig_fb"), "IG 120K + FB 130K (similar views): ONE candidate, flagged to investigate");
ok(cand[0].qualifiesOn.slice().sort().join() === "facebook,instagram" && needsLinkCheck(cand[0].flags), "…qualifying on both, and counted as needing a look");

posts = [P("ig1", "instagram", 50000), P("ig2", "instagram", 40000), P("tt9", "tiktok", 20000)];
c = countVideos(posts, "instagram");
ok(c.counted === 2 && c.needsReview.length === 1 && c.needsReview[0].id === "tt9", "instagram mode: TikTok-only post is NOT counted and lands in needs-review");
ok(c.discrepancy, "IG 2 vs TikTok 1 raises the internal discrepancy flag");
ok(countVideos([P("ig1", "instagram", 1), P("tt9", "tiktok", 1, null, "count")], "instagram").counted === 2, "reviewer 'count' decision includes the TikTok-only post");
ok(countVideos([P("ig1", "instagram", 1), P("tt9", "tiktok", 1, null, "ignore")], "instagram").needsReview.length === 0, "reviewer 'ignore' clears it from needs-review");
cand = detectCandidates([P("tt9", "tiktok", 150000)], ctx);
ok(cand.length === 1 && cand[0].flags.includes("tiktok_only") && cand[0].flags.includes("no_ig_counterpart"), "TikTok-only 150K is a flagged candidate, not silently dropped or paid");
ok(detectCandidates([P("ig1", "instagram", 99999)], ctx).length === 0, "99,999 views is below threshold");
ok(detectCandidates([P("ig1", "instagram", 100000)], ctx).length === 1, "exactly 100,000 qualifies");

const noFb = detectCandidates([P("ig1", "instagram", 200000)], { threshold: 100000, hasFacebookAccount: false, facebookLinked: null });
ok(noFb.length === 1 && noFb[0].flags.length === 0, "creator with no Facebook: no FB assumptions, no flags");
const unlinked = detectCandidates([P("ig1", "instagram", 200000)], { threshold: 100000, hasFacebookAccount: true, facebookLinked: false });
ok(!unlinked[0].flags.includes("ig_views_may_include_fb"), "FB known to be unlinked: IG views not flagged as possibly shared");
const unknown = detectCandidates([P("ig1", "instagram", 200000)], ctx);
ok(unknown[0].flags.includes("ig_views_may_include_fb") && unknown[0].flags.includes("fb_linkage_unknown"), "FB present, linkage unknown: flagged for the reviewer");

// ── unique-video count mode (default) ──────────────────────────────────────
const tiktokOnly = Array.from({ length: 31 }, (_, i) => P("t" + i, "tiktok", 1000 + i));
ok(countVideos(tiktokOnly).counted === 31 && countVideos(tiktokOnly).needsReview.length === 0, "unique mode: a creator with 31 TikToks and no Instagram counts 31 (not 0)");
ok(countVideos(tiktokOnly, "instagram").counted === 0, "instagram mode: the same creator counts 0");
// unique mode = the busier of Instagram and TikTok (Facebook never counts towards it)
const mixed = [P("ig1", "instagram", 1), P("tt1", "tiktok", 1, "ig1"), P("fb1", "facebook", 1, "ig1"), P("ig2", "instagram", 1), P("tt2", "tiktok", 1, "ig2"), P("tt3", "tiktok", 1), P("fb9", "facebook", 1)];
ok(countVideos(mixed).counted === 3, "unique mode: count = the busier of Instagram/TikTok (TikTok has 3 posts here)");
ok(countVideos([...mixed, P("tt4", "tiktok", 1, null, "ignore")]).counted === 3, "unique mode: a reviewer's 'ignore' still excludes a post (TikTok 4 → 3 live)");
const fbHeavy = [P("i1", "instagram", 1), P("i2", "instagram", 1), P("t1", "tiktok", 1), ...Array.from({ length: 9 }, (_, i) => P("f" + i, "facebook", 1))];
ok(countVideos(fbHeavy).counted === 2, "unique mode: 9 Facebook reposts don't raise the count (IG 2, TikTok 1 → 2)");
ok(countVideos(mixed, "instagram").counted === 2, "instagram mode: only the 2 Instagram videos");

// ── IG + FB: different views = awarded twice, similar views = investigate ──
const bothViral = (ig: number, fb: number) => detectCandidates([P("ig1", "instagram", ig), P("fb1", "facebook", fb, "ig1")], ctx);
let two = bothViral(400000, 150000);
ok(two.length === 2 && two.map((c) => c.primaryPostId).sort().join() === "fb1,ig1", "viral on both with different views (400K vs 150K): TWO candidates, one per platform");
ok(two.every((c) => !needsLinkCheck(c.flags) && c.flags.includes("also_on_other_platform")), "…each is a plain approval (no investigation needed)");
const sim = bothViral(400000, 385000);
ok(sim.length === 1 && sim[0].flags.includes("similar_views_ig_fb") && needsLinkCheck(sim[0].flags), "viral on both with near-identical views (400K vs 385K): ONE candidate, to investigate");
ok(bothViral(400000, 400000).length === 1 && bothViral(400000, 360000).length === 1 && bothViral(400000, 359999).length === 2, `the 'similar' line is ${SIMILAR_VIEWS_RATIO * 100}%: 360K vs 400K is similar, 359,999 is not`);
const oneSided = bothViral(120000, 30000);
ok(oneSided.length === 1 && oneSided[0].flags.includes("possible_fb_ig_overlap") && needsLinkCheck(oneSided[0].flags), "viral on IG only, with a smaller Facebook copy: one candidate, flagged (IG may include those FB views)");
ok(bothViral(30000, 150000).length === 1 && bothViral(30000, 150000)[0].qualifiesOn.join() === "facebook", "viral on Facebook only: one candidate qualifying on Facebook");
const withTT = detectCandidates([P("ig1", "instagram", 400000), P("fb1", "facebook", 150000, "ig1"), P("tt1", "tiktok", 50000, "ig1")], ctx);
ok(withTT.length === 2 && withTT.find((c) => c.primaryPostId === "ig1")!.relatedPostIds.join() === "tt1", "a TikTok copy stays attached to the Instagram bonus when IG and FB are awarded separately");


// ── money: client budgets are in euros, shown in dollars ─────────────────────
ok(EUR_TO_USD === 1.0989, "ECB reference rate used for the conversion");
ok(PROGRAMMES.artie.defaults.monthlyCostPerCreator === 659.34, "Artie: €600 per creator = $659.34");
ok(Math.round(50 * (PROGRAMMES.artie.defaults.monthlyCostPerCreator as number)) === 32967, "Artie: the 50-creator €30,000 budget = $32,967");
ok(PROGRAMMES.artie.defaults.currency === "USD" && !("ecosia" in PROGRAMMES) && !isProgramme("ecosia") && isProgramme("artie"), "Artie is in dollars; Ecosia is no longer a programme");
const pz = PROGRAMMES.pazi.defaults;
ok(isProgramme("pazi") && PROGRAMMES.pazi.label === "Pazi" && PROGRAMMES.pazi.settingsId === "pazi" && PROGRAMMES.pazi.payrollClientDefault === "Pazi", "Pazi is a programme with its own settings row and sheet filter");
ok(pz.bonusEnabled && pz.bonusThreshold === 50000 && pz.bonusAmount === 50 && pz.videosPerDay === 1 && pz.currency === "USD", "Pazi: $50 bonus at 50K views, 1 video a day, dollars");
ok(pz.targetCreators === 40 && pz.monthlyCostPerCreator === 700 && (pz.targetCreators as number) * (pz.monthlyCostPerCreator as number) === 28000, "Pazi pricing model: 40 creators × $700 = $28,000 a month");
ok(PROGRAMMES.pazi.apiKeyEnvs.join() === "VIRALDECK_PAZI_API_KEY,VIRALDECK_API_KEY", "Pazi reads a dedicated key if set, else the shared workspace key");
ok(PROGRAMMES.artie.defaults.videosPerDay === 2 && PROGRAMMES.artie.defaults.bonusThreshold === 100000, "Artie's own defaults are unchanged");
const gp = goalFor({ cycle: cyc2, now: new Date("2026-11-17T12:00:00Z"), actualVideos: 0, actualSpend: 0, targetCreators: 40, perDay: 1, costPerCreator: 700 });
ok(gp.videos.fullTarget === 1200 && gp.spend!.fullTarget === 28000 && gp.perDayTotal === 40, "Pazi goal: 40 creators × 1 a day = 1,200 videos and $28,000 a month");

// ── programme goal: fixed headcount the client asked for (50 × 2 a day, $600 each) ─────
const gl = (v: number, target = 50, now = "2026-11-17T12:00:00Z", cycle = cyc2, spend = 0, cost: number | null = 600) =>
  goalFor({ cycle, now: new Date(now), actualVideos: v, actualSpend: spend, targetCreators: target, costPerCreator: cost });
ok(gl(0).videos.fullTarget === 3000 && gl(0).spend!.fullTarget === 30000, "target 50 creators: 3,000 videos and $30,000 a month");
ok(gl(0).creators === 50 && gl(0).perDayTotal === 100, "50 creators × 2 a day = 100 videos a day");
ok(Math.abs(gl(0).videos.expected - 3000 * 19.5 / 31) <= 1, "19.5 of 31 days in → 1,887 videos expected by now");
ok(gl(2000).videos.status === "ahead" && gl(1500).videos.status === "behind" && gl(1500).videos.gap === 1500 - gl(0).videos.expected, "ahead / behind against the pro rata line");
ok(Math.abs(gl(1887).videos.projected - 3000) <= 2, "exactly on the line projects to the full 3,000");
ok(gl(1000, 50, "2026-12-30T00:00:00Z").videos.expected === 3000 && gl(1000, 50, "2026-12-30T00:00:00Z").daysElapsed === 31, "after the cycle closes expectations cap at the full target");
ok(gl(0, 50, "2026-10-01T00:00:00Z").videos.expected === 0, "before the cycle starts nothing is expected");
ok(gl(0, 50, undefined, cyc2, 9000).spend!.remaining === 21000 && gl(0, 50, undefined, cyc2, 9000).spend!.projected === Math.round(9000 / 19.5 * 31), "spend still needed = 30,000 − spent; pro rata = today's daily spend × cycle days");
ok(gl(0, 50, undefined, cyc2, 0, null).spend === null, "no budget per creator set → no spend goal");
ok(gl(0, 28, undefined, cyc2, 0, 500).spend!.fullTarget === 14000 && gl(0, 28).videos.fullTarget === 1680, "Ecosia: 28 creators → 1,680 videos and $14,000 at $500 each");
ok(gl(0, 59).videos.fullTarget === 3540, "the target follows the headcount setting, not the roster");
ok(gl(1500).neededPerDay === 130.5, "1,500 posted: 1,500 left over 11.5 days = 130.5 a day");

// ── tracker summary: aggregates only ─────────────────────────────────────────
const NOWS = new Date("2026-11-17T12:00:00Z");
const cr = (name: string, counted: number, status: string, est: number | null) => ({
  id: "id-" + name, name, ratePerVideo: 8.33, handles: { instagram: "@" + name.toLowerCase() + "_ig", tiktok: null, facebook: null }, accessToken: "tok-" + name,
  counted, estTotal: est, perPlatform: { instagram: counted, tiktok: Math.floor(counted / 2) }, pace: { status },
});
const ov = {
  programme: { id: "artie", label: "Artie" }, bonusEnabled: true, monthlyCostPerCreator: 600,
  targetCreators: 50,
  bonusSummary: { givenCount: 3, givenAmount: 150, pendingCount: 2, pendingAmount: 100 },
  cycle: { key: cyc2.key, start: cyc2.start, end: cyc2.end, startLabel: cyc2.startLabel, endLabel: cyc2.endLabel },
  creators: [cr("Alice Anders", 40, "ahead", 400), cr("Bob Brown", 20, "behind", 150), cr("Cara Chen", 0, "not_started", null), cr("Dan Dee", 30, "on_track", 260)],
  settings: { currency: "USD", videosPerDay: 2, lastVideoSyncAt: "2026-11-17T06:40:00Z" },
};
const sm = summariseProgramme(ov as unknown as OverviewLike, NOWS);
ok(sm.videos.unique === 90 && sm.creators.onRoster === 4 && sm.creators.postingNow === 3, "totals: 40+20+0+30 = 90 unique videos, 3 of 4 creators posting");
ok(sm.creators.behindPace === 1 && sm.creators.onTrackOrAhead === 2 && sm.creators.notStarted === 1, "pace buckets: 1 behind, 2 on track/ahead, 1 not started");
ok(sm.videos.perPlatform.instagram === 90 && sm.videos.perPlatform.tiktok === 45 && sm.videos.perPlatform.facebook === 0, "per-platform counts are summed (not unique)");
ok(sm.goal.targetCreators === 50 && sm.goal.onRoster === 4 && sm.videos.cycleTarget === 3000 && sm.videos.gap === sm.videos.unique - sm.videos.expectedByNow, "gap = actual − expected by now; the cycle target is larger than expected-so-far");
ok(sm.spend !== null && sm.spend.actual === 810 && sm.spend.currency === "USD" && sm.spend.cycleBudget > sm.spend.budgetToDate, "spend: 400+150+260 = 810 against a pro rata budget");
ok(sm.bonuses.enabled === true && sm.bonuses.givenAmount === 150 && sm.bonuses.pendingCount === 2, "bonuses reported when the programme pays them");
ok(sm.lastSyncedAt === "2026-11-17T06:40:00.000Z" && sm.generatedAt === NOWS.toISOString(), "timestamps: last sync + generated-at");
const noBonus = summariseProgramme({ ...ov, bonusEnabled: false, programme: { id: "artie", label: "Artie" } } as unknown as OverviewLike, NOWS);
ok(JSON.stringify(noBonus.bonuses) === '{"enabled":false}', "a programme without bonuses exposes no bonus figures at all");
ok(summariseProgramme({ ...ov, monthlyCostPerCreator: null } as unknown as OverviewLike, NOWS).spend === null, "no creator budget set → no spend block");
// The privacy guarantee: nothing per-creator can appear in the output.
const out = JSON.stringify(sm);
ok(!/Alice|Bob|Cara|Dan Dee|_ig|tok-|8\.33|ratePerVideo|accessToken|handles/.test(out), "no creator names, handles, rates or tokens anywhere in the shared JSON");
ok(["programme", "generatedAt", "lastSyncedAt", "cycle", "creators", "videos", "goal", "spend", "bonuses"].join() === Object.keys(sm).join(), "the shared shape is exactly the documented set of keys");

const pub = JSON.stringify(publicView(sm));
ok(!/spend|bonuses|behindPace|onTrackOrAhead|notStarted|USD/.test(pub), "the no-login view has no money, bonuses or behind/on-track split");
ok(JSON.parse(pub).videos.unique === 90 && JSON.parse(pub).creators.postingNow === 3 && JSON.parse(pub).goal.perDay === 2, "…but it still carries the videos, creators posting and goal");
ok(!/Alice|Bob|Cara|Dan Dee|_ig|tok-/.test(pub), "…and no creator names, handles or tokens");

// ── access: Hanna ─────────────────────────────────────────────────────────────
ok(isArtieReviewer({ name: "Hanna", role: "member" }) && isArtieOnly({ name: "Hanna", role: "member" }), "Hanna can review Artie and is Artie-only");
ok(!isArtieReviewer({ name: "Sam", role: "member" }) && !isArtieOnly({ name: "Oliver Hale", role: "admin" }), "other members can't; admins are never restricted to Artie");

// ── tracker shared secret ────────────────────────────────────────────────────
ok(secretMatches("s3cret-value", "s3cret-value") === true, "the right secret is accepted");
ok(secretMatches("s3cret-valuf", "s3cret-value") === false && secretMatches("s3cret", "s3cret-value") === false && secretMatches("s3cret-value-and-more", "s3cret-value") === false, "wrong, shorter and longer values are rejected");
ok(secretMatches("anything", undefined) === false && secretMatches("anything", "") === false && secretMatches("", "") === false && secretMatches(null, "x") === false, "fails closed: an unset/empty secret or missing header never matches");
ok(bearerFrom("Bearer abc123") === "abc123" && bearerFrom("bearer  abc123 ") === "abc123" && bearerFrom("Basic abc") === null && bearerFrom(null) === null, "bearer parsing");

// ── App Studio: one RevenueCat key per app ─────────────────────────────────
ok(STUDIO_APPS.map((x) => x.slug).join() === "shufl-fm,smiseek" && studioApp("shufl-fm")?.company === "Grapevine Labs" && studioApp("nope") === null, "App Studio apps: Shufl FM (Grapevine Labs) and SmiSeek; unknown slugs aren't apps");
const keep = { a: process.env.REVENUECAT_SECRET_KEY, b: process.env.REVENUECAT_SECRET_KEY_SHUFL, c: process.env.REVENUECAT_SECRET_KEY_SMISEEK };
delete process.env.REVENUECAT_SECRET_KEY; delete process.env.REVENUECAT_SECRET_KEY_SHUFL; delete process.env.REVENUECAT_SECRET_KEY_SMISEEK;
const shufl = studioApp("shufl-fm")!, smi = studioApp("smiseek")!;
ok(appKey(shufl) === null && appKey(smi) === null, "no keys set → neither app is connected");
process.env.REVENUECAT_SECRET_KEY = "legacy";
ok(appKey(shufl) === "legacy" && appKey(smi) === null, "the existing key still powers Shufl FM, and SmiSeek stays unconnected (it can't borrow Shufl's key)");
process.env.REVENUECAT_SECRET_KEY_SMISEEK = "smi";
ok(appKey(smi) === "smi" && appKey(shufl) === "legacy", "setting SmiSeek's own key connects it without touching Shufl FM");
process.env.REVENUECAT_SECRET_KEY_SHUFL = "dedicated";
ok(appKey(shufl) === "dedicated", "a dedicated Shufl key takes precedence over the legacy one");
for (const [k, v] of [["REVENUECAT_SECRET_KEY", keep.a], ["REVENUECAT_SECRET_KEY_SHUFL", keep.b], ["REVENUECAT_SECRET_KEY_SMISEEK", keep.c]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }

// ── ramp-up check for new creators ───────────────────────────────────────
const RS: RampSettings = { days: 21, hitViews: 10000, floorViews: 3000, minVideos: 5 };
const RNOW = new Date("2026-12-11T12:00:00Z");
const ago = (d: number) => new Date(RNOW.getTime() - d * 86400000);
const rp = (platform: string, views: number, daysAgo: number) => ({ platform, views, publishedAt: ago(daysAgo) });
const bench = { medianViews: 2000, meanViews: 6000, videos: 500, creators: 40 };
const R = (first: number | null, posts: ReturnType<typeof rp>[], joined: number | null = first) =>
  rampFor({ firstPostAt: first == null ? null : ago(first), joinedAt: joined == null ? null : ago(joined), posts, now: RNOW, settings: RS, benchmark: bench });

ok(median([1, 3, 2]) === 2 && median([1, 2, 3, 4]) === 2.5 && median([]) === 0, "median");
const bm = campaignBenchmark([
  { creatorId: "a", ...rp("instagram", 1000, 5) }, { creatorId: "a", ...rp("instagram", 3000, 6) }, { creatorId: "b", ...rp("tiktok", 5000, 10) },
  { creatorId: "b", ...rp("tiktok", 900000, 1) }, // too fresh: still gathering views, left out
  { creatorId: "c", ...rp("tiktok", 7000, 45) }, // older than 30 days: left out
], RNOW);
ok(bm.videos === 3 && bm.medianViews === 3000 && bm.meanViews === 3000 && bm.creators === 2, "benchmark: settled videos from the last 30 days only (3 videos, median 3,000)");

ok(R(10, [rp("tiktok", 25000, 8), rp("instagram", 300, 8)]).status === "hit", "one big video on one platform is a hit — the weak Instagram one doesn't count against them");
ok(R(10, [rp("instagram", 25000, 8), rp("tiktok", 100, 8)]).best?.platform === "instagram", "the best video can be on either platform");
ok(R(25, [rp("tiktok", 9999, 20), rp("instagram", 800, 22)]).status === "solid", "21+ days in, best video 9,999: above the 3K floor — solid, not a removal candidate");
ok(R(25, [rp("tiktok", 2999, 20), rp("instagram", 800, 22)]).status === "missed", "21+ days in, best video 2,999 (just under the 3K floor): needs review");
ok(R(25, [rp("tiktok", 10000, 20)]).status === "hit", "exactly 10K counts");
ok(R(25, [rp("tiktok", 400, 20), rp("tiktok", 50000, 2)]).status === "missed", "a big video AFTER the window (posted on day 23) doesn't rescue the window");
ok(R(30, [rp("tiktok", 200, 29), rp("tiktok", 30000, 15)]).status === "hit", "first post 30 days ago, a 30K video on day 15: inside their window, so a hit")
ok(R(30, [rp("tiktok", 200, 29), rp("tiktok", 30000, 5)]).status === "missed", "first post 30 days ago, the 30K video came on day 25: outside the window, doesn't count")
ok(R(10, [rp("tiktok", 4000, 8), rp("instagram", 200, 8)]).status === "solid", "10 days in with a 4K video: already above the floor, still time to go viral")
ok(R(5, [rp("tiktok", 400, 4), rp("tiktok", 600, 4)]).status === "too_early", "5 days in with a couple of fresh videos: too early to say");
const slow = [rp("tiktok", 400, 12), rp("tiktok", 500, 11), rp("instagram", 300, 10), rp("tiktok", 600, 9), rp("instagram", 450, 8), rp("tiktok", 350, 6)];
const bh = R(14, slow);
ok(bh.status === "behind" && bh.vsCampaign !== null && bh.vsCampaign < 0.5 && bh.daysLeft === 7, "two weeks in, 6 settled videos at ~20% of the campaign median: 'behind' (a watch flag) with 7 days left");
ok(R(14, slow.slice(0, 3)).status === "building" || R(14, slow.slice(0, 3)).status === "too_early", "not enough settled videos: no 'behind' judgement");
ok(R(8, slow).status !== "behind", "before the halfway point nobody is 'behind'");
ok(R(null, [], 10).status === "no_posts" && R(null, [], 3).status === "too_early", "joined 10 days ago, no posts: flagged; joined 3 days ago: too early");
ok(R(14, [rp("tiktok", 2500, 6), rp("instagram", 2000, 7), rp("tiktok", 1800, 9), rp("instagram", 2100, 8), rp("tiktok", 2200, 10)]).status === "building", "typical views near the campaign median: on track, just no 10K video yet");

// verdicts: the four plain outcomes
const V = (first: number | null, posts: ReturnType<typeof rp>[], joined: number | null = first) => R(first, posts, joined);
ok(V(8, [rp("tiktok", 25000, 6)]).verdict === "keep" && V(10, [rp("instagram", 4000, 8)]).verdict === "keep", "a video above the floor (viral or just solid) = keep");
ok(V(4, [rp("tiktok", 500, 3)]).verdict === "wait" && V(9, [rp("tiktok", 800, 6)]).verdict === "wait", "early in the window, nothing above the floor yet = wait");
ok(V(11, [rp("tiktok", 800, 9)]).verdict === "warn" && V(15, [rp("tiktok", 1500, 10), rp("instagram", 200, 9)]).verdict === "warn", "halfway through with nothing above the floor = warn");
ok(V(25, [rp("tiktok", 1200, 20)]).verdict === "let_go" && V(25, [rp("tiktok", 1200, 20)]).action.startsWith("Let go"), "21 days up with nothing above the floor = let go, and the action says so");
ok(V(null, [], 10).verdict === "warn" && V(null, [], 25).verdict === "let_go" && V(null, [], 3).verdict === "wait", "never posted: warn after a week, let go after a full window, wait if brand new");
ok(V(25, [rp("tiktok", 9999, 20)]).verdict === "keep", "9,999 at the end of the window is a keep, not a removal");
ok(["keep", "wait", "warn", "let_go"].includes(V(12, [rp("tiktok", 5000, 10)]).verdict) && V(12, [rp("tiktok", 5000, 10)]).action.length > 10, "every result carries a plain directive");

// rolling check for established creators: an old viral video doesn't protect anyone
const RO = (first: number | null, posts: ReturnType<typeof rp>[], joined: number | null = first) =>
  rollingFor({ firstPostAt: first == null ? null : ago(first), joinedAt: joined == null ? null : ago(joined), posts, now: RNOW, settings: RS, benchmark: bench });
ok(RO(200, [rp("tiktok", 500, 3), rp("instagram", 6000, 10)]).verdict === "keep", "established, a 6K video 10 days ago: keep");
ok(RO(200, [rp("tiktok", 900000, 120), rp("tiktok", 500, 5), rp("instagram", 700, 8)]).verdict === "let_go", "went viral 4 months ago but nothing above the floor in 35 days: let go — the old hit doesn't protect them");
ok(RO(200, [rp("tiktok", 5000, 28), rp("tiktok", 600, 4)]).verdict === "warn", "last good video 28 days ago, nothing in the last 21: warn (not yet let go)");
ok(RO(200, [rp("tiktok", 600, 4), rp("instagram", 800, 12)]).verdict === "let_go", "nothing above the floor in 35+ days with plenty of history: let go");
ok(RO(200, []).verdict === "let_go" && RO(200, []).action === "Let go — hasn't posted anything in 35 days", "established, no posts at all in 35 days: let go, and it says they haven't posted");
ok(RO(40, [rp("tiktok", 800, 4)], 40).verdict === "let_go" && RO(36, [rp("tiktok", 800, 4)], 36).verdict === "let_go", "36+ days of history and nothing above the floor: let go");
ok(RO(200, [rp("tiktok", 5000, 28), rp("tiktok", 600, 4)]).action.includes("let go at 35 days"), "the warning tells them the deadline");
ok(RO(200, [rp("tiktok", 20000, 6)]).status === "hit" && RO(200, [rp("tiktok", 20000, 6)]).verdict === "keep", "a recent viral video is a keep and flagged as a hit");
ok(RO(300, [rp("facebook", 4500, 9)]).verdict === "keep", "Facebook counts for the rolling check too");

// keep / let go decisions
const inDays = (d: number) => new Date(RNOW.getTime() + d * 86400000);
ok(!isHandled(null, RNOW) && !isHandled({ decision: null, snoozeUntil: null }, RNOW), "no decision = still open");
ok(isHandled({ decision: "let_go", snoozeUntil: null }, RNOW) && isHandled({ decision: "let_go", snoozeUntil: inDays(-5) }, RNOW), "let go = handled, and it stays handled");
ok(isHandled({ decision: "keep", snoozeUntil: inDays(10) }, RNOW), "keep hides the flag while the 3-week snooze runs");
ok(!isHandled({ decision: "keep", snoozeUntil: inDays(-1) }, RNOW) && !isHandled({ decision: "keep", snoozeUntil: null }, RNOW), "once the snooze ends, they're flagged again if they still deserve it");

ok(PROGRAMMES.artie.defaults.rampFloorViews === 3000 && PROGRAMMES.artie.defaults.rampHitViews === 10000 && PROGRAMMES.pazi.defaults.rampEnabled && PROGRAMMES.pazi.defaults.rampFloorViews === 5000 && PROGRAMMES.pazi.defaults.rampHitViews === 50000 && PROGRAMMES.pazi.defaults.rampAvgViews === 1000 && PROGRAMMES.artie.defaults.rampAvgViews === null, "performance-check numbers are per programme: Artie 3K/10K, Pazi 5K/50K with a 1K average-per-post consistency warning");

// stricter campaign: warn at 14 days, let go at 21, floor 5K
const STRICT: RampSettings = { days: 21, hitViews: 50000, floorViews: 5000, minVideos: 5, warnDays: 14, letGoDays: 21 };
const RS2 = (first: number | null, posts: ReturnType<typeof rp>[]) => rollingFor({ firstPostAt: first == null ? null : ago(first), joinedAt: first == null ? null : ago(first), posts, now: RNOW, settings: STRICT, benchmark: bench });
ok(RS2(200, [rp("tiktok", 6000, 5)]).verdict === "keep", "strict: a 6K video in the window is a keep");
ok(RS2(200, [rp("tiktok", 6000, 17), rp("tiktok", 800, 3)]).verdict === "warn", "strict: last 5K+ video was 17 days ago — past the 14-day warning, not yet 21");
ok(RS2(200, [rp("tiktok", 6000, 24), rp("tiktok", 800, 3)]).verdict === "let_go", "strict: nothing above 5K for 21+ days: let go (no extra 14 days)");
ok(RS2(200, [rp("tiktok", 4900, 2)]).verdict === "let_go", "strict: 4,900 is under the 5K floor — and it is not enough");
ok(rollingFor({ firstPostAt: ago(200), joinedAt: ago(200), posts: [rp("tiktok", 800, 3)], now: RNOW, settings: RS, benchmark: bench }).verdict === "let_go", "default settings are unchanged: warn at 21, let go at 35");

// consistency tier: above the floor but a low average per post = warn (never let go); viral hits exempt
const CONS: RampSettings = { days: 21, hitViews: 50000, floorViews: 5000, minVideos: 5, avgFloorViews: 1000 };
const RC = (first: number, posts: ReturnType<typeof rp>[]) => rollingFor({ firstPostAt: ago(first), joinedAt: ago(first), posts, now: RNOW, settings: CONS, benchmark: bench });
const oneOff = [rp("tiktok", 6000, 9), ...[8, 7, 6, 5, 4, 10, 11, 12, 13].map((d, i) => rp(i % 2 ? "instagram" : "tiktok", 250 + i * 20, d))]; // one lucky 6K among nine weak posts: average ≈ 800
ok(RC(200, oneOff).verdict === "warn" && RC(200, oneOff).action.includes("typical posts only average"), "one 6K video but typical posts well under 1K: warn about consistency");
ok(RC(200, oneOff).verdict !== "let_go", "…and never a let-go on consistency alone");
const steady = [rp("tiktok", 6000, 9), rp("tiktok", 1500, 8), rp("instagram", 1800, 7), rp("tiktok", 1200, 6), rp("tiktok", 2200, 5), rp("instagram", 1400, 4), rp("tiktok", 1600, 10)];
ok(RC(200, steady).verdict === "keep", "a 6K video plus a healthy average: keep");
ok(RC(200, [rp("tiktok", 90000, 9), ...oneOff.slice(1)]).verdict === "keep", "a true viral hit (50K+) is exempt from the consistency warning");
ok(RC(200, [rp("tiktok", 6000, 9), rp("tiktok", 200, 8)]).verdict === "keep", "too few settled videos (<5): no consistency judgement yet");
ok(rollingFor({ firstPostAt: ago(200), joinedAt: ago(200), posts: oneOff, now: RNOW, settings: { ...CONS, avgFloorViews: null }, benchmark: bench }).verdict === "keep", "consistency off (null) = old behaviour");

// can't see them ≠ hasn't posted
const never = RO(200, [], 200);
ok(never.verdict === "let_go", "(baseline) no posts at all for 35+ days = let go");
const untracked = trackingOverride(never, { trackedPlatforms: null, handles: ["TikTok", "Instagram"] });
ok(untracked.verdict === "check" && untracked.action.includes("TikTok / Instagram aren't tracked in ViralDeck"), "no posts AND their accounts aren't tracked in ViralDeck: 'check tracking', never let go");
ok(trackingOverride(never, { trackedPlatforms: "", handles: ["Instagram"] }).verdict === "check" && trackingOverride(never, { trackedPlatforms: "", handles: [] }).action.includes("no TikTok / Instagram / Facebook handle"), "nothing tracked, or no handles on the sheet at all: check");
ok(trackingOverride(never, { trackedPlatforms: "instagram", handles: ["TikTok", "Instagram"] }).verdict === "let_go", "an account IS tracked and still nothing posted: a genuine non-poster, let go stands");
ok(trackingOverride(RO(200, [rp("tiktok", 800, 3)]), { trackedPlatforms: null, handles: ["TikTok"] }).verdict === "let_go", "if we can see posts at all, the tracking check doesn't apply");


// ── No-Instagram creators: TikTok anchors, so a TikTok+Facebook cross-post counts once ──
{
  const mk = (id: string, platform: string, t: number, caption: string) => ({ id, platform, publishedAt: t, durationSeconds: null, caption });
  const base = Date.UTC(2026, 11, 1, 12);
  const raw = [
    mk("t1", "tiktok", base, "learn piano fast #artie"), mk("f1", "facebook", base + 120000, "learn piano fast #artie"),
    mk("t2", "tiktok", base + 86400000, "second video here #artie"), mk("f2", "facebook", base + 86400000 + 60000, "second video here #artie"),
  ];
  const m = matchCrossPosts(raw);
  const matchOf = new Map(m.map((r) => [r.postId, r.igId]));
  const cps = raw.map((p) => ({ id: p.id, platform: p.platform, views: 100, igMatchId: matchOf.get(p.id) ?? null, countDecision: null }));
  const c = countVideos(cps, "unique");
  if (c.counted !== 2) throw new Error(`no-IG creator should count 2 unique videos, got ${c.counted}`);
  console.log("ok: TikTok+Facebook only creator counts cross-posts once");
}



// ── editable cycle end dates ───────────────────────────────────────────────
{
  const cuts = { "2026-12": 27 }; // this cycle closes after the 27th instead of the 28th
  const dec = cycleByKey("2026-12", ARTIE_TZ, cuts)!;
  ok(iso(dec.end) === "2026-12-28T00:00:00.000Z" && dec.endLabel === "27 Dec" && dec.customEnd === true, "27 Dec cutoff: cycle ends 28 Dec 00:00, labelled 27 Dec, flagged custom");
  ok(cycleFor(new Date("2026-12-27T23:59:00Z"), ARTIE_TZ, cuts).key === "2026-12", "27 Dec 23:59 still counts in the closing cycle");
  ok(cycleFor(new Date("2026-12-28T00:00:00Z"), ARTIE_TZ, cuts).key === "2027-01", "28 Dec 00:00 now belongs to the next cycle");
  const jan = cycleByKey("2027-01", ARTIE_TZ, cuts)!;
  ok(iso(jan.start) === iso(dec.end) && jan.startLabel === "28 Dec", "the next cycle starts exactly where the shortened one ends (no gap, no overlap)");
  ok(shiftCycle(dec, 1, ARTIE_TZ, cuts).key === "2027-01" && shiftCycle(jan, -1, ARTIE_TZ, cuts).end.getTime() === jan.start.getTime(), "shifting forwards/backwards keeps the same boundaries");
  ok(iso(cycleByKey("2026-11", ARTIE_TZ, cuts)!.end) === "2026-11-29T00:00:00.000Z", "other cycles keep the standard 28th");
  // a later cutoff (the 31st) stretches the cycle
  const late = { "2026-12": 31 };
  ok(cycleFor(new Date("2026-12-31T23:59:00Z"), ARTIE_TZ, late).key === "2026-12" && cycleFor(new Date("2027-01-01T00:00:00Z"), ARTIE_TZ, late).key === "2027-01", "31 Dec cutoff: 31 Dec counts, 1 Jan starts the next");
  ok(iso(cycleByKey("2027-01", ARTIE_TZ, late)!.start) === "2027-01-01T00:00:00.000Z", "…and Jan starts on 1 Jan");
  // no cuts = exactly the old behaviour
  ok(iso(cycleByKey("2026-12")!.end) === "2026-12-29T00:00:00.000Z" && !cycleByKey("2026-12")!.customEnd, "no overrides = standard 28th");
  // stored JSON is validated
  ok(JSON.stringify(parseCuts('{"2026-12":27,"2027-02":30,"bad":5,"2026-13":3,"2026-11":"x"}')) === '{"2026-12":27}', "parseCuts drops impossible dates (30 Feb), bad keys and non-numbers");
  ok(Object.keys(parseCuts("not json")).length === 0 && Object.keys(parseCuts(null)).length === 0, "parseCuts tolerates junk / null");
  // removal grace follows the custom cutoff
  ok(iso(removalGraceEnd(new Date("2026-12-10T00:00:00Z"), ARTIE_TZ, cuts)) === "2026-12-30T00:00:00.000Z", "removal grace period ends 2 days after the custom close");
}



// ── monthly view tiers ──
{
  const T = DEFAULT_TIERS;
  const at = (v: number) => standingFor(T, v).tier.key;
  ok(at(0) === "starter" && at(29_999) === "starter", "under 30K is the lowest tier");
  ok(at(30_000) === "bronze" && at(99_999) === "bronze", "30K–99,999 is Bronze");
  ok(at(100_000) === "silver" && at(999_999) === "silver", "100K–999,999 is Silver");
  ok(at(1_000_000) === "gold" && at(1_999_999) === "gold", "1M is Gold");
  ok(at(2_000_000) === "diamond" && at(4_999_999) === "diamond", "2M is Diamond");
  ok(at(5_000_000) === "legend" && at(50_000_000) === "legend", "5M is the top tier");
  const s = standingFor(T, 84_126);
  ok(s.next?.key === "silver" && s.toNext === 15_874, "Mia (84,126) is 15,874 from Silver");
  ok(s.toSafe === 15_874 && s.safe?.key === "silver", "first no-deduction tier is Silver");
  ok(standingFor(T, 5_000_001).next === null && standingFor(T, 5_000_001).pct === 100, "no next tier at the top");
  ok(fmtAdjust(1000) === "base rate + $1,000" && fmtAdjust(-200) === "base rate − $200" && fmtAdjust(0) === "base rate", "pay shown relative to base rate");
  ok(validateTiers([{ name: "A", minViews: 10, adjust: 0 }, { name: "B", minViews: 20, adjust: 5 }]).ok === false, "lowest tier must start at 0");
  ok(validateTiers([{ name: "A", minViews: 0, adjust: 0 }, { name: "A", minViews: 5, adjust: 5 }]).ok === false, "tier names must differ");
  ok(parseTiers("not json") === DEFAULT_TIERS && parseTiers(null) === DEFAULT_TIERS, "bad config falls back to defaults");
  ok(/Fresh start/.test(tierMessage(standingFor(T, 0), 30).headline), "zero views gets a fresh-start message, not a telling-off");
  ok(!/behind|fail|lose|penal/i.test(tierMessage(standingFor(T, 20_000), 10).headline + tierMessage(standingFor(T, 20_000), 10).detail), "tier copy stays positive");
  const roster = [{ id: "1", name: "Mia de Boer" }, { id: "2", name: "Maia Koch" }, { id: "3", name: "Julia Bode" }, { id: "4", name: "Julia Scekic" }, { id: "5", name: "Laura Floerchinger" }];
  const m = matchNames(["Mia", "Julia", "Julia Bode", "Laura Floerchinger", "Kevin"], roster);
  ok(m.matched.map((x) => x.id).join() === "1,3,5", "names match their roster creator (Mia ≠ Maia)");
  ok(m.ambiguous.length === 1 && m.ambiguous[0].input === "Julia" && m.ambiguous[0].options.length === 2, "a first name shared by two creators is flagged, never guessed");
  ok(m.missing.join() === "Kevin", "unknown names are reported");
}

import { cleanCreatorName } from "@/lib/artie/views";
ok(cleanCreatorName("🇨🇦 Kate Windston Meagher") === "Kate Windston Meagher" && cleanCreatorName("A 🇩🇪 Ariane Daniel") === "Ariane Daniel" && cleanCreatorName("Plain Name") === "Plain Name", "creator names lose the flag / letter prefix");
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
