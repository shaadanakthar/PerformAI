"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  Bot,
  CalendarCheck,
  ClipboardCheck,
  Command,
  FileSpreadsheet,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
  Users,
  X,
} from "lucide-react";
import { PerformAILogo } from "@/components/PerformAILogo";
import { NotificationBell } from "@/components/NotificationBell";
import { RiskPill } from "@/components/RiskPill";
import { apiFetch, clearAuthSession, getStoredToken, getStoredUser, setAuthSession } from "@/lib/api";
import { TEACHER_MOTION, getInitials } from "@/styles/teacherTokens";

const PRIMARY_NAV = [
  { href: "/teacher", label: "Overview", icon: LayoutDashboard },
  { href: "/teacher/students", label: "Students", icon: Users },
  { href: "/teacher/interventions", label: "Interventions", icon: HeartHandshake },
  { href: "/teacher/reports", label: "Reports", icon: FileSpreadsheet },
  { href: "/teacher/settings", label: "Settings", icon: Settings },
];

const WORKSPACE_NAV = [
  { href: "/teacher/subjects", label: "Subjects", icon: BookOpen },
  { href: "/teacher/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/teacher/assessments", label: "Assessments", icon: ClipboardCheck },
  { href: "/teacher/assistant", label: "AI Assistant", icon: Bot },
];

interface PaletteStudentItem {
  student_id: number;
  subject_id: number;
  student_name: string;
  usn: string;
  subject_code: string;
  risk_band: string;
  attendance_pct: number;
}

