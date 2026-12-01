"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiDownload, apiFetch } from "@/lib/api";

export default function StudentSubjectsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/students/me/dashboard")
      .then(setData)
      .catch((err: any) => setError(err.message || "Unable to load subjects"))
      .finally(() => setLoading(false));
  }, []);

  const handleExport = async (kind: "pdf" | "xlsx" | "csv", path: string, filename: string) => {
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

  return (
    <StudentShell>
      {loading ? (
        <div className="space-y-6">
          <div className="h-24 rounded-2xl bg-[#F6EEDC]/10" />
          <div className="h-64 rounded-2xl bg-[#F6EEDC]/10" />
        </div>
      ) : !data ? (
        <div className="rounded-2xl bg-[#F6EEDC] p-6 text-sm text-[#0F1B3D]">
          {error || "Unable to load subject history."}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#F6EEDC]/[0.12] pb-6">
            <div>
              <h1 className="font-fraunces text-3xl font-semibold tracking-tight text-[#F6EEDC]">
                My Subjects &amp; Academic History
              </h1>
              <p className="mt-1.5 text-sm text-[#F6EEDC]/80">
                Attendance, IA1–IA3 recovery, coursework, external results, and VTU summaries across semesters.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() =>
                  handleExport("pdf", "/exports/pdf?report_type=performance", "student_academic_report.pdf")
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FF7A59] px-4 text-xs font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D]"
              >
                <FileText className="h-4 w-4" strokeWidth={1.5} />
                <span>{exporting === "pdf" ? "Exporting..." : "PDF Report"}</span>
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() =>
                  handleExport("xlsx", "/exports/xlsx?report_type=performance", "student_academic_report.xlsx")
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#F6EEDC]/[0.18] bg-[#162652] px-4 text-xs font-semibold text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59]"
              >
                <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} />
                <span>{exporting === "xlsx" ? "Exporting..." : "Excel"}</span>
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() =>
                  handleExport("csv", "/exports/csv?report_type=performance", "student_academic_report.csv")
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#F6EEDC]/[0.18] bg-[#162652] px-4 text-xs font-semibold text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59]"
              >
                <Download className="h-4 w-4" strokeWidth={1.5} />
                <span>{exporting === "csv" ? "Exporting..." : "CSV"}</span>
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#FF7A59]/40 bg-[#F6EEDC] px-4 py-3 text-xs font-medium text-[#9F2D12]"
            >
              {error}
            </div>
          )}

          {/* Semester Summaries */}
          <div className="grid gap-6 md:grid-cols-2">
            {data.semester_summaries.map((sum: any) => (
              <section key={sum.semester} className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-fraunces text-xl font-semibold">
                    Semester {sum.semester} Summary
                  </h2>
                  <span className="rounded-md bg-[#0F1B3D] px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-[#F6EEDC]">
                    {sum.passed_subjects}/{sum.subjects_included} Passed
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-3 divide-x divide-[#0F1B3D]/10 border-y border-[#0F1B3D]/10 py-3.5">
                  <div className="pr-3">
                    <p className="text-[11px] text-[#0F1B3D]/70">Avg overall</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">
                      {sum.average_overall_marks}
                    </p>
                  </div>
                  <div className="px-3">
                    <p className="text-[11px] text-[#0F1B3D]/70">SGPA</p>
                    <p className="mt-1 text-base font-semibold tabular-nums">
                      {sum.sgpa !== null ? sum.sgpa : "Pending credits"}
                    </p>
                  </div>
                  <div className="pl-3">
                    <p className="text-[11px] text-[#0F1B3D]/70">CGPA</p>
                    <p className="mt-1 text-base font-semibold tabular-nums">
                      {sum.cgpa_upto_sem !== null ? sum.cgpa_upto_sem : "Pending"}
                    </p>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#0F1B3D]/80">
                  {sum.promotion_reason}
                </p>
              </section>
            ))}
          </div>

          {/* Academic Transcript Subject Ledger */}
          <section className="divide-y divide-[#0F1B3D]/12 rounded-2xl bg-[#F6EEDC] text-[#0F1B3D]">
            {data.subjects.map((s: any) => (
              <article key={`${s.subject_id}-${s.attempt_number}`} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#0F1B3D] px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-[#F6EEDC]">
                        {s.code}
                      </span>
                      <span className="text-xs font-medium text-[#0F1B3D]/70">
                        Sem {s.semester} · {s.category}
                      </span>
                      {s.is_non_credit && (
                        <span className="rounded-md bg-[#FF7A59]/15 px-2 py-0.5 text-[11px] font-semibold text-[#B5381A]">
                          Mandatory non-credit
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 font-fraunces text-lg font-semibold sm:text-xl">
                      {s.name}
                    </h3>
                  </div>

                  <div className="text-left sm:text-right">
                    <span
                      className={`inline-block rounded-md px-2.5 py-1 text-xs font-semibold ${
                        s.result.is_passed
                          ? "bg-emerald-800 text-white"
                          : "border border-[#FF7A59]/40 bg-[#FF7A59]/15 text-[#9F2D12]"
                      }`}
                    >
                      Grade {s.result.official_grade} · {s.result.failure_reason}
                    </span>
                    <p className="mt-1 text-xs text-[#0F1B3D]/70">
                      Credits: {s.credits_configured ? s.credits : "Pending configuration"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#0F1B3D]/10 pt-4 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-[#0F1B3D]/10">
                  <div className="sm:pr-4">
                    <p className="text-[11px] font-medium text-[#0F1B3D]/70">Attendance</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {s.attendance.percentage}%
                    </p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[#0F1B3D]/70">
                      {s.attendance.attended}/{s.attendance.conducted} classes · {s.attendance.status}
                    </p>
                  </div>

                  <div className="sm:px-4">
                    <p className="text-[11px] font-medium text-[#0F1B3D]/70">IA Component (/25)</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {s.marks.ia_component_25 ?? "-"}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#0F1B3D]/70">
                      IA1 {s.marks.ia1_50 ?? "-"} · IA2 {s.marks.ia2_50 ?? "-"}
                      {s.marks.ia3_50 !== null ? ` · IA3 ${s.marks.ia3_50}` : ""}
                    </p>
                  </div>

                  <div className="sm:px-4">
                    <p className="text-[11px] font-medium text-[#0F1B3D]/70">
                      {s.is_lab ? "Lab Coursework (/25)" : "Assignments + Quiz (/25)"}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {s.marks.coursework_total_25 ?? "-"}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#0F1B3D]/70">
                      {s.is_lab
                        ? `Viva ${s.marks.lab_viva_5 ?? 0} · Rec ${s.marks.lab_record_10 ?? 0} · Exec ${s.marks.lab_execution_10 ?? 0}`
                        : `A1 ${s.marks.assignment1_8 ?? 0} · A2 ${s.marks.assignment2_8 ?? 0} · Q ${s.marks.quiz_9 ?? 0}`}
                    </p>
                  </div>

                  <div className="sm:pl-4">
                    <p className="text-[11px] font-medium text-[#0F1B3D]/70">External &amp; Total</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">
                      {s.marks.overall_total_100 ?? "-"}/100
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#0F1B3D]/70">
                      External Raw: {s.marks.external_raw_100 ?? "-"}/100
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </section>
        </div>
      )}
    </StudentShell>
  );
}
