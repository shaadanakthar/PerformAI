"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Bot,
  CalendarCheck,
  ClipboardCheck,
  FileSpreadsheet,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  User,
  Users,
  X,
} from "lucide-react";
import { PerformAILogo } from "@/components/PerformAILogo";
import { NotificationBell } from "@/components/NotificationBell";
import { apiFetch, clearAuthSession, getStoredToken, getStoredUser, setAuthSession } from "@/lib/api";

const SIDEBAR_ITEMS = [
  { href: "/teacher", label: "Overview", icon: LayoutDashboard },
  { href: "/teacher/students", label: "My Students", icon: Users },
  { href: "/teacher/subjects", label: "My Subjects", icon: BookOpen },
  { href: "/teacher/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/teacher/assessments", label: "Assessments", icon: ClipboardCheck },
  { href: "/teacher/interventions", label: "Interventions", icon: HeartHandshake },
  { href: "/teacher/reports", label: "Reports", icon: FileSpreadsheet },
  { href: "/teacher/assistant", label: "AI Teaching Assistant", icon: Bot },
  { href: "/teacher/settings", label: "Settings", icon: Settings },
  { href: "/teacher/profile", label: "Teacher Profile", icon: User },
];

export function TeacherShell({
  children,
  title,
  subtitle,
  headerAction,
}: {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    const u = getStoredUser();
    if (!token || !u || u.role !== "teacher") {
      router.replace("/login");
      return;
    }
    setUser(u);
    apiFetch("/auth/me")
      .then((fresh) => {
        if (fresh.role !== "teacher") {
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
    clearAuthSession();
    router.push("/login");
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#072A33] text-[#FBF6E9]">
        <div className="text-sm text-[#B5CBD0]">Loading Classroom Intelligence...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#072A33] text-[#FBF6E9]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#1F5563] bg-[#062229] p-4 lg:flex">
        <div className="px-2 py-1">
          <PerformAILogo href="/teacher" variant="teacher" />
          <p className="mt-2 font-mono text-[11px] tabular-nums text-[#B5CBD0]">
            {user.profile.teacher_id} · AIML Faculty
          </p>
        </div>

        <nav className="mt-6 flex-1 space-y-1" aria-label="Teacher Sidebar">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                  active
                    ? "bg-[#F4B223] font-semibold text-[#072A33]"
                    : "font-medium text-[#B5CBD0] hover:bg-[#0C3A46] hover:text-[#FBF6E9]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={logout}
          className="mt-4 flex h-9 items-center gap-2.5 rounded-lg border border-[#1F5563] px-3 text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#0C3A46] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>Sign out</span>
        </button>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            id="teacher-mobile-nav"
            aria-label="Teacher Mobile Navigation"
            className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-[#1F5563] bg-[#062229] p-4"
          >
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-4">
              <PerformAILogo href="/teacher" variant="teacher" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close sidebar"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1F5563] text-[#FBF6E9] transition-colors duration-150 hover:bg-[#0C3A46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <nav className="mt-4 flex-1 space-y-1 overflow-y-auto">
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                      active
                        ? "bg-[#F4B223] font-semibold text-[#072A33]"
                        : "font-medium text-[#B5CBD0] hover:bg-[#0C3A46] hover:text-[#FBF6E9]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={logout}
              className="mt-3 flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#1F5563] text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#0C3A46] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
              <span>Sign out</span>
            </button>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#1F5563] bg-[#072A33] px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-expanded={mobileOpen}
                aria-controls="teacher-mobile-nav"
                aria-label="Open navigation menu"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1F5563] bg-[#0C3A46] text-[#FBF6E9] transition-colors duration-150 hover:border-[#F4B223]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <div className="min-w-0">
                <h1 className="truncate font-grotesk text-lg font-semibold tracking-tight sm:text-xl">
                  {title || `${user.profile.full_name} · Classroom Intelligence`}
                </h1>
                {subtitle && <p className="mt-0.5 text-xs text-[#B5CBD0]">{subtitle}</p>}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {headerAction}
              <NotificationBell theme="teacher" />
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
