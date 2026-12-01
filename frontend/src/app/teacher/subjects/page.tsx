"use client";

import { useEffect, useState } from "react";
import { Grid3X3, Users } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";

export default function TeacherSubjectsPage() {
  const [overview, setOverview] = useState<any>(null);
  const [heatmap, setHeatmap] = useState<any>(null);
  const [selectedSubjId, setSelectedSubjId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/analytics/overview")
      .then((res) => {
        setOverview(res);
        if (res.subject_analytics?.[0]) {
          setSelectedSubjId(res.subject_analytics[0].subject_id);
        }
      })
      .catch((err: any) => setError(err.message || "Unable to load subject analytics"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (selectedSubjId) {
      apiFetch(`/analytics/heatmap?subject_id=${selectedSubjId}`)
        .then(setHeatmap)
        .catch(() => {});
    }
  }, [selectedSubjId]);

  return (
    <TeacherShell
      title="My Subjects & Classroom Intelligence"
      subtitle="Subject-wise class gaps, assessment difficulty, classroom heatmap, and collective learning circles"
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
          <div className="h-44 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
          <div className="h-64 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Subject Analytics */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(overview?.subject_analytics || []).map((s: any) => (
              <section
                key={s.subject_id}
                className="flex flex-col justify-between rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#F4B223]">
                        {s.code} · Sem {s.semester}
                      </span>
                      <h2 className="mt-1 font-grotesk text-lg font-semibold text-[#FBF6E9]">
                        {s.name}
                      </h2>
                    </div>
                    <span className="shrink-0 rounded-md border border-[#F4B223]/50 px-2.5 py-0.5 text-[11px] font-medium text-[#F4B223]">
                      {s.difficulty_indicator}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-4 divide-x divide-[#1F5563] border-y border-[#1F5563] py-3 text-xs">
                    <div className="pr-2">
                      <p className="text-[10px] text-[#B5CBD0]">Avg total</p>
                      <p className="mt-1 font-mono font-semibold tabular-nums">
                        {s.avg_overall_100}
                      </p>
                    </div>
                    <div className="px-2">
                      <p className="text-[10px] text-[#B5CBD0]">Avg att</p>
                      <p className="mt-1 font-mono font-semibold tabular-nums">
                        {Number(s.avg_attendance_pct).toFixed(1)}%
                      </p>
                    </div>
                    <div className="px-2">
                      <p className="text-[10px] text-[#B5CBD0]">Pass rate</p>
                      <p className="mt-1 font-mono font-semibold tabular-nums text-[#F4B223]">
                        {Number(s.pass_rate_pct).toFixed(1)}%
                      </p>
                    </div>
                    <div className="pl-2">
                      <p className="text-[10px] text-[#B5CBD0]">Students</p>
                      <p className="mt-1 font-mono font-semibold tabular-nums">{s.enrolled}</p>
                    </div>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#B5CBD0]">
                  <strong className="font-medium text-[#FBF6E9]">Primary gap:</strong>{" "}
                  {s.top_learning_gap}
                </p>
              </section>
            ))}
          </div>

          {/* Classroom Heatmap */}
          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F5563] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Grid3X3 className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
                  <h2 className="font-grotesk text-base font-semibold">
                    Classroom Performance Heatmap
                  </h2>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#B5CBD0]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#FBF6E9]" aria-hidden="true" />
                    <span>High attention</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-sm border border-[#F4B223] bg-[#F4B223]/20"
                      aria-hidden="true"
                    />
                    <span>Watch</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-sm border border-[#1F5563] bg-[#072A33]"
                      aria-hidden="true"
                    />
                    <span>On track</span>
                  </span>
                </div>
              </div>

              <select
                aria-label="Select subject for heatmap"
                value={selectedSubjId || ""}
                onChange={(e) => setSelectedSubjId(Number(e.target.value))}
                className="h-10 min-w-0 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {(overview?.subject_analytics || []).map((s: any) => (
                  <option key={s.subject_id} value={s.subject_id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {(heatmap?.cells || []).map((c: any) => {
                const style =
                  c.risk_band === "High"
                    ? "bg-[#FBF6E9] text-[#072A33]"
                    : c.risk_band === "Watch"
                    ? "border border-[#F4B223]/70 bg-[#F4B223]/12 text-[#FBF6E9]"
                    : "border border-[#1F5563] bg-[#072A33] text-[#B5CBD0]";
                return (
                  <div key={c.student_id} className={`rounded-lg p-2.5 text-xs ${style}`}>
                    <p className="font-mono text-[11px] font-semibold tabular-nums">{c.usn}</p>
                    <p
                      className={`mt-0.5 truncate font-medium ${
                        c.risk_band === "High" ? "text-[#072A33]" : "text-[#FBF6E9]"
                      }`}
                    >
                      {c.name}
                    </p>
                    <p className="mt-1 font-mono text-[10px] tabular-nums opacity-85">
                      {c.overall_100}/100 · {Number(c.attendance_pct).toFixed(0)}%
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Collaborative Learning */}
          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <div className="flex items-center gap-2 border-b border-[#1F5563] pb-4">
              <Users className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
              <h2 className="font-grotesk text-base font-semibold">
                Collective Learning Circles (Teacher-Curated)
              </h2>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {(overview?.collaborative_learning || []).map((g: any) => (
                <div
                  key={g.subject_code}
                  className="rounded-xl border border-[#1F5563] bg-[#072A33] p-4 text-xs"
                >
                  <p className="font-mono font-semibold text-[#F4B223]">
                    {g.subject_code} — {g.subject_name}
                  </p>
                  <p className="mt-2 leading-relaxed text-[#B5CBD0]">
                    <strong className="font-medium text-[#FBF6E9]">Peer mentors:</strong>{" "}
                    {g.suggested_peer_mentors.map((m: any) => `${m.name} (${m.usn})`).join(", ")}
                  </p>
                  <p className="mt-1.5 leading-relaxed text-[#B5CBD0]">
                    <strong className="font-medium text-[#FBF6E9]">Support focus group:</strong>{" "}
                    {g.suggested_focus_group.map((m: any) => `${m.name} (${m.usn})`).join(", ")}
                  </p>
                  <p className="mt-2 text-[11px] text-[#B5CBD0]/80">{g.note}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
}
