"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Radar } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { RiskPill } from "@/components/RiskPill";
import { apiFetch } from "@/lib/api";

export default function TeacherStudentsPage() {
  const [radar, setRadar] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/predictions/radar")
      .then(setRadar)
      .catch((err: any) => setError(err.message || "Unable to load early warning radar"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <TeacherShell
      title="My Students & Early Warning Radar"
      subtitle="Longitudinal pre-exam momentum signals, sharp IA drops, and attendance alerts across assigned subjects"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="h-56 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
          <div className="h-64 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F5563] pb-4">
              <div className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
                <h2 className="font-grotesk text-base font-semibold">
                  Detected Academic Anomalies
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#B5CBD0]">
                {radar?.anomalies_count ?? 0} flagged
              </span>
            </div>

            {(radar?.anomalies || []).length === 0 ? (
              <p className="py-6 text-xs text-[#B5CBD0]">
                No academic anomalies detected across your assigned subjects.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {(radar?.anomalies || []).slice(0, 9).map((a: any) => (
                  <article
                    key={`${a.student_id}-${a.subject_id}`}
                    className="flex flex-col justify-between rounded-xl border border-[#1F5563] bg-[#072A33] p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#F4B223]">
                          {a.usn}
                        </span>
                        <RiskPill band={a.risk_band} />
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-[#FBF6E9]">
                        {a.student_name}
                      </p>
                      <p className="mt-0.5 font-mono text-xs tabular-nums text-[#B5CBD0]">
                        {a.subject_code} · Att {Number(a.attendance_pct).toFixed(1)}%
                      </p>
                      <ul className="mt-3 space-y-1 text-[11px] text-[#FBF6E9]/90">
                        {a.anomaly_flags.map((f: string, idx: number) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F4B223]"
                              strokeWidth={1.5}
                            />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {a.timeline && a.timeline.length > 0 && (
                      <div className="mt-4 border-t border-[#1F5563] pt-3">
                        <p className="text-[10px] font-medium text-[#B5CBD0]">Stage progression</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {a.timeline.map((pt: any, idx: number) => (
                            <span
                              key={idx}
                              className="rounded-md border border-[#1F5563] bg-[#0C3A46] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#FBF6E9]"
                            >
                              {pt.stage}: {pt.score}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]">
            <div className="border-b border-[#1F5563] px-5 py-4">
              <h2 className="font-grotesk text-base font-semibold">
                Student Confidence &amp; Data Sufficiency Roster
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
                  <tr>
                    <th className="px-4 py-3">USN</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Risk</th>
                    <th className="px-4 py-3">Confidence</th>
                    <th className="px-4 py-3">Data sufficiency</th>
                    <th className="px-4 py-3">Recommended next action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F5563]/60">
                  {(radar?.radar_items || []).map((r: any) => (
                    <tr key={`${r.student_id}-${r.subject_id}`}>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#B5CBD0]">{r.usn}</td>
                      <td className="px-4 py-3 font-medium text-[#FBF6E9]">{r.student_name}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#F4B223]">
                        {r.subject_code}
                      </td>
                      <td className="px-4 py-3">
                        <RiskPill band={r.risk_band} />
                      </td>
                      <td className="px-4 py-3 text-[#FBF6E9]">{r.confidence_label}</td>
                      <td className="px-4 py-3 text-[#B5CBD0]">{r.data_sufficiency}</td>
                      <td className="px-4 py-3 text-[#B5CBD0]">{r.recommended_action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
}
