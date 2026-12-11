// The creator-progress dashboard runs for more than one client ("programme"). Each has its own ViralDeck
// workspace key, its own settings row, and its own rows on the shared payroll sheet (Client Name column).

// The Art Master calculator is in euros (€600 per creator incl. bonuses, €30,000 for 50 creators) but
// Artie is shown in dollars, so its budget is converted once here at the ECB reference rate for 17 Nov 2026
// (1 EUR = 1.0989 USD). Editable in Artie's Settings ("Monthly creator budget per creator") if the rate moves.
export const EUR_TO_USD = 1.0989;
const usd = (eur: number) => Math.round(eur * EUR_TO_USD * 100) / 100;

// Live programmes. (Ecosia ran briefly and was removed when its campaign ended; adding a client is one entry here
// plus a /<name> page and /api/<name> routes that call the shared handlers.)
export type Programme = "artie" | "pazi";

export interface ProgrammeConfig {
  label: string;
  /** ArtieSettings.id for this programme. Artie keeps the legacy "singleton" id so no data had to move. */
  settingsId: string;
  /** Default for the payroll sheet's Client Name filter. */
  payrollClientDefault: string;
  /** Env vars to read this programme's ViralDeck API key from, first one that is set wins. */
  apiKeyEnvs: string[];
  /** Defaults a brand-new settings row is created with. */
  defaults: {
    rampEnabled: boolean; rampFloorViews: number; rampHitViews: number; rampWarnDays: number | null; rampLetGoDays: number | null; rampAvgViews: number | null; bonusEnabled: boolean; bonusThreshold: number; bonusAmount: number; videosPerDay: number;
    monthlyCostPerCreator: number | null; targetCreators: number | null; currency: string;
  };
}

export const PROGRAMMES: Record<Programme, ProgrammeConfig> = {
  artie: {
    label: "Artie", settingsId: "singleton", payrollClientDefault: "Artie", apiKeyEnvs: ["VIRALDECK_ARTIE_API_KEY"],
    // Art Master calculator, 50-creator row: €600 per creator incl. bonuses = €30,000, converted to dollars.
    // Performance check calibrated to Artie's data: median video ~1.4K; floor 3K ≈ 2× that, 10K = viral.
    defaults: { rampEnabled: true, rampFloorViews: 3000, rampHitViews: 10000, rampWarnDays: null, rampLetGoDays: null, rampAvgViews: null, bonusEnabled: true, bonusThreshold: 100000, bonusAmount: 50, videosPerDay: 2, monthlyCostPerCreator: usd(600), targetCreators: 50, currency: "USD" }, // €600 → $659.34; 50 creators → $32,967
  },
  pazi: {
    label: "Pazi", settingsId: "pazi", payrollClientDefault: "Pazi",
    // Pazi lives in the shared Vyral ViralDeck workspace (project "Pazi.ai"), so the workspace key already sees it —
    // a dedicated VIRALDECK_PAZI_API_KEY is used instead if one is ever set.
    apiKeyEnvs: ["VIRALDECK_PAZI_API_KEY", "VIRALDECK_API_KEY"],
    // Pazi pricing sheet: creators budget is fixed at $700 per creator per month (40 creators = $28,000), in dollars.
    // $50 bonus at 50K views; 1 video a day per creator.
    // Performance check for Pazi (Dec 2026): median video only ~320 views, but the typical creator's best 3-week video is ~22K
    // and creators split into 'never pops' (~1.5-2K) and 'pops big'. Floor 5K (best video), viral 50K (the bonus bar), plus a
    // consistency warning when a creator above the floor averages under 1K per post (one lucky video isn't enough).
    defaults: { rampEnabled: true, rampFloorViews: 5000, rampHitViews: 50000, rampWarnDays: null, rampLetGoDays: null, rampAvgViews: 1000, bonusEnabled: true, bonusThreshold: 50000, bonusAmount: 50, videosPerDay: 1, monthlyCostPerCreator: 700, targetCreators: 40, currency: "USD" },
  },
};

export const isProgramme = (x: unknown): x is Programme => x === "artie" || x === "pazi";

/** Programme of a stored row, tolerating anything unexpected as Artie (the original). */
export const programmeOf = (x: string | null | undefined): Programme => (isProgramme(x) ? x : "artie");