export function TeacherShell({
  children,
  title,
  subtitle,
  headerAction,
  heroHeader = false,
  onSelectStudentFromSearch,
}: {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
  heroHeader?: boolean;
  onSelectStudentFromSearch?: (studentId: number, subjectId: number) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const shouldReduceMotion = useReducedMotion();

  const [user, setUser] = useState<any>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Command palette (Cmd/Ctrl+K)
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteStudents, setPaletteStudents] = useState<PaletteStudentItem[]>([]);
  const [paletteLoading, setPaletteLoading] = useState(false);
  const [paletteLoaded, setPaletteLoaded] = useState(false);

  const searchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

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
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        if (paletteOpen) {
          setPaletteOpen(false);
          setTimeout(() => searchTriggerRef.current?.focus(), 0);
        } else if (mobileOpen) {
          setMobileOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [paletteOpen, mobileOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    setTimeout(() => paletteInputRef.current?.focus(), 10);
    if (paletteLoaded) return;
    setPaletteLoading(true);
    apiFetch("/teachers/me/dashboard?page=1&page_size=100&sort_by=risk_probability&sort_dir=desc")
      .then((res) => {
        setPaletteStudents(res?.items || []);
        setPaletteLoaded(true);
      })
      .catch(() => {})
      .finally(() => setPaletteLoading(false));
  }, [paletteOpen, paletteLoaded]);

  const closePalette = () => {
    setPaletteOpen(false);
    setPaletteQuery("");
    setTimeout(() => searchTriggerRef.current?.focus(), 0);
  };

  const filteredNav = useMemo(() => {
    const all = [
      ...PRIMARY_NAV,
      ...WORKSPACE_NAV,
      { href: "/teacher/profile", label: "Teacher Profile", icon: User },
    ];
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((item) => item.label.toLowerCase().includes(q));
  }, [paletteQuery]);

  const filteredStudents = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const list = !q
      ? paletteStudents.slice(0, 6)
      : paletteStudents.filter(
          (s) =>
            s.student_name.toLowerCase().includes(q) ||
            s.usn.toLowerCase().includes(q) ||
            s.subject_code.toLowerCase().includes(q)
        );
    return list.slice(0, 8);
  }, [paletteQuery, paletteStudents]);

  const handleSelectStudent = (studentId: number, subjectId: number) => {
    closePalette();
    if (pathname === "/teacher" && onSelectStudentFromSearch) {
      onSelectStudentFromSearch(studentId, subjectId);
      return;
    }
    router.push(`/teacher?studentId=${studentId}&subjectId=${subjectId}`);
  };

  const logout = () => {
    apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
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

  const fullName = user.profile?.full_name || "Faculty";
  const teacherCode = user.profile?.teacher_id || "FACULTY";
  const designation = user.profile?.designation || "AIML Faculty";

  const renderNavLinks = (onNavigate?: () => void) => (
    <>
      <div>
        <p className="teacher-section-label px-3 pb-2 text-[#B5CBD0]/80">Core</p>
        <div className="space-y-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                  active
                    ? "bg-[#F4B223] font-semibold text-[#072A33]"
                    : "font-medium text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.6} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="mt-5">
        <p className="teacher-section-label px-3 pb-2 text-[#B5CBD0]/80">Teaching Desk</p>
        <div className="space-y-1">
          {WORKSPACE_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                  active
                    ? "bg-[#F4B223] font-semibold text-[#072A33]"
                    : "font-medium text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.6} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-[#072A33] text-[#FBF6E9]">
      {/* Fixed 240px Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col border-r border-[#1F5563] bg-[#062229] px-3 py-5 lg:flex">
        <div className="px-3">
          <PerformAILogo href="/teacher" variant="teacher" />
        </div>

        <nav className="mt-7 flex-1 overflow-y-auto" aria-label="Teacher Sidebar">
          {renderNavLinks()}
        </nav>

        {/* Authenticated Teacher Profile Footer */}
        <div className="mt-4 space-y-2 border-t border-[#1F5563] pt-4">
          <Link
            href="/teacher/profile"
            aria-current={pathname === "/teacher/profile" ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
              pathname === "/teacher/profile"
                ? "border-[#F4B223] bg-[#124855]"
                : "border-[#1F5563] bg-[#0C3A46]/70 hover:bg-[#124855]"
            }`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FBF6E9] font-grotesk text-xs font-semibold text-[#072A33]">
              {getInitials(fullName)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-[#FBF6E9]">
                {fullName}
              </span>
              <span className="teacher-tabular block truncate font-mono text-[11px] text-[#B5CBD0]">
                {teacherCode} · {designation}
              </span>
            </span>
          </Link>

          <button
            type="button"
            onClick={logout}
            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.16 }}
              className="fixed inset-0 bg-black/65"
              aria-hidden="true"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              id="teacher-mobile-nav"
              aria-label="Teacher Mobile Navigation"
              initial={shouldReduceMotion ? { opacity: 1 } : { x: -24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { x: -24, opacity: 0 }}
              transition={{
                duration: shouldReduceMotion ? 0 : 0.2,
                ease: TEACHER_MOTION.easeOutExpo,
              }}
              className="relative z-10 flex w-[264px] max-w-[85vw] flex-col border-r border-[#1F5563] bg-[#062229] p-4"
            >
              <div className="flex items-center justify-between border-b border-[#1F5563] pb-4">
                <PerformAILogo href="/teacher" variant="teacher" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close sidebar"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1F5563] text-[#FBF6E9] transition-colors duration-150 hover:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <X className="h-4 w-4" strokeWidth={1.6} />
                </button>
              </div>
              <nav className="mt-4 flex-1 overflow-y-auto">
                {renderNavLinks(() => setMobileOpen(false))}
              </nav>
              <div className="mt-3 space-y-2 border-t border-[#1F5563] pt-3">
                <Link
                  href="/teacher/profile"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl border border-[#1F5563] bg-[#0C3A46] px-2.5 py-2"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FBF6E9] font-grotesk text-xs font-semibold text-[#072A33]">
                    {getInitials(fullName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[#FBF6E9]">
                      {fullName}
                    </span>
                    <span className="teacher-tabular block truncate font-mono text-[11px] text-[#B5CBD0]">
                      {teacherCode}
                    </span>
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#1F5563] text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.6} />
                  <span>Sign out</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#1F5563] bg-[#072A33]/95 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-start gap-3 sm:items-center">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-expanded={mobileOpen}
                aria-controls="teacher-mobile-nav"
                aria-label="Open navigation menu"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1F5563] bg-[#0C3A46] text-[#FBF6E9] transition-colors duration-150 hover:border-[#F4B223] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.6} />
              </button>
              <div className="min-w-0">
                <h1
                  className={`truncate font-grotesk font-semibold tracking-tight text-[#FBF6E9] ${
                    heroHeader ? "text-[26px] leading-tight sm:text-[34px]" : "text-xl sm:text-2xl"
                  }`}
                >
                  {title || `Good morning, ${fullName}`}
                </h1>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-[#B5CBD0] sm:text-sm">{subtitle}</p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
              <button
                ref={searchTriggerRef}
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command search (Cmd+K or Ctrl+K)"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1F5563] bg-[#0C3A46] px-3 text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:border-[#F4B223]/60 hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="hidden sm:inline">Search cohort...</span>
                <kbd className="hidden items-center gap-0.5 rounded border border-[#1F5563] bg-[#072A33] px-1.5 py-0.5 font-mono text-[10px] text-[#B5CBD0] md:inline-flex">
                  <Command className="h-2.5 w-2.5" strokeWidth={1.75} />K
                </kbd>
              </button>
              {headerAction}
              <NotificationBell theme="teacher" />
            </div>
          </div>
        </header>

        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>

      {/* Cmd/Ctrl+K Command Palette */}
      <AnimatePresence>
        {paletteOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 sm:pt-24"
            role="dialog"
            aria-modal="true"
            aria-label="Teacher workspace command search"
            onClick={(event) => {
              if (event.target === event.currentTarget) closePalette();
            }}
          >
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
              transition={{
                duration: shouldReduceMotion ? 0 : TEACHER_MOTION.fastSec,
                ease: TEACHER_MOTION.easeOutExpo,
              }}
              className="teacher-glass-surface w-full max-w-xl overflow-hidden rounded-[18px] border border-[#1F5563] text-[#FBF6E9] shadow-2xl"
            >
              <div className="flex items-center gap-3 border-b border-[#1F5563] px-4 py-3">
                <Search className="h-4 w-4 shrink-0 text-[#B5CBD0]" strokeWidth={1.75} />
                <input
                  ref={paletteInputRef}
                  type="text"
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder="Jump to a student, USN, subject code, or view..."
                  aria-label="Search students, USNs, subject codes, or pages"
                  className="h-8 w-full bg-transparent text-sm text-[#FBF6E9] placeholder:text-[#B5CBD0]/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={closePalette}
                  aria-label="Close command search"
                  className="rounded-md border border-[#1F5563] px-2 py-0.5 font-mono text-[10px] text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  ESC
                </button>
              </div>

              <div className="max-h-[380px] overflow-y-auto p-3">
                <div>
                  <p className="teacher-section-label px-2 py-1.5 text-[#B5CBD0]/80">
                    Assigned Students {paletteLoading ? "· Loading..." : ""}
                  </p>
                  {filteredStudents.length === 0 ? (
                    <p className="px-2 py-3 text-xs text-[#B5CBD0]">
                      {paletteLoading
                        ? "Fetching assigned student cohort..."
                        : "No matching students in your assigned subjects."}
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {filteredStudents.map((s) => (
                        <button
                          key={`${s.student_id}-${s.subject_id}`}
                          type="button"
                          onClick={() => handleSelectStudent(s.student_id, s.subject_id)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors duration-150 hover:bg-[#124855] focus-visible:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#062229] font-grotesk text-[11px] font-semibold text-[#FBF6E9]">
                              {getInitials(s.student_name)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#FBF6E9]">
                                {s.student_name}
                              </p>
                              <p className="teacher-tabular truncate font-mono text-[11px] text-[#B5CBD0]">
                                {s.usn} · {s.subject_code} · Att {Number(s.attendance_pct).toFixed(0)}%
                              </p>
                            </div>
                          </div>
                          <RiskPill band={s.risk_band} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {filteredNav.length > 0 && (
                  <div className="mt-3 border-t border-[#1F5563] pt-3">
                    <p className="teacher-section-label px-2 py-1.5 text-[#B5CBD0]/80">
                      Workspace Views
                    </p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {filteredNav.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.href}
                            type="button"
                            onClick={() => {
                              closePalette();
                              router.push(item.href);
                            }}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
