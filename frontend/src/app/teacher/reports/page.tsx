"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Grid3X3,
  Scale,
  ShieldCheck,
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
import { apiDownload, apiFetch } from "@/lib/api";

function formatMatrix(cm: any): string {
  if (!Array.isArray(cm) || cm.length < 2 || !Array.isArray(cm[0]) || !Array.isArray(cm[1])) {
    return JSON.stringify(cm);
  }
  return `TN ${cm[0][0]} · FP ${cm[0][1]} / FN ${cm[1][0]} · TP ${cm[1][1]}`;
}

export default function TeacherReportsPage() {
  const [models, setModels] = useState<any>(null);
  const [fairness, setFairness] = useState<any>(null);
  const [quality, setQuality] = useState<any>(null);
  const [overview, setOverview] = useState<any>(null);
  const [dash, setDash] = useState<any>(null);
  const [heatmap, setHeatmap] = useState<any>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [predicting, setPredicting] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch("/predictions/models"),
      apiFetch("/predictions/fairness"),
      apiFetch("/analytics/data-quality"),
      apiFetch("/analytics/overview"),
      apiFetch("/teachers/me/dashboard?page=1&page_size=100"),
      apiFetch("/audit"),
    ])
      .then(([m, f, q, ov, d, a]) => {
        setModels(m);
        setFairness(f);
        setQuality(q);
        setOverview(ov);
        setDash(d);
        setAuditLogs(a || []);
        if (ov?.subject_analytics?.[0]) {
          setSelectedSubjectId(ov.subject_analytics[0].subject_id);
        }
      })
      .catch((err: any) => setError(err.message || "Unable to load monitoring reports"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedSubjectId) return;
    apiFetch(`/analytics/heatmap?subject_id=${selectedSubjectId}`)
      .then(setHeatmap)
      .catch(() => {});
  }, [selectedSubjectId]);

  const handleExport = async (kind: string, path: string, filename: string) => {
    setExporting(kind);
    setError(null);
    try {
      await apiDownload(path, filename);
    } catch (err: any) {
      setError(err.message || "Export failed");
    } finally {
      setExporting(null);
    }
  };

  const handleBatchPredict = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPredicting(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch("/predictions/batch-csv", { method: "POST", body: fd });
      setBatchResult(res);
    } catch (err: any) {
      setError(err.message || "Batch CSV prediction failed");
    } finally {
      setPredicting(false);
      e.target.value = "";
    }
  };

  const riskChartData = useMemo(() => {
    if (!dash?.kpis) return [];
    return [
      { band: "High", count: dash.kpis.high_attention ?? 0, fill: "#FBF6E9" },
      { band: "Watch", count: dash.kpis.watchlist ?? 0, fill: "#B5CBD0" },
      { band: "On track", count: dash.kpis.on_track ?? 0, fill: "#F4B223" },
    ];
  }, [dash]);

  const subjectChartData = useMemo(() => {
    return (overview?.subject_analytics || []).map((s: any) => ({
      code: s.code,
      attendance: Number(s.avg_attendance_pct ?? 0),
      score: Number(s.avg_overall_100 ?? 0),
    }));
  }, [overview]);

  return (
    <TeacherShell
      title="Reports, Classroom Analytics & Model Audit"
      subtitle="Subject-scoped PDF/Excel/CSV exports, performance heatmaps, risk distribution, and fairness caveats"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          {error}
        </div>
      )}

      <div className="min-w-0 space-y-6">
        {/* Export Bar */}
        <section className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div>
            <p className="teacher-section-label text-[#B5CBD0]">Official Exports</p>
            <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
              Permission-Scoped Academic Downloads
            </h2>
            <p className="mt-0.5 text-xs text-[#B5CBD0]">
              Exports strictly contain enrolments and records for your assigned subjects.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() =>
                handleExport(
                  "pdf",
                  "/exports/pdf?report_type=performance",
                  "teacher_subject_report.pdf"
                )
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <FileText className="h-4 w-4" strokeWidth={1.6} />
              <span>{exporting === "pdf" ? "Exporting..." : "Subject PDF"}</span>
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() =>
                handleExport("xlsx", "/exports/xlsx?report_type=at_risk", "at_risk_students.xlsx")
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#FBF6E9] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.6} />
              <span>{exporting === "xlsx" ? "Exporting..." : "At-Risk Excel"}</span>
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() =>
                handleExport(
                  "csv",
                  "/exports/csv?report_type=interventions",
                  "interventions.csv"
                )
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#1F5563] bg-[#072A33] px-4 text-xs font-medium text-[#FBF6E9] transition-colors duration-150 hover:bg-[#124855] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <Download className="h-4 w-4" strokeWidth={1.6} />
              <span>{exporting === "csv" ? "Exporting..." : "Interventions CSV"}</span>
            </button>
          </div>
        </section>

        {/* Risk Distribution & Attendance Patterns (Restrained Charts — Zero Rainbow Colors) */}
        {!loading && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
              <p className="teacher-section-label text-[#B5CBD0]">Cohort Spread</p>
              <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
                Risk Distribution Across Assigned Subjects
              </h2>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={riskChartData}>
                    <CartesianGrid stroke="#1F5563" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="band" stroke="#B5CBD0" fontSize={12} />
                    <YAxis stroke="#B5CBD0" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#072A33",
                        borderColor: "#1F5563",
                        color: "#FBF6E9",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="count" name="Enrolments" radius={[8, 8, 0, 0]}>
                      {riskChartData.map((entry) => (
                        <Cell key={entry.band} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
              <p className="teacher-section-label text-[#B5CBD0]">Attendance &amp; Scores</p>
              <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
                Subject-Level Attendance vs. Average Score
              </h2>
              {subjectChartData.length === 0 ? (
                <p className="py-12 text-center text-xs text-[#B5CBD0]">
                  No assigned subject analytics available.
                </p>
              ) : (
                <div className="mt-4 h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectChartData}>
                      <CartesianGrid stroke="#1F5563" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="code" stroke="#B5CBD0" fontSize={12} />
                      <YAxis domain={[0, 100]} stroke="#B5CBD0" fontSize={12} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#072A33",
                          borderColor: "#1F5563",
                          color: "#FBF6E9",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="attendance" name="Avg attendance %" fill="#B5CBD0" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="score" name="Avg score /100" fill="#F4B223" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>
        )}

        {/* Classroom Heatmap */}
        <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F5563] pb-4">
            <div className="flex items-center gap-2">
              <Grid3X3 className="h-4 w-4 text-[#F4B223]" strokeWidth={1.75} />
              <div>
                <p className="teacher-section-label text-[#B5CBD0]">Classroom Matrix</p>
                <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                  Subject Heatmap {heatmap?.subject ? `· ${heatmap.subject.code}` : ""}
                </h2>
              </div>
            </div>

            <select
              aria-label="Select subject for heatmap"
              value={selectedSubjectId ?? ""}
              onChange={(e) => setSelectedSubjectId(Number(e.target.value))}
              className="h-9 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              {(overview?.subject_analytics || []).map((s: any) => (
                <option key={s.subject_id} value={s.subject_id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          {!heatmap?.cells?.length ? (
            <p className="py-6 text-xs text-[#B5CBD0]">
              No classroom heatmap entries available for this subject.
            </p>
          ) : (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
              {heatmap.cells.slice(0, 30).map((cell: any) => (
                <div
                  key={cell.student_id}
                  className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="teacher-tabular font-mono text-[11px] font-semibold text-[#FBF6E9]">
                      {cell.usn}
                    </span>
                    <RiskPill band={cell.risk_band} />
                  </div>
                  <p className="mt-1 truncate font-medium text-[#FBF6E9]">{cell.name}</p>
                  <p className="teacher-tabular mt-1.5 font-mono text-[11px] text-[#B5CBD0]">
                    Att {Number(cell.attendance_pct).toFixed(0)}% · IA {cell.ia_25}/25 · CW{" "}
                    {cell.cw_25}/25
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Data Quality & Fairness */}
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-[#1F5563] pb-3">
              <ShieldCheck className="h-4 w-4 text-[#F4B223]" strokeWidth={1.6} />
              <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                Data Quality Monitor
              </h2>
            </div>
            {quality && (
              <div className="mt-4 grid grid-cols-2 divide-y divide-[#1F5563] border-b border-[#1F5563] text-xs">
                <div className="border-r border-[#1F5563] py-3 pr-3">
                  <p className="text-[#B5CBD0]">Scoped enrolments</p>
                  <p className="teacher-tabular mt-1 font-mono text-xl font-semibold">
                    {quality.scoped_enrolments}
                  </p>
                </div>
                <div className="py-3 pl-3">
                  <p className="text-[#B5CBD0]">Overall health</p>
                  <p className="mt-1 font-semibold text-[#F4B223]">{quality.overall_health}</p>
                </div>
                <div className="border-r border-[#1F5563] py-3 pr-3">
                  <p className="text-[#B5CBD0]">Missing attendance / marks</p>
                  <p className="teacher-tabular mt-1 font-mono font-semibold">
                    {quality.missing_attendance_records} / {quality.missing_marks_records}
                  </p>
                </div>
                <div className="py-3 pl-3">
                  <p className="text-[#B5CBD0]">Pending subject credits</p>
                  <p className="teacher-tabular mt-1 font-mono font-semibold text-[#FBF6E9]">
                    {quality.pending_subject_credits}
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-[#1F5563] pb-3">
              <Scale className="h-4 w-4 text-[#F4B223]" strokeWidth={1.6} />
              <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                Bias &amp; Fairness Audit
              </h2>
            </div>
            {fairness && (
              <div className="mt-4 space-y-3 text-xs">
                <p className="teacher-tabular font-semibold text-[#FBF6E9]">
                  {fairness.status} (Gender demographic parity gap:{" "}
                  {(fairness.gender_demographic_parity_gap * 100).toFixed(1)}%)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {(fairness.gender_audit || []).map((g: any) => (
                    <div
                      key={g.group}
                      className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3"
                    >
                      <p className="teacher-tabular font-semibold text-[#FBF6E9]">
                        {g.group} (n={g.count})
                      </p>
                      <p className="teacher-tabular mt-1 font-mono text-[#B5CBD0]">
                        High-risk rate: {(g.high_attention_rate * 100).toFixed(1)}%
                      </p>
                    </div>
                  ))}
                </div>
                <p className="rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-[11px] leading-relaxed text-[#B5CBD0]">
                  {fairness.caveat}
                </p>
              </div>
            )}
          </section>
        </div>

        {/* ML Model Comparison */}
        <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F5563] pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#F4B223]" strokeWidth={1.6} />
              <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                ML Model Benchmark Monitor
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#B5CBD0]">
              {models?.is_demo_synthetic
                ? "Synthetic demo baseline · Not institutionally validated"
                : "Institutional model record"}
            </span>
          </div>
          {models?.limitations && (
            <p className="mt-3 text-xs leading-relaxed text-[#B5CBD0]">{models.limitations}</p>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
                <tr>
                  <th className="px-3 py-2.5">Algorithm</th>
                  <th className="px-3 py-2.5 text-right">Precision</th>
                  <th className="px-3 py-2.5 text-right">Recall</th>
                  <th className="px-3 py-2.5 text-right">F1 score</th>
                  <th className="px-3 py-2.5 text-right">ROC-AUC</th>
                  <th className="px-3 py-2.5 text-right">Brier</th>
                  <th className="px-3 py-2.5">Confusion matrix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F5563]/60">
                {(models?.models || []).map((m: any) => {
                  const selected = m.algorithm === models?.selected_algorithm;
                  return (
                    <tr key={m.algorithm} className={selected ? "bg-[#124855]" : ""}>
                      <td className="px-3 py-2.5 font-semibold text-[#FBF6E9]">
                        <span>{m.algorithm}</span>
                        {selected && (
                          <span className="ml-2 rounded border border-[#F4B223]/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#F4B223]">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="teacher-tabular px-3 py-2.5 text-right font-mono">
                        {Number(m.precision).toFixed(3)}
                      </td>
                      <td className="teacher-tabular px-3 py-2.5 text-right font-mono">
                        {Number(m.recall).toFixed(3)}
                      </td>
                      <td className="teacher-tabular px-3 py-2.5 text-right font-mono font-semibold text-[#F4B223]">
                        {Number(m.f1_score).toFixed(3)}
                      </td>
                      <td className="teacher-tabular px-3 py-2.5 text-right font-mono">
                        {Number(m.roc_auc).toFixed(3)}
                      </td>
                      <td className="teacher-tabular px-3 py-2.5 text-right font-mono">
                        {Number(m.brier_score).toFixed(3)}
                      </td>
                      <td className="teacher-tabular whitespace-nowrap px-3 py-2.5 font-mono text-[#B5CBD0]">
                        {formatMatrix(m.confusion_matrix)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {models?.temporal_validation && (
            <p className="teacher-tabular mt-3 text-xs text-[#B5CBD0]">
              <strong className="font-medium text-[#FBF6E9]">Cross-cohort / temporal check:</strong>{" "}
              Trained on {models.temporal_validation.train_scope}, tested on{" "}
              {models.temporal_validation.test_scope} → F1 {models.temporal_validation.f1_score},
              ROC-AUC {models.temporal_validation.roc_auc}.
            </p>
          )}
        </section>

        {/* Batch CSV Prediction */}
        <section className="min-w-0 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                Batch CSV Risk Scoring
              </h2>
              <p className="mt-0.5 text-xs text-[#B5CBD0]">
                Upload CSV columns{" "}
                <code className="break-all font-mono text-[#FBF6E9]">
                  usn,subject_code,attendance_pct,ia1_50,ia2_50,coursework_total_25
                </code>
              </p>
            </div>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-within:ring-2 focus-within:ring-[#F4B223]">
              <FileUp className="h-4 w-4" strokeWidth={1.6} />
              <span>{predicting ? "Running..." : "Run Batch CSV"}</span>
              <input type="file" accept=".csv" className="sr-only" onChange={handleBatchPredict} />
            </label>
          </div>

          {batchResult && (
            <div className="mt-4 overflow-x-auto text-xs">
              <p className="mb-2 text-[#F4B223]">{batchResult.model_notice}</p>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
                    <th className="px-3 py-2">USN</th>
                    <th className="px-3 py-2">Subject</th>
                    <th className="px-3 py-2">Risk</th>
                    <th className="px-3 py-2 text-right">Est. score</th>
                    <th className="px-3 py-2">Top factor</th>
                  </tr>
                </thead>
                <tbody>
                  {(batchResult.predictions || []).slice(0, 20).map((p: any) => (
                    <tr key={p.row_index} className="border-b border-[#1F5563]/40">
                      <td className="teacher-tabular px-3 py-2 font-mono">{p.usn}</td>
                      <td className="px-3 py-2 font-mono">{p.subject_code}</td>
                      <td className="px-3 py-2">
                        <RiskPill band={p.risk_band} />
                      </td>
                      <td className="teacher-tabular px-3 py-2 text-right font-mono">
                        {p.predicted_final_score}
                      </td>
                      <td className="px-3 py-2">{p.top_factor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Audit Trail */}
        <section className="overflow-hidden rounded-[18px] border border-[#1F5563] bg-[#0C3A46]">
          <div className="border-b border-[#1F5563] px-5 py-4">
            <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
              Scoped Security &amp; Academic Audit Trail
            </h2>
          </div>
          <div className="max-h-64 overflow-y-auto text-xs">
            <table className="w-full text-left">
              <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
                <tr>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F5563]/40">
                {auditLogs.slice(0, 25).map((l) => (
                  <tr key={l.id}>
                    <td className="teacher-tabular px-4 py-2 font-mono">{l.username}</td>
                    <td className="px-4 py-2 font-mono font-semibold text-[#F4B223]">{l.action}</td>
                    <td className="teacher-tabular px-4 py-2 font-mono">
                      {l.entity_type} {l.entity_id || ""}
                    </td>
                    <td className="px-4 py-2">{l.source}</td>
                    <td className="teacher-tabular px-4 py-2 font-mono text-[#B5CBD0]">
                      {new Date(l.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </TeacherShell>
  );
}
