"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  HeartHandshake,
  Lightbulb,
  MessageSquareText,
  Pause,
  Play,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

export default function StudentHomePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);

  const load = async () => {
    try {
      const res = await apiFetch("/students/me/dashboard");
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!sessionActive) return;
    const t = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [sessionActive]);

  const toggleTask = async (taskId: number) => {
    try {
      const res = await apiFetch<{ id: number; is_completed: boolean }>(
        `/students/me/study-plan/tasks/${taskId}/toggle`,
        { method: "POST" }
      );
      setData((prev: any) => ({
        ...prev,
        study_plan: {
          ...prev.study_plan,
          tasks: prev.study_plan.tasks.map((t: any) =>
            t.id === taskId ? { ...t, is_completed: res.is_completed } : t
          ),
        },
      }));
    } catch {
      // ignore
    }
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");

  return (
    <StudentShell>
      {loading ? (
        <div className="grid gap-6 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-52 rounded-2xl bg-[#F6EEDC]/10" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#FF7A59]/30 bg-[#F6EEDC] p-6 text-sm text-[#0F1B3D]">
          {error}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Student Overview Header */}
          <section className="flex flex-col justify-between gap-4 border-b border-[#F6EEDC]/[0.12] pb-6 md:flex-row md:items-end">
            <div>
              <p className="font-mono text-xs tabular-nums text-[#FF7A59]">
                {data.student.usn} · Year {data.student.year} · Semester {data.student.semester}
              </p>
              <h1 className="mt-1.5 font-fraunces text-3xl font-semibold tracking-tight text-[#F6EEDC] sm:text-4xl">
                {data.student.full_name} — Semester {data.student.semester} Overview
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#F6EEDC]/80">
                Every focused study session adds up. Review your weekly momentum, study priorities,
                and upcoming milestones.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/student/mentor"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FF7A59] px-5 text-sm font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D]"
              >
                <MessageSquareText className="h-4 w-4" strokeWidth={1.5} />
                <span>Open AI Mentor</span>
              </Link>
              <Link
                href="/student/help"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#F6EEDC]/[0.18] bg-[#162652] px-4 text-sm font-medium text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D]"
              >
                <HeartHandshake className="h-4 w-4 text-[#F6EEDC]/80" strokeWidth={1.5} />
                <span>Ask PerformAI</span>
              </Link>
            </div>
          </section>

          {/* Momentum Folio + Focus Session Timer */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FF7A59]/15 px-2.5 py-1 text-xs font-semibold text-[#B5381A]">
                    <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>{data.momentum.label}</span>
                  </span>
                  <h2 className="mt-3 font-fraunces text-2xl font-semibold">
                    Your Learning Momentum
                  </h2>
                  <p className="mt-1 text-sm text-[#0F1B3D]/75">{data.momentum.weekly_delta}</p>
                </div>
                <div className="text-left sm:text-right">
                  <div className="font-mono text-4xl font-semibold tabular-nums tracking-tight text-[#0F1B3D]">
                    {data.momentum.score}
                    <span className="text-base font-normal text-[#0F1B3D]/60">/100</span>
                  </div>
                  <p className="mt-1 text-xs text-[#0F1B3D]/70">Growth &amp; consistency index</p>
                </div>
              </div>

              <div
                className="mt-5 h-2 w-full overflow-hidden rounded-sm bg-[#0F1B3D]/10"
                role="progressbar"
                aria-valuenow={data.momentum.score}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Learning momentum score"
              >
                <div
                  className="h-full rounded-sm bg-[#FF7A59] transition-[width] duration-300"
                  style={{ width: `${data.momentum.score}%` }}
                />
              </div>

              <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#0F1B3D]/10 pt-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#0F1B3D]/10">
                <div className="sm:pr-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#0F1B3D]/70">
                    <Flame className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                    <span>Study streak</span>
                  </div>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#0F1B3D]">
                    {data.momentum.study_streak_days} days
                  </p>
                </div>

                <div className="sm:px-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#0F1B3D]/70">
                    <Calendar className="h-4 w-4 text-[#0F1B3D]/75" strokeWidth={1.5} />
                    <span>Overall attendance</span>
                  </div>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#0F1B3D]">
                    {data.momentum.overall_attendance_pct}%
                  </p>
                </div>

                <div className="col-span-2 border-t border-[#0F1B3D]/10 pt-4 sm:col-span-1 sm:border-t-0 sm:pl-5 sm:pt-0">
                  <div className="text-xs font-medium text-[#0F1B3D]/70">SGPA / Credits</div>
                  <p className="mt-1.5 text-lg font-semibold tabular-nums text-[#0F1B3D]">
                    {data.cgpa !== null ? `CGPA ${data.cgpa}` : "Pending credits config"}
                  </p>
                </div>
              </div>
            </section>

            {/* Focus Session Card */}
            <section className="flex flex-col justify-between rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#B5381A]">
                  <Clock className="h-4 w-4" strokeWidth={1.5} />
                  <span>Study session</span>
                </div>
                <h2 className="mt-2 font-fraunces text-xl font-semibold">25-Minute Focus Block</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#0F1B3D]/75">
                  Pick one topic from your plan below and lock in an uninterrupted study block.
                </p>
              </div>
              <div className="my-5 rounded-xl bg-[#0F1B3D] py-4 text-center text-[#F6EEDC]">
                <span className="font-mono text-3xl font-semibold tabular-nums tracking-wider">
                  {mins}:{secs}
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSessionActive((s) => !s)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#FF7A59] px-4 text-sm font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                >
                  {sessionActive ? (
                    <Pause className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Play className="h-4 w-4" strokeWidth={1.5} />
                  )}
                  <span>{sessionActive ? "Pause session" : "Start session"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSessionActive(false);
                    setSecondsLeft(25 * 60);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#0F1B3D]/20 bg-white/60 px-3.5 text-xs font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                >
                  Reset
                </button>
              </div>
            </section>
          </div>

          {/* What is helping & What to improve next */}
          <section className="grid divide-y divide-[#0F1B3D]/10 rounded-2xl bg-[#F6EEDC] text-[#0F1B3D] md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="p-6">
              <h2 className="font-fraunces text-xl font-semibold">What is helping your growth</h2>
              <ul className="mt-4 divide-y divide-[#0F1B3D]/10 border-t border-[#0F1B3D]/10">
                {data.helping.map((item: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-3 py-3 text-sm leading-relaxed">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-800"
                      strokeWidth={1.5}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-6">
              <h2 className="font-fraunces text-xl font-semibold">What to improve next</h2>
              <ul className="mt-4 divide-y divide-[#0F1B3D]/10 border-t border-[#0F1B3D]/10">
                {data.needs_attention.map((item: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-3 py-3 text-sm leading-relaxed">
                    <Lightbulb
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#B5381A]"
                      strokeWidth={1.5}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Your Plan This Week + Where You Could Land */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-fraunces text-xl font-semibold">Your plan this week</h2>
                <Link
                  href="/student/plan"
                  className="rounded text-xs font-semibold text-[#B5381A] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                >
                  Full plan
                </Link>
              </div>
              <p className="mt-1 text-xs text-[#0F1B3D]/70">{data.study_plan.focus_summary}</p>
              <div className="mt-4 space-y-2.5">
                {data.study_plan.tasks.map((t: any) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTask(t.id)}
                    className="flex min-h-[44px] w-full items-start gap-3 rounded-xl border border-[#0F1B3D]/10 bg-white/80 p-3.5 text-left transition-colors duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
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
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium ${
                          t.is_completed ? "line-through opacity-60" : ""
                        }`}
                      >
                        {t.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#0F1B3D]/65">
                        {t.subject_code || "General"} · {t.task_type.replace("_", " ")} ·{" "}
                        {t.duration_minutes} mins
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-fraunces text-xl font-semibold">Where you could land</h2>
                  <p className="mt-0.5 text-xs text-[#0F1B3D]/70">
                    Current pace vs. improved study consistency estimate
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[#0F1B3D]/65">
                  Simulation estimate (not guaranteed)
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#0F1B3D]/75">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#FF7A59]" aria-hidden="true" />
                  <span>With improved plan (Est.)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#0F1B3D]" aria-hidden="true" />
                  <span>Current pace (Est.)</span>
                </span>
              </div>

              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.trajectory_estimate.weekly_series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,27,61,0.12)" />
                    <XAxis
                      dataKey="week"
                      stroke="#0F1B3D"
                      fontSize={12}
                      tickLine={false}
                      axisLine={{ stroke: "rgba(15,27,61,0.2)" }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      stroke="#0F1B3D"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0F1B3D",
                        border: "none",
                        borderRadius: "8px",
                        color: "#F6EEDC",
                        fontSize: "12px",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="improved"
                      name="With improved plan (Est.)"
                      stroke="#FF7A59"
                      fill="#FF7A59"
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="current"
                      name="Current pace (Est.)"
                      stroke="#0F1B3D"
                      fill="#0F1B3D"
                      fillOpacity={0.12}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-[11px] text-[#0F1B3D]/70">
                {data.trajectory_estimate.disclaimer}
              </p>
            </section>
          </div>

          {/* Coming Up */}
          <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0F1B3D]/10 pb-4">
              <h2 className="font-fraunces text-xl font-semibold">Coming up</h2>
              <Link
                href="/student/subjects"
                className="inline-flex items-center gap-1.5 rounded text-sm font-semibold text-[#B5381A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
              >
                <span>View all subjects &amp; grades</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
            <div className="mt-4 grid divide-y divide-[#0F1B3D]/10 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {data.coming_up.map((c: any, idx: number) => (
                <div
                  key={idx}
                  className="py-3 first:pt-0 last:pb-0 sm:px-5 sm:py-1 sm:first:pl-0 sm:last:pr-0"
                >
                  <span className="font-mono text-[11px] font-semibold capitalize text-[#B5381A]">
                    {String(c.type || "").toLowerCase()}
                  </span>
                  <p className="mt-1 text-sm font-semibold">{c.title}</p>
                  <p className="mt-1 text-xs text-[#0F1B3D]/70">{c.due}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </StudentShell>
  );
}
