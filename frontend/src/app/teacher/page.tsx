"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  HeartHandshake,
  PanelRightOpen,
  Plus,
  Search,
  Sliders,
  X,
} from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { RiskPill } from "@/components/RiskPill";
import { StudentDetailDrawer } from "@/components/teacher/StudentDetailDrawer";
import { apiFetch } from "@/lib/api";
import {
  TEACHER_MOTION,
  formatTeacherFactorLabel,
  getInitials,
} from "@/styles/teacherTokens";

function IvoryRiskBadge({ band }: { band: string }) {
  const b = (band || "").toLowerCase();
  if (b === "high") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#072A33] px-2.5 py-0.5 text-xs font-semibold text-[#FBF6E9]">
        High risk
      </span>
    );
  }
  if (b === "watch") {
    return (
      <span className="inline-flex items-center rounded-full border border-[#072A33]/35 px-2.5 py-0.5 text-xs font-semibold text-[#072A33]">
        Watch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#F4B223] px-2.5 py-0.5 text-xs font-semibold text-[#072A33]">
      On track
    </span>
  );
}

export default function TeacherOverviewPage() {
  const shouldReduceMotion = useReducedMotion();

  const [dash, setDash] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [riskFilter, setRiskFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("risk_probability");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  // Selected student for THE ONE Ivory Detail Panel
  const [selectedRow, setSelectedRow] = useState<any>(null);
  const [simAtt, setSimAtt] = useState(85);
  const [simIa, setSimIa] = useState(18);
  const [simCw, setSimCw] = useState(18);
  const [simResult, setSimResult] = useState<any>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  // Right-side glass Student Detail Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Assign / Propose Intervention Modal (reusing POST /interventions contract)
  const [ivModalOpen, setIvModalOpen] = useState(false);
  const [ivTargetKey, setIvTargetKey] = useState("");
  const [ivType, setIvType] = useState("Remedial classes");
  const [ivPriority, setIvPriority] = useState<"low" | "medium" | "high" | "urgent">("high");
  const [ivReason, setIvReason] = useState("");
  const [ivFollowUpDate, setIvFollowUpDate] = useState("");
  const [ivTaskTitle, setIvTaskTitle] = useState("");
  const [ivAssignNow, setIvAssignNow] = useState(true);
  const [ivSaving, setIvSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const selectStudentForPanel = useCallback((row: any) => {
    setSelectedRow(row);
    setSimAtt(Math.round(row.attendance_pct ?? 75));
    setSimIa(Math.round(row.ia_component_25 ?? 12));
    setSimCw(Math.round(row.coursework_total_25 ?? 12));
    setSimResult(null);
    setSimError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        page_size: "12",
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      if (subjectFilter) qs.set("subject_id", subjectFilter);
      if (riskFilter) qs.set("risk_band", riskFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await apiFetch(`/teachers/me/dashboard?${qs.toString()}`);
      setDash(res);
      if (res?.items?.length > 0) {
        setSelectedRow((prev: any) => {
          const match = prev
            ? res.items.find(
                (it: any) => it.student_id === prev.student_id && it.subject_id === prev.subject_id
              )
            : null;
          const next = match || res.items[0];
          if (!prev || !match) {
            setSimAtt(Math.round(next.attendance_pct ?? 75));
            setSimIa(Math.round(next.ia_component_25 ?? 12));
            setSimCw(Math.round(next.coursework_total_25 ?? 12));
            setSimResult(null);
            setSimError(null);
          }
          return next;
        });
      } else {
        setSelectedRow(null);
      }
    } catch (err: any) {
      setLoadError(err.message || "Unable to load cohort dashboard");
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, subjectFilter, riskFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  // Handle query link from Command Search (?studentId=...&subjectId=...)
  const handleSelectFromSearch = useCallback(
    async (studentId: number, subjectId: number) => {
      const localMatch = (dash?.items || []).find(
        (it: any) => it.student_id === studentId && it.subject_id === subjectId
      );
      if (localMatch) {
        selectStudentForPanel(localMatch);
        setDrawerOpen(true);
        return;
      }
      try {
        const res = await apiFetch(
          `/teachers/me/dashboard?page=1&page_size=100&subject_id=${subjectId}`
        );
        const found = (res?.items || []).find(
          (it: any) => it.student_id === studentId && it.subject_id === subjectId
        );
        if (found) {
          selectStudentForPanel(found);
          setDrawerOpen(true);
        }
      } catch {
        // Ignore silent deep link error
      }
    },
    [dash?.items, selectStudentForPanel]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const sid = Number(params.get("studentId"));
    const subId = Number(params.get("subjectId"));
    if (sid && subId) {
      handleSelectFromSearch(sid, subId);
    }
  }, [handleSelectFromSearch]);

  useEffect(() => {
    if (!ivModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIvModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ivModalOpen]);

  const runSimulation = async (
    nextAtt = simAtt,
    nextIa = simIa,
    nextCw = simCw
  ) => {
    if (!selectedRow || simLoading) return;
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await apiFetch("/predictions/what-if", {
        method: "POST",
        body: JSON.stringify({
          student_id: selectedRow.student_id,
          subject_id: selectedRow.subject_id,
          attendance_pct: nextAtt,
          ia_component_25: nextIa,
          coursework_total_25: nextCw,
          ia_trend: selectedRow.trend_delta || 0,
        }),
      });
      setSimResult(res);
    } catch (err: any) {
      setSimError(err.message || "Unable to run simulation");
    } finally {
      setSimLoading(false);
    }
  };

  const openInterventionModalFor = (targetRow?: any) => {
    const row = targetRow || selectedRow;
    if (row) {
      setIvTargetKey(`${row.student_id}:${row.subject_id}`);
      setIvPriority(row.risk_band === "High" ? "high" : "medium");
      setIvReason(
        `Targeted academic support in ${row.subject_code}: ${formatTeacherFactorLabel(
          row.top_factor
        )} (attendance ${Number(row.attendance_pct).toFixed(1)}%).`
      );
    } else {
      setIvTargetKey("");
      setIvReason("");
    }
    setIvModalOpen(true);
  };

  const submitIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen =
      (ivTargetKey
        ? (dash?.items || []).find((it: any) => `${it.student_id}:${it.subject_id}` === ivTargetKey)
        : null) ||
      selectedRow ||
      dash?.items?.[0];
    if (!chosen) return;
    setIvSaving(true);
    try {
      await apiFetch("/interventions", {
        method: "POST",
        body: JSON.stringify({
          student_id: chosen.student_id,
          subject_id: chosen.subject_id,
          intervention_type: ivType,
          priority: ivPriority,
          reason:
            ivReason.trim() ||
            `Academic support plan for ${chosen.subject_code} (${chosen.top_factor})`,
          follow_up_date: ivFollowUpDate || null,
          assign_immediately: ivAssignNow,
          tasks: ivTaskTitle.trim()
            ? [
                {
                  title: ivTaskTitle.trim(),
                  due_date: ivFollowUpDate || null,
                },
              ]
            : [],
        }),
      });
      setIvModalOpen(false);
      setIvReason("");
      setIvTaskTitle("");
      setIvFollowUpDate("");
      setIvTargetKey("");
      setToast(
        `${ivAssignNow ? "Intervention assigned" : "Intervention proposed"} for ${
          chosen.student_name
        } (${chosen.subject_code}).`
      );
      load();
    } catch (err: any) {
      setToast(err.message || "Unable to create intervention");
    } finally {
      setIvSaving(false);
    }
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  const items = dash?.items || [];
  const totalPages = dash ? Math.max(1, Math.ceil(dash.total / dash.page_size)) : 1;

  const workingPct = useMemo(() => {
    if (!dash?.kpis || !dash.kpis.total_interventions) return null;
    return Math.round((dash.kpis.interventions_working / dash.kpis.total_interventions) * 100);
  }, [dash]);

  const subtitleText = dash
    ? `${dash.kpis.high_attention} students need priority attention · ${dash.kpis.watchlist} on watchlist across ${dash.assigned_subjects?.length ?? 0} assigned subjects`
    : "Subject-scoped academic early warning radar";

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.key === "ArrowDown" && index < items.length - 1) {
      event.preventDefault();
      selectStudentForPanel(items[index + 1]);
    } else if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      selectStudentForPanel(items[index - 1]);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectStudentForPanel(items[index]);
    }
  };

  return (
    <TeacherShell
      heroHeader
      title={dash ? `Good morning, ${dash.teacher.full_name}` : "Classroom Intelligence"}
      subtitle={subtitleText}
      onSelectStudentFromSearch={handleSelectFromSearch}
      headerAction={
        <button
          type="button"
          onClick={() => openInterventionModalFor(selectedRow)}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] focus-visible:ring-offset-2 focus-visible:ring-offset-[#072A33]"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          <span>New intervention</span>
        </button>
      }
    >
      {toast && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-[18px] border border-[#F4B223]/55 bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notice"
            className="rounded p-1 text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-4 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          {loadError}
        </div>
      )}

      {/* Four KPI Cards (Actual backend metrics only — no fabricated deltas or sparklines) */}
      <section aria-label="Cohort summary metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <p className="teacher-section-label text-[#B5CBD0]">High risk</p>
            <span className="rounded-full bg-[#FBF6E9] px-2 py-0.5 text-[10px] font-semibold text-[#072A33]">
              Priority
            </span>
          </div>
          <p className="teacher-tabular mt-3 font-grotesk text-[44px] font-semibold leading-none text-[#FBF6E9]">
            {dash ? dash.kpis.high_attention : "—"}
          </p>
          <p className="mt-2 text-xs text-[#B5CBD0]">Enrolments requiring early check-in</p>
        </div>

        <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <p className="teacher-section-label text-[#B5CBD0]">Watchlist</p>
            <span className="rounded-full border border-[#B5CBD0]/50 px-2 py-0.5 text-[10px] font-medium text-[#FBF6E9]">
              Monitor
            </span>
          </div>
          <p className="teacher-tabular mt-3 font-grotesk text-[44px] font-semibold leading-none text-[#FBF6E9]">
            {dash ? dash.kpis.watchlist : "—"}
          </p>
          <p className="mt-2 text-xs text-[#B5CBD0]">Attendance or IA momentum dips</p>
        </div>

        <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <p className="teacher-section-label text-[#B5CBD0]">On track</p>
          </div>
          <p className="teacher-tabular mt-3 font-grotesk text-[44px] font-semibold leading-none text-[#FBF6E9]">
            {dash ? dash.kpis.on_track : "—"}
          </p>
          <p className="mt-2 text-xs text-[#B5CBD0]">Meeting current VTU thresholds</p>
        </div>

        <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <p className="teacher-section-label text-[#B5CBD0]">Interventions working</p>
          </div>
          <p className="teacher-tabular mt-3 font-grotesk text-[44px] font-semibold leading-none text-[#F4B223]">
            {workingPct !== null ? `${workingPct}%` : "—"}
          </p>
          <p className="teacher-tabular mt-2 text-xs text-[#B5CBD0]">
            {dash
              ? `${dash.kpis.interventions_working} improving of ${dash.kpis.total_interventions} tracked`
              : "Tracked intervention outcomes"}
          </p>
        </div>
      </section>

      {/* Main Split Workspace: Student Table (Hero) + THE ONE Ivory Detail Panel */}
      <div className="mt-4 grid gap-4 xl:grid-cols-12 xl:items-start">
        {/* Left: Filters + Student Table / Mobile Cards */}
        <div className="min-w-0 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
              <div className="relative min-w-[190px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#B5CBD0]"
                  strokeWidth={1.6}
                />
                <input
                  type="text"
                  aria-label="Filter table by student, USN, or subject"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by student, USN, or subject"
                  className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] pl-9 pr-3 text-sm text-[#FBF6E9] placeholder:text-[#B5CBD0]/60 focus-visible:border-[#F4B223] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>

              <select
                aria-label="Filter by assigned subject"
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <option value="">All assigned subjects</option>
                {(dash?.assigned_subjects || []).map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by risk status"
                value={riskFilter}
                onChange={(e) => {
                  setRiskFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <option value="">All statuses</option>
                <option value="High">High</option>
                <option value="Watch">Watch</option>
                <option value="On track">On track</option>
              </select>
            </div>

            <Link
              href="/teacher/assistant"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1F5563] bg-[#072A33] px-3.5 text-xs font-medium text-[#FBF6E9] transition-colors duration-150 hover:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <Bot className="h-4 w-4 text-[#F4B223]" strokeWidth={1.6} />
              <span>AI Assistant</span>
            </Link>
          </div>

          <section
            aria-label="Assigned student performance roster"
            className="overflow-hidden rounded-[18px] border border-[#1F5563] bg-[#0C3A46]"
          >
            {/* Desktop & Tablet Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#1F5563] bg-[#062229] text-xs font-medium text-[#B5CBD0]">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("student_name")}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Student</span>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Subject
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Primary risk reason
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("risk_probability")}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Risk</span>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("attendance_pct")}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Attendance</span>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F5563]/65">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-xs text-[#B5CBD0]">
                        Loading assigned student records...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-xs text-[#B5CBD0]">
                        No matching student enrolments found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    items.map((row: any, index: number) => {
                      const isSelected =
                        selectedRow &&
                        selectedRow.student_id === row.student_id &&
                        selectedRow.subject_id === row.subject_id;
                      const primaryReason =
                        row.explanations?.[0]?.plain_english ||
                        `${formatTeacherFactorLabel(row.top_factor)} (${
                          row.attendance_pct < 75
                            ? `${Number(row.attendance_pct).toFixed(0)}% attendance`
                            : `IA ${row.ia_component_25}/25`
                        })`;

                      return (
                        <tr
                          key={`${row.student_id}-${row.subject_id}`}
                          tabIndex={0}
                          aria-selected={Boolean(isSelected)}
                          aria-label={`Select ${row.student_name} in ${row.subject_code}`}
                          onClick={() => selectStudentForPanel(row)}
                          onKeyDown={(e) => handleRowKeyDown(e, index)}
                          className={`cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4B223] ${
                            isSelected
                              ? "bg-[#124855] shadow-[inset_3px_0_0_#F4B223]"
                              : "hover:bg-[#124855]/80"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-grotesk text-xs font-semibold ${
                                  isSelected
                                    ? "bg-[#FBF6E9] text-[#072A33]"
                                    : "bg-[#062229] text-[#FBF6E9]"
                                }`}
                              >
                                {getInitials(row.student_name)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-[#FBF6E9]">
                                  {row.student_name}
                                </p>
                                <p className="teacher-tabular font-mono text-[11px] text-[#B5CBD0]">
                                  {row.usn}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-mono text-xs font-semibold text-[#FBF6E9]">
                              {row.subject_code}
                            </span>
                            <p className="text-[11px] text-[#B5CBD0]">Year {row.year}</p>
                          </td>
                          <td className="max-w-[230px] px-3 py-3 text-xs text-[#B5CBD0]">
                            <p className="line-clamp-2 leading-snug">{primaryReason}</p>
                          </td>
                          <td className="teacher-tabular px-3 py-3 text-right font-mono text-xs font-semibold text-[#FBF6E9]">
                            {typeof row.risk_probability === "number"
                              ? `${Math.round(row.risk_probability * 100)}%`
                              : "—"}
                          </td>
                          <td className="px-3 py-3">
                            <RiskPill band={row.risk_band} />
                          </td>
                          <td className="teacher-tabular px-4 py-3 text-right font-mono text-xs">
                            <span
                              className={
                                row.attendance_pct < 75
                                  ? "font-semibold text-[#FBF6E9]"
                                  : "text-[#B5CBD0]"
                              }
                            >
                              {Number(row.attendance_pct).toFixed(1)}%
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards (<768px) */}
            <div className="divide-y divide-[#1F5563]/70 md:hidden">
              {loading ? (
                <div className="px-4 py-10 text-center text-xs text-[#B5CBD0]">
                  Loading assigned student records...
                </div>
              ) : items.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-[#B5CBD0]">
                  No matching student enrolments found.
                </div>
              ) : (
                items.map((row: any) => {
                  const isSelected =
                    selectedRow &&
                    selectedRow.student_id === row.student_id &&
                    selectedRow.subject_id === row.subject_id;
                  return (
                    <button
                      key={`${row.student_id}-${row.subject_id}`}
                      type="button"
                      onClick={() => selectStudentForPanel(row)}
                      className={`flex w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4B223] ${
                        isSelected ? "bg-[#124855]" : "hover:bg-[#124855]/70"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#062229] font-grotesk text-xs font-semibold text-[#FBF6E9]">
                            {getInitials(row.student_name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#FBF6E9]">
                              {row.student_name}
                            </p>
                            <p className="teacher-tabular font-mono text-[11px] text-[#B5CBD0]">
                              {row.usn} · {row.subject_code}
                            </p>
                          </div>
                        </div>
                        <RiskPill band={row.risk_band} />
                      </div>
                      <div className="teacher-tabular flex items-center justify-between text-xs text-[#B5CBD0]">
                        <span>{formatTeacherFactorLabel(row.top_factor)}</span>
                        <span className="font-mono font-semibold text-[#FBF6E9]">
                          Att {Number(row.attendance_pct).toFixed(0)}% · Risk{" "}
                          {Math.round((row.risk_probability ?? 0) * 100)}%
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-[#1F5563] px-4 py-3 text-xs text-[#B5CBD0]">
              <span className="teacher-tabular">
                Page {page} of {totalPages} · {dash?.total || 0} enrolments
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F5563] transition-colors duration-150 hover:bg-[#124855] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  aria-label="Next page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F5563] transition-colors duration-150 hover:bg-[#124855] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right: THE ONE Ivory Selected Student Detail Panel */}
        <div className="min-w-0 xl:sticky xl:top-[84px] xl:col-span-5">
          {selectedRow ? (
            <motion.section
              key={`${selectedRow.student_id}-${selectedRow.subject_id}`}
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: shouldReduceMotion ? 0 : TEACHER_MOTION.panelSec,
                ease: TEACHER_MOTION.easeOutExpo,
              }}
              aria-label="Selected student risk explanation panel"
              className="rounded-[18px] bg-[#FBF6E9] p-5 text-[#072A33] shadow-sm sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#072A33]/15 pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <IvoryRiskBadge band={selectedRow.risk_band} />
                    <span className="font-mono text-xs font-semibold text-[#3F5F68]">
                      {selectedRow.subject_code} · Year {selectedRow.year}
                    </span>
                  </div>
                  <h2 className="mt-2 truncate font-grotesk text-[24px] font-semibold leading-tight text-[#072A33]">
                    {selectedRow.student_name}
                  </h2>
                  <p className="teacher-tabular mt-0.5 font-mono text-xs text-[#3F5F68]">
                    {selectedRow.usn} · {selectedRow.subject_name}
                  </p>
                </div>

                <div className="text-right">
                  <p className="teacher-section-label text-[#3F5F68]">Risk</p>
                  <p className="teacher-tabular font-grotesk text-[28px] font-semibold leading-tight text-[#072A33]">
                    {typeof selectedRow.risk_probability === "number"
                      ? `${Math.round(selectedRow.risk_probability * 100)}%`
                      : "—"}
                  </p>
                </div>
              </div>

              {/* Snapshot Row */}
              <div className="mt-4 grid grid-cols-3 divide-x divide-[#072A33]/15 rounded-xl border border-[#072A33]/15 bg-[#072A33]/[0.04] py-2.5 text-center">
                <div className="px-2">
                  <p className="text-[11px] font-medium text-[#3F5F68]">Attendance</p>
                  <p className="teacher-tabular mt-0.5 font-mono text-base font-semibold text-[#072A33]">
                    {Number(selectedRow.attendance_pct).toFixed(1)}%
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[11px] font-medium text-[#3F5F68]">IA (/25)</p>
                  <p className="teacher-tabular mt-0.5 font-mono text-base font-semibold text-[#072A33]">
                    {selectedRow.ia_component_25}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[11px] font-medium text-[#3F5F68]">Coursework</p>
                  <p className="teacher-tabular mt-0.5 font-mono text-base font-semibold text-[#072A33]">
                    {selectedRow.coursework_total_25}/25
                  </p>
                </div>
              </div>

              {selectedRow.missing_signals && selectedRow.missing_signals.length > 0 && (
                <p className="mt-3 rounded-lg border border-[#072A33]/20 bg-[#072A33]/[0.05] px-3 py-2 text-xs text-[#3F5F68]">
                  <strong className="font-semibold text-[#072A33]">Data completeness:</strong>{" "}
                  {selectedRow.missing_signals.join(" · ")}
                </p>
              )}

              {/* Actual Backend SHAP Explanations */}
              <div className="mt-5">
                <div className="flex items-center justify-between">
                  <p className="teacher-section-label text-[#3F5F68]">SHAP Contributing Factors</p>
                  <span className="text-[11px] text-[#3F5F68]">
                    {selectedRow.confidence_label} confidence · {selectedRow.data_sufficiency}
                  </span>
                </div>

                {(selectedRow.explanations || []).length === 0 ? (
                  <p className="mt-2.5 rounded-xl border border-[#072A33]/15 px-3.5 py-3 text-xs text-[#3F5F68]">
                    SHAP explanation vectors are unavailable for this record.
                  </p>
                ) : (
                  <ul className="mt-2.5 space-y-2">
                    {selectedRow.explanations.slice(0, 4).map((ex: any, idx: number) => {
                      const increasesRisk = ex.direction === "increases_risk";
                      return (
                        <li
                          key={`${ex.feature}-${idx}`}
                          className="rounded-xl border border-[#072A33]/15 bg-white/60 px-3.5 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#072A33]">
                              {formatTeacherFactorLabel(ex.feature)}
                            </span>
                            <span className="teacher-tabular inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#3F5F68]">
                              {increasesRisk ? (
                                <ArrowUpRight className="h-3.5 w-3.5 text-[#072A33]" strokeWidth={1.75} />
                              ) : (
                                <ArrowDownRight className="h-3.5 w-3.5 text-[#3F5F68]" strokeWidth={1.75} />
                              )}
                              {ex.shap_contribution >= 0
                                ? `+${Number(ex.shap_contribution).toFixed(2)}`
                                : Number(ex.shap_contribution).toFixed(2)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#3F5F68]">
                            {ex.plain_english}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Interactive Backend What-If Simulation */}
              <div className="mt-5 rounded-xl border border-[#072A33]/15 bg-[#072A33]/[0.05] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-[#072A33]" strokeWidth={1.75} />
                    <p className="teacher-section-label text-[#072A33]">What-if Simulation</p>
                  </div>
                  <button
                    type="button"
                    disabled={simLoading}
                    onClick={() => runSimulation()}
                    className="inline-flex h-8 items-center rounded-lg border border-[#072A33]/30 bg-[#072A33] px-3 text-xs font-semibold text-[#FBF6E9] transition-colors duration-150 hover:bg-[#0C3A46] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    {simLoading ? "Simulating..." : "Recalculate"}
                  </button>
                </div>

                <div className="mt-3 space-y-2.5 text-xs">
                  <div>
                    <div className="flex justify-between font-medium text-[#072A33]">
                      <label htmlFor="overview-sim-att">Attendance target (%)</label>
                      <span className="teacher-tabular font-mono font-semibold">{simAtt}%</span>
                    </div>
                    <input
                      id="overview-sim-att"
                      type="range"
                      min={0}
                      max={100}
                      value={simAtt}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setSimAtt(val);
                      }}
                      className="mt-1 w-full accent-[#072A33]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] font-medium text-[#3F5F68]">
                        <label htmlFor="overview-sim-ia">IA (/25)</label>
                        <span className="teacher-tabular font-mono font-semibold text-[#072A33]">
                          {simIa}
                        </span>
                      </div>
                      <input
                        id="overview-sim-ia"
                        type="range"
                        min={0}
                        max={25}
                        value={simIa}
                        onChange={(e) => setSimIa(Number(e.target.value))}
                        className="mt-1 w-full accent-[#072A33]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] font-medium text-[#3F5F68]">
                        <label htmlFor="overview-sim-cw">Coursework (/25)</label>
                        <span className="teacher-tabular font-mono font-semibold text-[#072A33]">
                          {simCw}
                        </span>
                      </div>
                      <input
                        id="overview-sim-cw"
                        type="range"
                        min={0}
                        max={25}
                        value={simCw}
                        onChange={(e) => setSimCw(Number(e.target.value))}
                        className="mt-1 w-full accent-[#072A33]"
                      />
                    </div>
                  </div>
                </div>

                {simError && (
                  <p role="alert" className="mt-2.5 text-xs font-medium text-[#072A33]">
                    {simError}
                  </p>
                )}

                {simResult && (
                  <div className="mt-3 rounded-lg border border-[#072A33]/20 bg-[#FBF6E9] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <IvoryRiskBadge band={simResult.risk_band} />
                      <span className="teacher-tabular font-mono font-semibold text-[#072A33]">
                        {Math.round((simResult.risk_probability ?? 0) * 100)}% risk · Est.{" "}
                        {simResult.predicted_final_score}/100
                      </span>
                    </div>
                    {simResult.academic_rule_check && (
                      <p className="mt-1.5 text-[11px] text-[#3F5F68]">
                        Projected grade:{" "}
                        <strong className="text-[#072A33]">
                          {simResult.academic_rule_check.projected_grade_at_estimated_score}
                        </strong>{" "}
                        ·{" "}
                        {simResult.academic_rule_check.attendance_eligible_direct
                          ? "Meets attendance eligibility"
                          : "Below direct attendance threshold"}
                      </p>
                    )}
                    <p className="mt-1 text-[10px] leading-snug text-[#3F5F68]">
                      {simResult.disclaimer}
                    </p>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openInterventionModalFor(selectedRow)}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#072A33]"
                >
                  <HeartHandshake className="h-4 w-4" strokeWidth={1.75} />
                  <span>Assign intervention</span>
                </button>
                <button
                  ref={drawerTriggerRef}
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#072A33]/30 px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#072A33]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#072A33]"
                >
                  <PanelRightOpen className="h-4 w-4" strokeWidth={1.75} />
                  <span>Academic drawer</span>
                </button>
              </div>
            </motion.section>
          ) : (
            <section className="rounded-[18px] bg-[#FBF6E9] p-6 text-[#072A33]">
              <p className="teacher-section-label text-[#3F5F68]">Selected Student</p>
              <p className="mt-2 text-sm font-medium">
                {loading
                  ? "Loading student explanation..."
                  : "Select any student from the roster to inspect SHAP factors and run simulations."}
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Department Class-Level Baseline Summary */}
      <section className="mt-6 overflow-hidden rounded-[18px] border border-[#1F5563] bg-[#0C3A46]">
        <div className="border-b border-[#1F5563] px-5 py-4">
          <p className="teacher-section-label text-[#B5CBD0]">Department Baselines</p>
          <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
            Subject-Level Performance Summary
          </h2>
          <p className="mt-0.5 text-xs text-[#B5CBD0]">
            Aggregate-only baselines outside your directly assigned subjects
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F5563] bg-[#062229] text-[#B5CBD0]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Subject</th>
                <th className="px-4 py-2.5 font-medium">Scope</th>
                <th className="px-4 py-2.5 text-right font-medium">Class avg</th>
                <th className="px-4 py-2.5 text-right font-medium">Attendance avg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F5563]/60">
              {(dash?.department_class_summaries || []).slice(0, 10).map((cs: any) => (
                <tr key={cs.subject_id}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#FBF6E9]">{cs.code}</td>
                  <td className="px-4 py-2.5 text-[#FBF6E9]">{cs.name}</td>
                  <td className="px-4 py-2.5 text-[#B5CBD0]">
                    {cs.is_assigned ? "Assigned" : "Summary only"}
                  </td>
                  <td className="teacher-tabular px-4 py-2.5 text-right font-mono text-[#FBF6E9]">
                    {cs.class_avg_marks}/100
                  </td>
                  <td className="teacher-tabular px-4 py-2.5 text-right font-mono text-[#B5CBD0]">
                    {Number(cs.class_avg_attendance_pct).toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right-side Glass Student Detail Drawer */}
      <StudentDetailDrawer
        open={drawerOpen}
        studentContext={selectedRow}
        returnFocusRef={drawerTriggerRef}
        onClose={() => setDrawerOpen(false)}
        onAssignIntervention={(ctx) => openInterventionModalFor(ctx)}
      />

      {/* Create / Assign Intervention Modal */}
      {ivModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Assign Academic Intervention"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIvModalOpen(false);
          }}
        >
          <form
            onSubmit={submitIntervention}
            className="teacher-glass-surface w-full max-w-lg rounded-[18px] border border-[#1F5563] p-6 text-[#FBF6E9] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
              <div>
                <p className="teacher-section-label text-[#B5CBD0]">Early Support Workflow</p>
                <h3 className="mt-1 font-grotesk text-lg font-semibold">Assign Intervention</h3>
              </div>
              <button
                type="button"
                onClick={() => setIvModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1.5 hover:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <label htmlFor="iv-student-select" className="block font-medium text-[#B5CBD0]">
                  Target student enrolment
                </label>
                <select
                  id="iv-student-select"
                  value={
                    ivTargetKey ||
                    (selectedRow
                      ? `${selectedRow.student_id}:${selectedRow.subject_id}`
                      : items[0]
                      ? `${items[0].student_id}:${items[0].subject_id}`
                      : "")
                  }
                  onChange={(e) => setIvTargetKey(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  {items.map((it: any) => (
                    <option
                      key={`${it.student_id}:${it.subject_id}`}
                      value={`${it.student_id}:${it.subject_id}`}
                    >
                      {it.student_name} ({it.usn}) — {it.subject_code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="iv-type-select" className="block font-medium text-[#B5CBD0]">
                    Intervention type
                  </label>
                  <select
                    id="iv-type-select"
                    value={ivType}
                    onChange={(e) => setIvType(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <option>Remedial classes</option>
                    <option>1-on-1 faculty mentoring</option>
                    <option>Attendance improvement plan</option>
                    <option>Assignment &amp; quiz scaffolding</option>
                    <option>Peer study circle</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="iv-priority-select" className="block font-medium text-[#B5CBD0]">
                    Priority
                  </label>
                  <select
                    id="iv-priority-select"
                    value={ivPriority}
                    onChange={(e) => setIvPriority(e.target.value as any)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="iv-reason" className="block font-medium text-[#B5CBD0]">
                  Academic concern &amp; rationale
                </label>
                <textarea
                  id="iv-reason"
                  rows={3}
                  required
                  value={ivReason}
                  onChange={(e) => setIvReason(e.target.value)}
                  placeholder="Describe the observed attendance or IA gap and support objective..."
                  className="mt-1 w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="iv-task-title" className="block font-medium text-[#B5CBD0]">
                    First action task (optional)
                  </label>
                  <input
                    id="iv-task-title"
                    type="text"
                    value={ivTaskTitle}
                    onChange={(e) => setIvTaskTitle(e.target.value)}
                    placeholder="e.g. Complete Module 2 worksheet"
                    className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  />
                </div>
                <div>
                  <label htmlFor="iv-due-date" className="block font-medium text-[#B5CBD0]">
                    Follow-up date
                  </label>
                  <input
                    id="iv-due-date"
                    type="date"
                    value={ivFollowUpDate}
                    onChange={(e) => setIvFollowUpDate(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 py-2.5 text-xs text-[#FBF6E9]">
                <input
                  type="checkbox"
                  checked={ivAssignNow}
                  onChange={(e) => setIvAssignNow(e.target.checked)}
                  className="h-4 w-4 accent-[#F4B223]"
                />
                <span>Approve &amp; assign immediately (notifies student)</span>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIvModalOpen(false)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ivSaving}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {ivSaving
                  ? "Saving..."
                  : ivAssignNow
                  ? "Assign & notify student"
                  : "Save as proposal"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
