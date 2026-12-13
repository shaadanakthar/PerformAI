"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  CalendarCheck2,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  MessageSquareText,
  User,
  X,
} from "lucide-react";
import { PerformAILogo } from "@/components/PerformAILogo";
import { NotificationBell } from "@/components/NotificationBell";
import { apiFetch, clearAuthSession, getStoredToken, getStoredUser, setAuthSession } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/student", label: "Home", icon: Home },
  { href: "/student/subjects", label: "My Subjects", icon: BookOpen },
  { href: "/student/plan", label: "My Plan", icon: CalendarCheck2 },
  { href: "/student/mentor", label: "AI Mentor", icon: MessageSquareText },
  { href: "/student/help", label: "Help", icon: HelpCircle },
  { href: "/student/profile", label: "Profile", icon: User },
];

export function StudentShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    const u = getStoredUser();
    if (!token || !u || u.role !== "student") {
      router.replace("/login");
      return;
    }
    setUser(u);
    apiFetch("/auth/me")
      .then((fresh) => {
        if (fresh.role !== "student") {
          clearAuthSession();
          router.replace("/login");
          return;
        }
        setAuthSession(token, fresh);
        setUser(fresh);
      })
      .catch(() => {
        clearAuthSession();
        router.replace("/login");
      });
  }, [router]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const logout = () => {
    apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    clearAuthSession();
    router.push("/login");
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1B3D] text-[#F6EEDC]">
        <div className="text-sm text-[#F6EEDC]/80">Loading your learning space...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0F1B3D] text-[#F6EEDC]">
      <header className="sticky top-0 z-40 border-b border-[#F6EEDC]/[0.12] bg-[#0F1B3D]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <PerformAILogo href="/student" variant="student" />

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Student Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D] ${
                    active
                      ? "bg-[#FF7A59] font-semibold text-[#0F1B3D]"
                      : "font-medium text-[#F6EEDC]/80 hover:bg-[#172856] hover:text-[#F6EEDC]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <NotificationBell theme="student" />
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="hidden h-10 items-center gap-2 rounded-lg border border-[#F6EEDC]/[0.16] bg-[#162652] px-3.5 text-xs font-medium text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D] sm:inline-flex"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
              <span>Sign out</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-expanded={mobileOpen}
              aria-controls="student-mobile-nav"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#F6EEDC]/[0.16] bg-[#162652] text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] lg:hidden"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav
            id="student-mobile-nav"
            aria-label="Student Mobile Navigation"
            className="border-t border-[#F6EEDC]/[0.12] bg-[#0B1533] px-4 py-3 lg:hidden"
          >
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] ${
                      active
                        ? "bg-[#FF7A59] font-semibold text-[#0F1B3D]"
                        : "bg-[#162652] font-medium text-[#F6EEDC]/90 hover:bg-[#1E3166]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={logout}
                className="col-span-2 mt-1 flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#F6EEDC]/[0.16] bg-[#162652] text-sm font-medium text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59]"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.5} />
                <span>Sign out</span>
              </button>
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</main>
    </div>
  );
}
