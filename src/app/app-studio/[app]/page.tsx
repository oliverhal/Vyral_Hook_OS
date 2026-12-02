import { notFound } from "next/navigation";
import AppShell from "@/components/AppShell";
import AppStudioContent from "@/components/AppStudioContent";
import { studioApp } from "@/lib/appStudio";

export default function AppStudioAppPage({ params }: { params: { app: string } }) {
  const app = studioApp(params.app);
  if (!app) notFound();
  return (
    <AppShell>
      <AppStudioContent appSlug={app.slug} appLabel={app.label} company={app.company} />
    </AppShell>
  );
}
