"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUpDown, HeartHandshake, PanelRightOpen, Radar, Search } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { RiskPill } from "@/components/RiskPill";
import { StudentDetailDrawer } from "@/components/teacher/StudentDetailDrawer";
import { apiFetch } from "@/lib/api";
import { formatTeacherFactorLabel, getInitials } from "@/styles/teacherTokens";

export default function TeacherStudentsPage() {
  const [dash, setDash] = useState<any>(null);
  const [radar, setRadar] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [riskFilter, setRiskFilter] = useState("");
  const [sortBy, setSortBy] = useState<"risk_probability" | "attendance_pct" | "student_name">(
    "risk_probability"
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [drawerStudent, setDrawerStudent] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const lastClickedRef = useRef<HTMLButtonElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [d, r] = await Promise.all([
        apiFetch("/teachers/me/dashboard?page=1&page_size=100&sort_by=risk_probability&sort_dir=desc"),
        apiFetch("/predictions/radar"),
      ]);
      setDash(d);
      setRadar(r);
    } catch (err: any) {
      setError(err.message || "Unable to load assigned students");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const radarLookup = useMemo(() => {
    const map = new Map<string, any>();
    for (const item of radar?.radar_items || []) {
      map.set(`${item.student_id}-${item.subject_id}`, item);
    }
    return map;
  }, [radar]);

  const filteredRows = useMemo(() => {
    const rows = [...(dash?.items || [])];
    const q = search.trim().toLowerCase();
    const out = rows.filter((row: any) => {
      if (subjectFilter && String(row.subject_id) !== subjectFilter) return false;
      if (riskFilter && row.risk_band.toLowerCase() !== riskFilter.toLowerCase()) return false;
      if (!q) return true;
      return (
        row.student_name.toLowerCase().includes(q) ||
        row.usn.toLowerCase().includes(q) ||
        row.subject_code.toLowerCase().includes(q)
      );
    });

    out.sort((a: any, b: any) => {
      let cmp = 0;
      if (sortBy === "student_name") {
        cmp = a.student_name.localeCompare(b.student_name);
      } else if (sortBy === "attendance_pct") {
        cmp = (a.attendance_pct ?? 0) - (b.attendance_pct ?? 0);
      } else {
        cmp = (a.risk_probability ?? 0) - (b.risk_probability ?? 0);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return out;
  }, [dash, search, subjectFilter, riskFilter, sortBy, sortDir]);

  const toggleSort = (col: "risk_probability" | "attendance_pct" | "student_name") => {
    if (sortBy === col) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  const openStudentDrawer = (ctx: any, triggerEl?: HTMLButtonElement | null) => {
    if (triggerEl) lastClickedRef.current = triggerEl;
    setDrawerStudent(ctx);
    setDrawerOpen(true);
  };

  return (
    <TeacherShell
      title="Students & Early Warning Directory"
      subtitle="Subject-scoped student roster, longitudinal IA/attendance anomaly detection, and academic dossiers"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60" />
          <div className="h-72 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Detected Academic Anomalies */}
          <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F5563] pb-4">
              <div className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-[#F4B223]" strokeWidth={1.75} />
                <div>
                  <p className="teacher-section-label text-[#B5CBD0]">Early Warning Signals</p>
                  <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                    Detected Momentum &amp; Attendance Anomalies
                  </h2>
                </div>
              </div>
              <span className="teacher-tabular font-mono text-xs font-semibold text-[#F4B223]">
                {radar?.anomalies_count ?? 0} flagged
              </span>
            </div>

            {(radar?.anomalies || []).length === 0 ? (
              <p className="py-6 text-xs text-[#B5CBD0]">
                No longitudinal academic anomalies detected across your assigned subjects.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {(radar?.anomalies || []).slice(0, 9).map((a: any) => (
                  <button
                    key={`${a.student_id}-${a.subject_id}`}
                    type="button"
                    onClick={(e) =>
                      openStudentDrawer(
                        {
                          student_id: a.student_id,
                          subject_id: a.subject_id,
                          student_name: a.student_name,
                          usn: a.usn,
                          subject_code: a.subject_code,
                          risk_band: a.risk_band,
                        },
                        e.currentTarget
                      )
                    }
                    className="flex flex-col justify-between rounded-[14px] border border-[#1F5563] bg-[#072A33] p-4 text-left transition-colors duration-150 hover:border-[#F4B223]/55 hover:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <div className="w-full">
                      <div className="flex items-center justify-between gap-2">
                        <span className="teacher-tabular font-mono text-xs font-semibold text-[#FBF6E9]">
                          {a.usn}
                        </span>
                        <RiskPill band={a.risk_band} />
                      </div>
                      <p className="mt-1.5 font-grotesk text-sm font-semibold text-[#FBF6E9]">
                        {a.student_name}
                      </p>
                      <p className="teacher-tabular mt-0.5 font-mono text-xs text-[#B5CBD0]">
                        {a.subject_code} · Att {Number(a.attendance_pct).toFixed(1)}%
                      </p>
                      <ul className="mt-3 space-y-1 text-xs text-[#FBF6E9]/90">
                        {(a.anomaly_flags || []).map((f: string, idx: number) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B5CBD0]"
                              strokeWidth={1.6}
                            />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {a.timeline && a.timeline.length > 0 && (
                      <div className="mt-4 w-full border-t border-[#1F5563] pt-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-[#B5CBD0]">
                          Stage progression
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {a.timeline.map((pt: any, idx: number) => (
                            <span
                              key={idx}
                              className="teacher-tabular rounded-md border border-[#1F5563] bg-[#0C3A46] px-2 py-0.5 font-mono text-[11px] text-[#FBF6E9]"
                            >
                              {pt.stage}: {pt.score}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#B5CBD0]"
                  strokeWidth={1.6}
                />
                <input
                  type="text"
                  aria-label="Search students by name, USN, or subject code"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search students by name, USN, or subject..."
                  className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] pl-9 pr-3 text-sm text-[#FBF6E9] placeholder:text-[#B5CBD0]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>

              <select
                aria-label="Filter directory by subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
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
                aria-label="Filter directory by risk band"
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <option value="">All risk bands</option>
                <option value="High">High</option>
                <option value="Watch">Watch</option>
                <option value="On track">On track</option>
              </select>
            </div>

            <span className="teacher-tabular font-mono text-xs text-[#B5CBD0]">
              {filteredRows.length} scoped enrolments
            </span>
          </div>

          {/* Complete Student Roster Table */}
          <section className="overflow-hidden rounded-[18px] border border-[#1F5563] bg-[#0C3A46]">
            <div className="border-b border-[#1F5563] px-5 py-4">
              <p className="teacher-section-label text-[#B5CBD0]">Scoped Enrolments</p>
              <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
                Student Academic &amp; Confidence Roster
              </h2>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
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
                      Status
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("risk_probability")}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Risk %</span>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("attendance_pct")}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Att %</span>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      IA / CW
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Primary driver &amp; confidence
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Dossier
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F5563]/60">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-xs text-[#B5CBD0]">
                        No student records match the active filters.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row: any) => {
                      const radarMeta = radarLookup.get(`${row.student_id}-${row.subject_id}`);
                      return (
                        <tr
                          key={`${row.student_id}-${row.subject_id}`}
                          className="transition-colors duration-150 hover:bg-[#124855]"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#062229] font-grotesk text-[11px] font-semibold text-[#FBF6E9]">
                                {getInitials(row.student_name)}
                              </span>
                              <div>
                                <p className="font-medium text-[#FBF6E9]">{row.student_name}</p>
                                <p className="teacher-tabular font-mono text-[11px] text-[#B5CBD0]">
                                  {row.usn}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold text-[#FBF6E9]">
                            {row.subject_code}
                          </td>
                          <td className="px-3 py-3">
                            <RiskPill band={row.risk_band} />
                          </td>
                          <td className="teacher-tabular px-3 py-3 text-right font-mono font-semibold text-[#FBF6E9]">
                            {Math.round((row.risk_probability ?? 0) * 100)}%
                          </td>
                          <td className="teacher-tabular px-3 py-3 text-right font-mono text-[#B5CBD0]">
                            {Number(row.attendance_pct).toFixed(1)}%
                          </td>
                          <td className="teacher-tabular px-3 py-3 text-right font-mono text-[#B5CBD0]">
                            {row.ia_component_25}/25 · {row.coursework_total_25}/25
                          </td>
                          <td className="max-w-[240px] px-3 py-3 text-[#B5CBD0]">
                            <p className="truncate font-medium text-[#FBF6E9]">
                              {formatTeacherFactorLabel(row.top_factor)}
                            </p>
                            <p className="truncate text-[11px]">
                              {row.confidence_label} ({row.data_sufficiency})
                              {radarMeta?.recommended_action
                                ? ` · ${radarMeta.recommended_action}`
                                : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => openStudentDrawer(row, e.currentTarget)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-[11px] font-medium text-[#FBF6E9] transition-colors duration-150 hover:border-[#F4B223] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                            >
                              <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                              <span>Inspect</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Roster Cards */}
            <div className="divide-y divide-[#1F5563]/60 md:hidden">
              {filteredRows.map((row: any) => (
                <div key={`${row.student_id}-${row.subject_id}`} className="space-y-2 p-4 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-grotesk text-sm font-semibold text-[#FBF6E9]">
                        {row.student_name}
                      </p>
                      <p className="teacher-tabular font-mono text-[11px] text-[#B5CBD0]">
                        {row.usn} · {row.subject_code}
                      </p>
                    </div>
                    <RiskPill band={row.risk_band} />
                  </div>
                  <div className="teacher-tabular flex flex-wrap justify-between gap-2 font-mono text-[11px] text-[#B5CBD0]">
                    <span>Att {Number(row.attendance_pct).toFixed(1)}%</span>
                    <span>
                      IA {row.ia_component_25}/25 · CW {row.coursework_total_25}/25
                    </span>
                    <span className="font-semibold text-[#FBF6E9]">
                      Risk {Math.round((row.risk_probability ?? 0) * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-[#B5CBD0]">
                      {formatTeacherFactorLabel(row.top_factor)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => openStudentDrawer(row, e.currentTarget)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-[11px] font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    >
                      <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                      <span>Open dossier</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      <StudentDetailDrawer
        open={drawerOpen}
        studentContext={drawerStudent}
        returnFocusRef={lastClickedRef}
        onClose={() => setDrawerOpen(false)}
      />
    </TeacherShell>
  );
}
