"use client";

import { useEffect, useState } from "react";
import { Activity, Download, FileSpreadsheet, FileText, FileUp, Scale, ShieldCheck } from "lucide-react";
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
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [predicting, setPredicting] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch("/predictions/models"),
      apiFetch("/predictions/fairness"),
      apiFetch("/analytics/data-quality"),
      apiFetch("/audit"),
    ])
      .then(([m, f, q, a]) => {
        setModels(m);
        setFairness(f);
        setQuality(q);
        setAuditLogs(a || []);
      })
      .catch((err: any) => setError(err.message || "Unable to load monitoring reports"));
  }, []);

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

  return (
    <TeacherShell
      title="Reports, ML Monitoring, Fairness & Data Quality"
      subtitle="Subject-scoped PDF/Excel/CSV exports, 6-model validation benchmarks, bias audit, and audit logs"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {error}
        </div>
      )}

      <div className="min-w-0 space-y-6">
        {/* Export Bar */}
        <section className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
          <div>
            <h2 className="font-grotesk text-base font-semibold">Permission-Scoped Exports</h2>
            <p className="mt-0.5 text-xs text-[#B5CBD0]">
              Exports include only records for your assigned subjects.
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
              <FileText className="h-4 w-4" strokeWidth={1.5} />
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
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} />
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
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#1F5563] px-4 text-xs font-medium text-[#FBF6E9] transition-colors duration-150 hover:bg-[#072A33] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <Download className="h-4 w-4" strokeWidth={1.5} />
              <span>{exporting === "csv" ? "Exporting..." : "Interventions CSV"}</span>
            </button>
          </div>
        </section>

        {/* Data Quality & Fairness */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <div className="flex items-center gap-2 border-b border-[#1F5563] pb-3">
              <ShieldCheck className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
              <h2 className="font-grotesk text-base font-semibold">Data Quality Monitor</h2>
            </div>
            {quality && (
              <div className="mt-4 grid grid-cols-2 divide-y divide-[#1F5563] border-b border-[#1F5563] text-xs">
                <div className="border-r border-[#1F5563] py-3 pr-3">
                  <p className="text-[#B5CBD0]">Scoped enrolments</p>
                  <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {quality.scoped_enrolments}
                  </p>
                </div>
                <div className="py-3 pl-3">
                  <p className="text-[#B5CBD0]">Overall health</p>
                  <p className="mt-1 font-semibold text-[#F4B223]">{quality.overall_health}</p>
                </div>
                <div className="border-r border-[#1F5563] py-3 pr-3">
                  <p className="text-[#B5CBD0]">Missing attendance / marks</p>
                  <p className="mt-1 font-mono font-semibold tabular-nums">
                    {quality.missing_attendance_records} / {quality.missing_marks_records}
                  </p>
                </div>
                <div className="py-3 pl-3">
                  <p className="text-[#B5CBD0]">Pending subject credits</p>
                  <p className="mt-1 font-mono font-semibold tabular-nums text-[#F4B223]">
                    {quality.pending_subject_credits}
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <div className="flex items-center gap-2 border-b border-[#1F5563] pb-3">
              <Scale className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
              <h2 className="font-grotesk text-base font-semibold">Bias &amp; Fairness Audit</h2>
            </div>
            {fairness && (
              <div className="mt-4 space-y-3 text-xs">
                <p className="font-semibold tabular-nums text-[#F4B223]">
                  {fairness.status} (Gender parity gap:{" "}
                  {(fairness.gender_demographic_parity_gap * 100).toFixed(1)}%)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {(fairness.gender_audit || []).map((g: any) => (
                    <div
                      key={g.group}
                      className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3"
                    >
                      <p className="font-semibold tabular-nums">
                        {g.group} (n={g.count})
                      </p>
                      <p className="mt-1 font-mono tabular-nums text-[#B5CBD0]">
                        High-attention rate: {(g.high_attention_rate * 100).toFixed(1)}%
                      </p>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-[#B5CBD0]">{fairness.caveat}</p>
              </div>
            )}
          </section>
        </div>

        {/* ML Model Comparison */}
        <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F5563] pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
              <h2 className="font-grotesk text-base font-semibold">
                ML Model Performance Monitor
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#F4B223]">
              Experimental demo-trained models · Not real-world validated
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[#B5CBD0]">{models?.limitations}</p>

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
                    <tr key={m.algorithm} className={selected ? "bg-[#072A33]" : ""}>
                      <td className="px-3 py-2.5 font-semibold text-[#FBF6E9]">
                        <span>{m.algorithm}</span>
                        {selected && (
                          <span className="ml-2 rounded border border-[#F4B223]/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#F4B223]">
                            Selected
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {Number(m.precision).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {Number(m.recall).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#F4B223]">
                        {Number(m.f1_score).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {Number(m.roc_auc).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {Number(m.brier_score).toFixed(3)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#B5CBD0]">
                        {formatMatrix(m.confusion_matrix)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {models?.temporal_validation && (
            <p className="mt-3 text-xs tabular-nums text-[#B5CBD0]">
              <strong className="font-medium text-[#FBF6E9]">
                Cross-cohort / temporal check:
              </strong>{" "}
              Trained on {models.temporal_validation.train_scope}, tested on{" "}
              {models.temporal_validation.test_scope} → F1 {models.temporal_validation.f1_score},
              ROC-AUC {models.temporal_validation.roc_auc}.
            </p>
          )}
        </section>

        {/* Batch CSV Prediction */}
        <section className="min-w-0 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-grotesk text-base font-semibold">Batch CSV Prediction</h2>
              <p className="mt-0.5 text-xs text-[#B5CBD0]">
                Upload a CSV with columns{" "}
                <code className="font-mono break-all text-[#FBF6E9]">
                  usn,subject_code,attendance_pct,ia1_50,ia2_50,coursework_total_25
                </code>
                .
              </p>
            </div>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-within:ring-2 focus-within:ring-[#F4B223]">
              <FileUp className="h-4 w-4" strokeWidth={1.5} />
              <span>{predicting ? "Running..." : "Run Batch Prediction"}</span>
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
                  {batchResult.predictions.slice(0, 20).map((p: any) => (
                    <tr key={p.row_index} className="border-b border-[#1F5563]/40">
                      <td className="px-3 py-2 font-mono tabular-nums">{p.usn}</td>
                      <td className="px-3 py-2 font-mono">{p.subject_code}</td>
                      <td className="px-3 py-2">
                        <RiskPill band={p.risk_band} />
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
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

        {/* Recent Audit Logs */}
        <section className="overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]">
          <div className="border-b border-[#1F5563] px-5 py-4">
            <h2 className="font-grotesk text-base font-semibold">
              Security &amp; Academic Audit Trail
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
                    <td className="px-4 py-2 font-mono tabular-nums">{l.username}</td>
                    <td className="px-4 py-2 font-mono font-semibold text-[#F4B223]">{l.action}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">
                      {l.entity_type} {l.entity_id || ""}
                    </td>
                    <td className="px-4 py-2">{l.source}</td>
                    <td className="px-4 py-2 font-mono tabular-nums text-[#B5CBD0]">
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
