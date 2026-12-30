// The apps shown in App Studio. Each RevenueCat project has its own secret API key (a RevenueCat v2 secret key
// only covers one project), so every app names the env var(s) its key is read from — the first one that is set wins.

export interface StudioApp {
  slug: string;
  label: string; // shown in the sidebar and as the page title
  company: string | null; // the RevenueCat project / company behind it
  keyEnvs: string[];
}

export const STUDIO_APPS: StudioApp[] = [
  // Shufl FM lives in the "Grapevine Labs" RevenueCat project — the key Hook OS already had.
  { slug: "shufl-fm", label: "Shufl FM", company: "Grapevine Labs", keyEnvs: ["REVENUECAT_SECRET_KEY_SHUFL", "REVENUECAT_SECRET_KEY"] },
  // SmiSeek is a separate RevenueCat project, so it needs its own key.
  { slug: "smiseek", label: "SmiSeek", company: "Smiseek", keyEnvs: ["REVENUECAT_SECRET_KEY_SMISEEK"] },
];

export const studioApp = (slug: string | null | undefined) => STUDIO_APPS.find((a) => a.slug === slug) ?? null;

/** This app's RevenueCat key, or null if none of its env vars are set. */
export function appKey(app: StudioApp): string | null {
  for (const n of app.keyEnvs) if (process.env[n]) return process.env[n] as string;
  return null;
}
