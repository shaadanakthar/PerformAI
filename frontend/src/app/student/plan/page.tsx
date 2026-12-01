"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, GitBranch, HeartHandshake } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

export default function StudentPlanPage() {
  const [dash, setDash] = useState<any>(null);
  const [kg, setKg] = useState<any>(null);
  const [interventions, setInterventions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch("/students/me/dashboard"),
      apiFetch("/analytics/knowledge-graph"),
      apiFetch("/interventions"),
    ])
      .then(([dashRes, kgRes, ivRes]) => {
        setDash(dashRes);
        setKg(kgRes);
        setInterventions(ivRes.items || []);
      })
      .catch((err: any) => setError(err.message || "Unable to load learning plan"))
      .finally(() => setLoading(false));
  }, []);

  const toggleTask = async (id: number) => {
    try {
      const res = await apiFetch<{ id: number; is_completed: boolean }>(
        `/students/me/study-plan/tasks/${id}/toggle`,
        { method: "POST" }
      );
      setDash((prev: any) => ({
        ...prev,
        study_plan: {
          ...prev.study_plan,
          tasks: prev.study_plan.tasks.map((t: any) =>
            t.id === id ? { ...t, is_completed: res.is_completed } : t
          ),
        },
      }));
    } catch {
      // ignore
    }
  };

  return (
    <StudentShell>
      <div className="space-y-6">
        <div className="border-b border-[#F6EEDC]/[0.12] pb-6">
          <h1 className="font-fraunces text-3xl font-semibold tracking-tight text-[#F6EEDC]">
            My Learning Plan
          </h1>
          <p className="mt-1.5 text-sm text-[#F6EEDC]/80">
            Track weekly tasks, review prerequisite concepts from the AIML Knowledge Graph, and
            follow mentor support plans.
          </p>
        </div>

        {loading ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-64 rounded-2xl bg-[#F6EEDC]/10 lg:col-span-6" />
            <div className="h-64 rounded-2xl bg-[#F6EEDC]/10 lg:col-span-6" />
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-[#F6EEDC] p-6 text-sm text-[#0F1B3D]">{error}</div>
        ) : (
          <>
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-6">
                <h2 className="font-fraunces text-xl font-semibold">Weekly Action Checklist</h2>
                <div className="mt-4 space-y-2.5">
                  {(dash?.study_plan?.tasks || []).map((t: any) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTask(t.id)}
                      className="flex min-h-[48px] w-full items-start gap-3 rounded-xl border border-[#0F1B3D]/10 bg-white/80 p-4 text-left transition-colors duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                    >
                      {t.is_completed ? (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#B5381A]"
                          strokeWidth={1.5}
                        />
                      ) : (
                        <Circle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#0F1B3D]/40"
                          strokeWidth={1.5}
                        />
                      )}
                      <div>
                        <p
                          className={`text-sm font-medium ${
                            t.is_completed ? "line-through opacity-60" : ""
                          }`}
                        >
                          {t.title}
                        </p>
                        <p className="mt-0.5 font-mono text-xs tabular-nums text-[#0F1B3D]/65">
                          {t.subject_code || "AIML"} · {t.duration_minutes} mins
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-6">
                <div className="flex items-center gap-2">
                  <HeartHandshake className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                  <h2 className="font-fraunces text-xl font-semibold">Faculty Support Plans</h2>
                </div>
                <div className="mt-4 space-y-3">
                  {interventions.length === 0 ? (
                    <p className="rounded-xl border border-[#0F1B3D]/10 bg-white/75 p-4 text-sm text-[#0F1B3D]/75">
                      No additional faculty support sessions assigned right now. Keep following your
                      weekly study plan.
                    </p>
                  ) : (
                    interventions.map((iv) => (
                      <div
                        key={iv.id}
                        className="rounded-xl border border-[#0F1B3D]/10 bg-white/80 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{iv.intervention_type}</span>
                          <span className="rounded-md bg-[#0F1B3D] px-2 py-0.5 font-mono text-[11px] font-medium text-[#F6EEDC]">
                            {iv.subject_code}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#0F1B3D]/80">
                          {iv.reason}
                        </p>
                        {iv.follow_up_date && (
                          <p className="mt-1.5 font-mono text-[11px] font-medium tabular-nums text-[#B5381A]">
                            Follow-up: {iv.follow_up_date}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* Knowledge Graph Prerequisite Revision */}
            <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D]">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                <h2 className="font-fraunces text-xl font-semibold">
                  AIML Knowledge Graph &amp; Prerequisites
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#0F1B3D]/75">
                Topics recommended for revision before moving into advanced AIML subjects.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(kg?.nodes || [])
                  .filter((n: any) => n.student_score !== null || n.prereqs.length > 0)
                  .slice(0, 9)
                  .map((n: any) => (
                    <div
                      key={n.code}
                      className={`rounded-xl border p-4 ${
                        n.needs_prerequisite_revision
                          ? "border-[#FF7A59]/45 bg-[#FF7A59]/10"
                          : "border-[#0F1B3D]/10 bg-white/80"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          {n.code}
                        </span>
                        {n.needs_prerequisite_revision && (
                          <span className="text-[11px] font-semibold text-[#B5381A]">
                            Revise prerequisites
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-semibold">{n.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#0F1B3D]/70">
                        Topics: {n.topics.join(" · ")}
                      </p>
                      {n.prereqs.length > 0 && (
                        <p className="mt-1.5 font-mono text-[11px] font-medium text-[#0F1B3D]/80">
                          Builds on: {n.prereqs.join(", ")}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </section>
          </>
        )}
      </div>
    </StudentShell>
  );
}
