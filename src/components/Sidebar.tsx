"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { LayoutDashboard, Megaphone, PlusCircle, Users, Archive, BookOpen, CalendarDays, BarChart3, Receipt, UserSearch, MessageCircle, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import NotificationBell from "./NotificationBell";
import UserAvatar from "./UserAvatar";
import { isArtieReviewer, isArtieOnly } from "@/lib/artieAccess";

const nav = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/comments", label: "Comments", icon: MessageCircle },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/archive", label: "Archive", icon: Archive },
  { href: "/admin/team", label: "Team", icon: Users },
  { href: "/help", label: "How it works", icon: BookOpen },
  { href: "/app-studio", label: "App Studio", icon: BarChart3 },
  { href: "/app-studio/shufl-fm", label: "Shufl FM", icon: BarChart3, sub: true },
  { href: "/app-studio/smiseek", label: "SmiSeek", icon: BarChart3, sub: true },
  { href: "/invoices", label: "Invoices", icon: Receipt },
  { href: "/creators", label: "Creator Applications", icon: UserSearch },
  { href: "/artie", label: "Artie Creators", icon: TrendingUp },
  { href: "/pazi", label: "Pazi Creators", icon: TrendingUp },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const currentUser = session?.user as { name?: string; color?: string; avatarUrl?: string; role?: string } | undefined;
  // Artie pay data is reviewer-only; the pages and APIs enforce it server-side too.
  const artieOnly = isArtieOnly(currentUser);
  const visibleNav = nav.filter((n) => ((n.href !== "/artie" && n.href !== "/pazi") || isArtieReviewer(currentUser)) && (!artieOnly || n.href === "/artie"));

  return (
    <aside className="fixed left-0 top-0 h-screen w-60 bg-[#0a0a0a] flex flex-col z-40">
      {/* Logo */}
      <div className="px-6 py-5 border-b border-white/10">
        <div className="flex items-baseline gap-0">
          <span
            className="text-white text-xl leading-none"
            style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: "italic", fontWeight: 400 }}
          >
            Vyral
          </span>
          <span
            className="text-white text-xl leading-none font-black ml-1.5"
            style={{ fontFamily: "Inter, system-ui, sans-serif" }}
          >
            labs
          </span>
          <span className="w-2 h-2 bg-blue-600 rounded-sm ml-0.5 mb-0.5 inline-block" />
        </div>
        <div className="text-white/30 text-xs mt-1 font-medium tracking-widest uppercase">Hook OS</div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5">
        {visibleNav.map(({ href, label, icon: Icon, sub }: { href: string; label: string; icon: typeof BarChart3; sub?: boolean }) => {
          // The App Studio parent is only highlighted on its own overview, so the active app below it stands out.
          const active = href === "/" || href === "/app-studio" ? pathname === href : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors duration-150",
                sub && "ml-4 py-2 text-[13px]",
                active
                  ? "bg-blue-600 text-white"
                  : "text-white/50 hover:text-white hover:bg-white/10"
              )}
            >
              <Icon className={cn("flex-shrink-0", sub ? "w-3.5 h-3.5" : "w-4 h-4")} />
              {label}
            </Link>
          );
        })}
      </nav>

      {/* Bottom */}
      <div className="px-3 py-4 border-t border-white/10 space-y-0.5">
        {!artieOnly && <NotificationBell />}
        {!artieOnly && (
          <Link
            href="/campaigns/new"
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-white/50 hover:text-white hover:bg-white/10 transition-colors duration-150"
          >
            <PlusCircle className="w-4 h-4 flex-shrink-0" />
            New Campaign
          </Link>
        )}
        {currentUser?.name && (
          <Link href={artieOnly ? "/artie" : "/admin/team"} className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 transition-colors mt-2">
            <UserAvatar
              name={currentUser.name}
              color={currentUser.color ?? "blue"}
              avatarUrl={currentUser.avatarUrl}
              size="sm"
              className="ring-0 ring-offset-0"
            />
            <span className="text-xs text-white/60 font-medium truncate">{currentUser.name}</span>
          </Link>
        )}
      </div>
    </aside>
  );
}
