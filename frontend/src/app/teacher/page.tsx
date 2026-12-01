"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  Bot,
  ChevronLeft,
  ChevronRight,
  HeartHandshake,
  Plus,
  Search,
  Sliders,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TeacherShell } from "@/components/TeacherShell";
import { RiskPill } from "@/components/RiskPill";
import { apiFetch } from "@/lib/api";

const FEATURE_LABELS: Record<string, string> = {
  attendance_pct: "Subject attendance",
  coursework_total_25: "Coursework (/25)",
  ia_component_25: "IA component (/25)",
  ia_trend: "IA1→IA2 trend",
  is_lab: "Lab indicator",
};

function formatFeatureLabel(raw: string): string {
  const key = raw.toLowerCase().replace(/\s+/g, "_");
  if (FEATURE_LABELS[key]) return FEATURE_LABELS[key];
  return raw.replace(/_/g, " ");
}

export default function TeacherOverviewPage() {
  const [dash, setDash] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [riskFilter, setRiskFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("risk_probability");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [selectedRow, setSelectedRow] = useState<any>(null);
  const [simAtt, setSimAtt] = useState(85);
  const [simIa, setSimIa] = useState(18);
  const [simCw, setSimCw] = useState(18);
  const [simResult, setSimResult] = useState<any>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  const [ivModalOpen, setIvModalOpen] = useState(false);
  const [ivTargetKey, setIvTargetKey] = useState("");
  const [ivType, setIvType] = useState("Remedial classes");
  const [ivReason, setIvReason] = useState("");
  const [ivSaving, setIvSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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
    } catch (err: any) {
      setLoadError(err.message || "Unable to load cohort dashboard");
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, subjectFilter, riskFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!selectedRow && !ivModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (ivModalOpen) setIvModalOpen(false);
        else setSelectedRow(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRow, ivModalOpen]);

  const openDetail = (row: any) => {
    setSelectedRow(row);
    setSimAtt(Math.round(row.attendance_pct));
    setSimIa(Math.round(row.ia_component_25 || 15));
    setSimCw(Math.round(row.coursework_total_25 || 15));
    setSimResult(null);
    setSimError(null);
  };

  const runSimulation = async () => {
    if (!selectedRow || simLoading) return;
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await apiFetch("/predictions/what-if", {
        method: "POST",
        body: JSON.stringify({
          student_id: selectedRow.student_id,
          subject_id: selectedRow.subject_id,
          attendance_pct: simAtt,
          ia_component_25: simIa,
          coursework_total_25: simCw,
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

  const submitIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen =
      selectedRow ||
      (ivTargetKey
        ? (dash?.items || []).find((it: any) => `${it.student_id}:${it.subject_id}` === ivTargetKey)
        : dash?.items?.[0]);
    if (!chosen) return;
    setIvSaving(true);
    try {
      await apiFetch("/interventions", {
        method: "POST",
        body: JSON.stringify({
          student_id: chosen.student_id,
          subject_id: chosen.subject_id,
          intervention_type: ivType,
          reason: ivReason || `Proposed support for ${chosen.subject_code} (${chosen.top_factor})`,
        }),
      });
      setIvModalOpen(false);
      setIvReason("");
      setIvTargetKey("");
      setToast(`Intervention proposed for ${chosen.student_name} (${chosen.subject_code}).`);
      load();
    } catch (err: any) {
      setToast(err.message);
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

  const totalPages = dash ? Math.max(1, Math.ceil(dash.total / dash.page_size)) : 1;

  return (
    <TeacherShell
      title={dash ? `${dash.teacher.full_name} · Cohort Overview` : "Classroom Intelligence"}
      subtitle={
        dash
          ? `${dash.kpis.high_attention} high-attention and ${dash.kpis.watchlist} watchlist enrolments across assigned subjects`
          : "Subject-scoped academic early warning radar"
      }
      headerAction={
        <button
          type="button"
          onClick={() => setIvModalOpen(true)}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] focus-visible:ring-offset-2 focus-visible:ring-offset-[#072A33]"
        >
          <Plus className="h-4 w-4" strokeWidth={1.5} />
          <span>New Intervention</span>
        </button>
      }
    >
      {toast && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#FBF6E9]"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notice"
            className="rounded p-1 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {loadError}
        </div>
      )}

      {/* Ruled KPI Ledger */}
      <section
        aria-label="Cohort summary metrics"
        className="grid grid-cols-2 divide-y divide-[#1F5563] rounded-2xl border border-[#1F5563] bg-[#0C3A46] lg:grid-cols-4 lg:divide-x lg:divide-y-0"
      >
        <div className="border-r border-[#1F5563] p-5 lg:border-r-0">
          <p className="text-xs font-medium text-[#B5CBD0]">High attention</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#FBF6E9]">
            {dash ? dash.kpis.high_attention : "-"}
          </p>
          <p className="mt-1 text-[11px] text-[#B5CBD0]">Immediate faculty review suggested</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#B5CBD0]">Watchlist</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#F4B223]">
            {dash ? dash.kpis.watchlist : "-"}
          </p>
          <p className="mt-1 text-[11px] text-[#B5CBD0]">Emerging momentum or attendance dips</p>
        </div>
        <div className="border-r border-[#1F5563] p-5 lg:border-r-0">
          <p className="text-xs font-medium text-[#B5CBD0]">On track</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#FBF6E9]">
            {dash ? dash.kpis.on_track : "-"}
          </p>
          <p className="mt-1 text-[11px] text-[#B5CBD0]">Steady academic readiness</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#B5CBD0]">Interventions working</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#F4B223]">
            {dash ? dash.kpis.interventions_working : "-"}
          </p>
          <p className="mt-1 text-[11px] tabular-nums text-[#B5CBD0]">
            Out of {dash ? dash.kpis.total_interventions : 0} tracked plans
          </p>
        </div>
      </section>

      {/* Filters & Search */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#B5CBD0]"
              strokeWidth={1.5}
            />
            <input
              type="text"
              aria-label="Search student, USN, or subject"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search student, USN, or subject"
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
            className="h-10 min-w-0 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <option value="">All assigned subjects</option>
            {(dash?.assigned_subjects || []).map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by risk band"
            value={riskFilter}
            onChange={(e) => {
              setRiskFilter(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <option value="">All risk levels</option>
            <option value="High">High</option>
            <option value="Watch">Watch</option>
            <option value="On track">On track</option>
          </select>
        </div>

        <Link
          href="/teacher/assistant"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#F4B223]/50 bg-[#072A33] px-4 text-xs font-semibold text-[#F4B223] transition-colors duration-150 hover:bg-[#062229] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          <Bot className="h-4 w-4" strokeWidth={1.5} />
          <span>Ask AI Teaching Assistant</span>
        </Link>
      </div>

      {/* Student Performance Table */}
      <section
        aria-label="Assigned student performance roster"
        className="mt-6 overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#1F5563] bg-[#062229] text-xs font-medium text-[#B5CBD0]">
              <tr>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("student_name")}
                    className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <span>Student</span>
                    <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </th>
                <th className="px-4 py-3">USN</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Top contributing factor</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("risk_probability")}
                    className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <span>Risk</span>
                    <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </th>
                <th className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("trend_delta")}
                    className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <span>IA trend</span>
                    <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </th>
                <th className="px-4 py-3 text-right">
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
            <tbody className="divide-y divide-[#1F5563]/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-[#B5CBD0]">
                    Loading assigned subject records...
                  </td>
                </tr>
              ) : (dash?.items || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-[#B5CBD0]">
                    No matching student enrolments found.
                  </td>
                </tr>
              ) : (
                dash.items.map((row: any) => (
                  <tr
                    key={`${row.student_id}-${row.subject_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`Inspect SHAP details for ${row.student_name} in ${row.subject_code}`}
                    onClick={() => openDetail(row)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDetail(row);
                      }
                    }}
                    className="cursor-pointer transition-colors duration-150 hover:bg-[#072A33]/75 focus-visible:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4B223]"
                  >
                    <td className="px-4 py-3 font-medium text-[#FBF6E9]">{row.student_name}</td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#B5CBD0]">
                      {row.usn}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#F4B223]">
                      {row.subject_code}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#B5CBD0]">
                      {formatFeatureLabel(row.top_factor)}
                    </td>
                    <td className="px-4 py-3">
                      <RiskPill band={row.risk_band} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <span className={row.trend_delta < 0 ? "text-[#FBF6E9]" : "text-[#F4B223]"}>
                        {row.trend_delta >= 0 ? `+${row.trend_delta}` : row.trend_delta}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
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
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#1F5563] px-4 py-3 text-xs text-[#B5CBD0]">
          <span className="tabular-nums">
            Page {page} of {totalPages} · {dash?.total || 0} records
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F5563] transition-colors duration-150 hover:bg-[#072A33] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F5563] transition-colors duration-150 hover:bg-[#072A33] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </section>

      {/* Permitted Department Class-Level Summary Ledger */}
      <section className="mt-6 overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]">
        <div className="border-b border-[#1F5563] px-5 py-4">
          <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
            Department Class-Level Summary
          </h2>
          <p className="mt-0.5 text-xs text-[#B5CBD0]">
            Aggregate-only subject baselines outside your assigned courses
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F5563] bg-[#062229] text-[#B5CBD0]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Subject</th>
                <th className="px-4 py-2.5 font-medium">Access scope</th>
                <th className="px-4 py-2.5 text-right font-medium">Class avg</th>
                <th className="px-4 py-2.5 text-right font-medium">Attendance avg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F5563]/60">
              {(dash?.department_class_summaries || []).slice(0, 10).map((cs: any) => (
                <tr key={cs.subject_id}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#F4B223]">{cs.code}</td>
                  <td className="px-4 py-2.5 text-[#FBF6E9]">{cs.name}</td>
                  <td className="px-4 py-2.5 text-[#B5CBD0]">
                    {cs.is_assigned ? "Assigned" : "Summary only"}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#FBF6E9]">
                    {cs.class_avg_marks}/100
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#B5CBD0]">
                    {Number(cs.class_avg_attendance_pct).toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Student Detail & What-If Drawer */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70"
          role="dialog"
          aria-modal="true"
          aria-label="Student Explainability Detail"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedRow(null);
          }}
        >
          <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#1F5563] bg-[#072A33] p-6 text-[#FBF6E9]">
            <div className="flex items-start justify-between border-b border-[#1F5563] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <RiskPill band={selectedRow.risk_band} />
                  <span className="font-mono text-xs font-semibold text-[#F4B223]">
                    {selectedRow.subject_code}
                  </span>
                </div>
                <h2 className="mt-2 font-grotesk text-2xl font-semibold">
                  {selectedRow.student_name}
                </h2>
                <p className="mt-1 font-mono text-xs tabular-nums text-[#B5CBD0]">
                  {selectedRow.usn} · Year {selectedRow.year} · Confidence:{" "}
                  {selectedRow.confidence_label} ({Math.round(selectedRow.confidence_score * 100)}
                  %) · {selectedRow.data_sufficiency}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                aria-label="Close detail panel"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#1F5563] transition-colors duration-150 hover:bg-[#0C3A46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Academic Snapshot */}
            <div className="mt-5 grid grid-cols-2 divide-y divide-[#1F5563] rounded-xl border border-[#1F5563] bg-[#0C3A46] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="p-3.5">
                <p className="text-[11px] text-[#B5CBD0]">Attendance</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {Number(selectedRow.attendance_pct).toFixed(1)}%
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[11px] text-[#B5CBD0]">IA (/25)</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {selectedRow.ia_component_25}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[11px] text-[#B5CBD0]">Coursework (/25)</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {selectedRow.coursework_total_25}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[11px] text-[#B5CBD0]">Forecast score</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F4B223]">
                  {selectedRow.predicted_final_score}/100
                </p>
              </div>
            </div>

            {/* SHAP Explanation */}
            <div className="mt-5 rounded-xl border border-[#1F5563] bg-[#0C3A46] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-grotesk text-base font-semibold">SHAP Feature Attributions</h3>
                <span className="text-[11px] text-[#B5CBD0]">
                  Demo-trained · Correlation ≠ causation
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[#B5CBD0]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-[#FBF6E9]" aria-hidden="true" />
                  <span>Increases risk</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-[#F4B223]" aria-hidden="true" />
                  <span>Protective factor</span>
                </span>
              </div>
              <div className="mt-3 h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={selectedRow.explanations.map((ex: any) => ({
                      name: formatFeatureLabel(ex.feature),
                      val: ex.shap_contribution,
                    }))}
                    layout="vertical"
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1F5563" />
                    <XAxis type="number" stroke="#B5CBD0" fontSize={11} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={130}
                      stroke="#B5CBD0"
                      fontSize={11}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#062229",
                        border: "1px solid #1F5563",
                        borderRadius: "8px",
                        color: "#FBF6E9",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="val" name="SHAP risk delta">
                      {selectedRow.explanations.map((ex: any, i: number) => (
                        <Cell key={i} fill={ex.shap_contribution > 0 ? "#FBF6E9" : "#F4B223"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-[#B5CBD0]">
                {selectedRow.explanations.map((ex: any, idx: number) => (
                  <li key={idx}>• {ex.plain_english}</li>
                ))}
              </ul>
              <div className="mt-4 rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-xs">
                <span className="font-semibold text-[#F4B223]">Recommended action: </span>
                <span>{selectedRow.recommended_action}</span>
              </div>
            </div>

            {/* What-If Academic Digital Twin Simulator */}
            <div className="mt-5 rounded-xl border border-[#1F5563] bg-[#0C3A46] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
                  <h3 className="font-grotesk text-base font-semibold">
                    What-If Digital Twin Simulator
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-[#F4B223]">Hypothetical simulation</span>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                <div>
                  <div className="flex justify-between">
                    <label htmlFor="sim-att">Simulated attendance %</label>
                    <span className="font-mono font-semibold tabular-nums">{simAtt}%</span>
                  </div>
                  <input
                    id="sim-att"
                    type="range"
                    min={30}
                    max={100}
                    value={simAtt}
                    onChange={(e) => setSimAtt(Number(e.target.value))}
                    className="w-full accent-[#F4B223]"
                  />
                </div>
                <div>
                  <div className="flex justify-between">
                    <label htmlFor="sim-ia">Simulated IA component (/25)</label>
                    <span className="font-mono font-semibold tabular-nums">{simIa}/25</span>
                  </div>
                  <input
                    id="sim-ia"
                    type="range"
                    min={0}
                    max={25}
                    value={simIa}
                    onChange={(e) => setSimIa(Number(e.target.value))}
                    className="w-full accent-[#F4B223]"
                  />
                </div>
                <div>
                  <div className="flex justify-between">
                    <label htmlFor="sim-cw">Simulated coursework (/25)</label>
                    <span className="font-mono font-semibold tabular-nums">{simCw}/25</span>
                  </div>
                  <input
                    id="sim-cw"
                    type="range"
                    min={0}
                    max={25}
                    value={simCw}
                    onChange={(e) => setSimCw(Number(e.target.value))}
                    className="w-full accent-[#F4B223]"
                  />
                </div>
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={runSimulation}
                  className="min-h-[44px] w-full rounded-lg bg-[#F4B223] font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  {simLoading ? "Running simulation..." : "Run hypothetical simulation"}
                </button>
              </div>

              {simError && (
                <p role="alert" className="mt-3 text-xs text-[#F4B223]">
                  {simError}
                </p>
              )}

              {simResult && (
                <div className="mt-4 rounded-lg border border-[#F4B223]/40 bg-[#072A33] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <RiskPill band={simResult.risk_band} />
                    <span className="font-mono text-base font-semibold tabular-nums text-[#F4B223]">
                      Est. score: {simResult.predicted_final_score}/100
                    </span>
                  </div>
                  <p className="mt-2 text-[#B5CBD0]">{simResult.disclaimer}</p>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIvModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FBF6E9] px-5 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <HeartHandshake className="h-4 w-4" strokeWidth={1.5} />
                <span>Propose Intervention for {selectedRow.student_name}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Propose Intervention Modal */}
      {ivModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Propose Academic Intervention"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIvModalOpen(false);
          }}
        >
          <form
            onSubmit={submitIntervention}
            className="w-full max-w-lg rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6 text-[#FBF6E9]"
          >
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
              <h3 className="font-grotesk text-lg font-semibold">Propose Academic Intervention</h3>
              <button
                type="button"
                onClick={() => setIvModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            {selectedRow ? (
              <p className="mt-3 text-xs text-[#B5CBD0]">
                Target:{" "}
                <strong className="text-[#F4B223]">
                  {selectedRow.student_name} ({selectedRow.subject_code})
                </strong>
              </p>
            ) : (
              <div className="mt-3 text-xs">
                <label className="block font-medium text-[#B5CBD0]">
                  Target Student &amp; Subject
                </label>
                <select
                  value={
                    ivTargetKey ||
                    (dash?.items?.[0]
                      ? `${dash.items[0].student_id}:${dash.items[0].subject_id}`
                      : "")
                  }
                  onChange={(e) => setIvTargetKey(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  {(dash?.items || []).map((it: any) => (
                    <option
                      key={`${it.student_id}:${it.subject_id}`}
                      value={`${it.student_id}:${it.subject_id}`}
                    >
                      {it.usn} · {it.student_name} ({it.subject_code} — {it.risk_band})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-[#B5CBD0]">Intervention Type</label>
                <select
                  value={ivType}
                  onChange={(e) => setIvType(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <option>Parent or guardian contact</option>
                  <option>Peer tutor</option>
                  <option>Remedial classes</option>
                  <option>Additional practice</option>
                  <option>Counselor referral</option>
                  <option>Individual academic support</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#B5CBD0]">
                  Reason &amp; Supporting Evidence
                </label>
                <textarea
                  rows={3}
                  required
                  value={ivReason}
                  onChange={(e) => setIvReason(e.target.value)}
                  placeholder="Describe observed attendance or assessment signals"
                  className="mt-1 w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIvModalOpen(false)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ivSaving}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-5 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {ivSaving ? "Saving..." : "Submit Proposal"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
