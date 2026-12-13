"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  HeartHandshake,
  MessageSquareText,
  X,
} from "lucide-react";
import { RiskPill } from "@/components/RiskPill";
import { apiFetch } from "@/lib/api";
import { TEACHER_MOTION, getInitials } from "@/styles/teacherTokens";

interface DrawerRowContext {
  student_id: number;
  subject_id?: number;
  student_name?: string;
  usn?: string;
  subject_code?: string;
  risk_band?: string;
  risk_probability?: number;
  attendance_pct?: number;
  ia_component_25?: number;
  coursework_total_25?: number;
}

export function StudentDetailDrawer({
  open,
  studentContext,
  returnFocusRef,
  onClose,
  onAssignIntervention,
}: {
  open: boolean;
  studentContext: DrawerRowContext | null;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onAssignIntervention?: (ctx: DrawerRowContext) => void;
}) {
  const shouldReduceMotion = useReducedMotion();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<any>(null);
  const [interventions, setInterventions] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"academics" | "interventions">("academics");

  const loadDrawerData = useCallback(async () => {
    if (!studentContext?.student_id) return;
    setLoading(true);
    setError(null);
    try {
      const [studentRes, ivRes] = await Promise.all([
        apiFetch(`/students/${studentContext.student_id}`),
        apiFetch("/interventions"),
      ]);
      setBundle(studentRes);
      const studentIvs = (ivRes?.items || []).filter(
        (iv: any) => iv.student_id === studentContext.student_id
      );
      setInterventions(studentIvs);
    } catch (err: any) {
      setError(err.message || "Unable to load student dossier");
    } finally {
      setLoading(false);
    }
  }, [studentContext?.student_id]);

  useEffect(() => {
    if (!open) return;
    previousActiveElementRef.current = document.activeElement as HTMLElement | null;
    setActiveTab("academics");
    loadDrawerData();
    const timer = setTimeout(() => closeBtnRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open, loadDrawerData]);

  const handleClose = useCallback(() => {
    onClose();
    setTimeout(() => {
      const target = returnFocusRef?.current || previousActiveElementRef.current;
      target?.focus?.();
    }, 0);
  }, [onClose, returnFocusRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, handleClose]);

  const allSubmissions = useMemo(() => {
    const out: any[] = [];
    for (const iv of interventions) {
      for (const s of iv.submissions || []) {
        out.push({ ...s, intervention_type: iv.intervention_type, subject_code: iv.subject_code });
      }
    }
    return out.sort(
      (a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime()
    );
  }, [interventions]);

  const studentName = bundle?.student?.full_name || studentContext?.student_name || "Student";
  const studentUsn = bundle?.student?.usn || studentContext?.usn || "";

  return (
    <AnimatePresence>
      {open && studentContext && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-drawer-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) handleClose();
          }}
        >
          <motion.aside
            initial={shouldReduceMotion ? { opacity: 1 } : { x: 28, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { x: 28, opacity: 0 }}
            transition={{
              duration: shouldReduceMotion ? 0 : TEACHER_MOTION.drawerSec,
              ease: TEACHER_MOTION.easeOutExpo,
            }}
            className="teacher-glass-surface flex h-full w-full max-w-2xl flex-col border-l border-[#1F5563] text-[#FBF6E9] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#1F5563] px-5 py-5 sm:px-6">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FBF6E9] font-grotesk text-sm font-semibold text-[#072A33]">
                  {getInitials(studentName)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {studentContext.risk_band && <RiskPill band={studentContext.risk_band} />}
                    {studentContext.subject_code && (
                      <span className="rounded-md border border-[#1F5563] bg-[#062229] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#FBF6E9]">
                        {studentContext.subject_code}
                      </span>
                    )}
                    {typeof studentContext.risk_probability === "number" && (
                      <span className="teacher-tabular font-mono text-xs text-[#B5CBD0]">
                        Risk index {Math.round(studentContext.risk_probability * 100)}%
                      </span>
                    )}
                  </div>
                  <h2
                    id="student-drawer-title"
                    className="mt-1.5 truncate font-grotesk text-xl font-semibold text-[#FBF6E9]"
                  >
                    {studentName}
                  </h2>
                  <p className="teacher-tabular mt-0.5 font-mono text-xs text-[#B5CBD0]">
                    {studentUsn}
                    {bundle?.student
                      ? ` · Year ${bundle.student.year} · Sem ${bundle.student.semester}`
                      : ""}
                    {bundle?.cgpa !== null && bundle?.cgpa !== undefined
                      ? ` · CGPA ${Number(bundle.cgpa).toFixed(2)}`
                      : ""}
                  </p>
                </div>
              </div>

              <button
                ref={closeBtnRef}
                type="button"
                onClick={handleClose}
                aria-label="Close student detail drawer"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1F5563] bg-[#0C3A46] text-[#FBF6E9] transition-colors duration-150 hover:bg-[#124855] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Sub-navigation Tabs */}
            <div className="flex items-center justify-between gap-3 border-b border-[#1F5563] bg-[#062229]/70 px-5 py-2.5 sm:px-6">
              <div className="flex gap-2" role="tablist" aria-label="Student detail sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "academics"}
                  onClick={() => setActiveTab("academics")}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                    activeTab === "academics"
                      ? "bg-[#FBF6E9] font-semibold text-[#072A33]"
                      : "text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>Marks &amp; Attendance ({bundle?.subjects?.length ?? 0})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "interventions"}
                  onClick={() => setActiveTab("interventions")}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
                    activeTab === "interventions"
                      ? "bg-[#FBF6E9] font-semibold text-[#072A33]"
                      : "text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
                  }`}
                >
                  <HeartHandshake className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>Interventions &amp; Submissions ({interventions.length})</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              {loading ? (
                <div className="space-y-4">
                  <div className="h-24 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60" />
                  <div className="h-44 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60" />
                  <div className="h-32 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60" />
                </div>
              ) : error ? (
                <div
                  role="alert"
                  className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 text-sm text-[#FBF6E9]"
                >
                  <p className="font-semibold">Unable to load student academic record</p>
                  <p className="mt-1 text-xs text-[#B5CBD0]">{error}</p>
                  <button
                    type="button"
                    onClick={loadDrawerData}
                    className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#F4B223] px-3.5 text-xs font-semibold text-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    Retry
                  </button>
                </div>
              ) : activeTab === "academics" ? (
                <div className="space-y-4">
                  {/* Scoped Attendance Summary */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4">
                      <p className="text-xs text-[#B5CBD0]">Scoped attendance</p>
                      <p className="teacher-tabular mt-1 font-grotesk text-2xl font-semibold text-[#FBF6E9]">
                        {bundle?.overall_attendance_pct !== undefined
                          ? `${Number(bundle.overall_attendance_pct).toFixed(1)}%`
                          : "—"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#B5CBD0]">85% VTU norm · 75% min</p>
                    </div>
                    <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4">
                      <p className="text-xs text-[#B5CBD0]">Assigned subjects</p>
                      <p className="teacher-tabular mt-1 font-grotesk text-2xl font-semibold text-[#FBF6E9]">
                        {bundle?.subjects?.length ?? 0}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#B5CBD0]">Visible by subject RBAC</p>
                    </div>
                    <div className="col-span-2 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4 sm:col-span-1">
                      <p className="text-xs text-[#B5CBD0]">Active support plans</p>
                      <p className="teacher-tabular mt-1 font-grotesk text-2xl font-semibold text-[#F4B223]">
                        {
                          interventions.filter(
                            (iv) =>
                              iv.status !== "completed" &&
                              iv.status !== "cancelled" &&
                              iv.status !== "dismissed"
                          ).length
                        }
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#B5CBD0]">
                        {interventions.length} total recorded
                      </p>
                    </div>
                  </div>

                  {/* Assigned Subjects Breakdown */}
                  {(bundle?.subjects || []).length === 0 ? (
                    <div className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 text-xs text-[#B5CBD0]">
                      No assigned subject records available for this student.
                    </div>
                  ) : (
                    (bundle?.subjects || []).map((subj: any) => {
                      const isFocused =
                        studentContext.subject_id && subj.subject_id === studentContext.subject_id;
                      return (
                        <section
                          key={subj.subject_id}
                          className={`rounded-[18px] border p-5 ${
                            isFocused
                              ? "border-[#F4B223]/60 bg-[#0C3A46]"
                              : "border-[#1F5563] bg-[#0C3A46]/80"
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
                            <div>
                              <span className="font-mono text-xs font-semibold text-[#F4B223]">
                                {subj.code} · Sem {subj.semester}
                              </span>
                              <h3 className="mt-0.5 font-grotesk text-base font-semibold text-[#FBF6E9]">
                                {subj.name}
                              </h3>
                            </div>
                            <span className="rounded-md border border-[#1F5563] bg-[#072A33] px-2.5 py-1 font-mono text-xs font-semibold text-[#FBF6E9]">
                              Grade: {subj.result?.official_grade || "-"}
                            </span>
                          </div>

                          {/* Attendance Detail */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1F5563]/80 bg-[#072A33] px-3.5 py-2.5 text-xs">
                            <span className="inline-flex items-center gap-1.5 text-[#B5CBD0]">
                              <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.6} />
                              Attendance
                            </span>
                            <span className="teacher-tabular font-mono font-semibold text-[#FBF6E9]">
                              {subj.attendance?.attended ?? 0}/{subj.attendance?.conducted ?? 0} classes
                              ({Number(subj.attendance?.percentage ?? 0).toFixed(1)}%) ·{" "}
                              {subj.attendance?.status}
                              {subj.attendance?.condonation_status &&
                              subj.attendance.condonation_status !== "none"
                                ? ` · Condonation: ${subj.attendance.condonation_status}`
                                : ""}
                            </span>
                          </div>

                          {/* Marks Breakdown */}
                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                            <div className="rounded-lg border border-[#1F5563]/70 bg-[#072A33]/70 p-2.5">
                              <p className="text-[11px] text-[#B5CBD0]">IA1 / IA2 / IA3</p>
                              <p className="teacher-tabular mt-1 font-mono font-semibold text-[#FBF6E9]">
                                {subj.marks?.ia1_50 ?? "—"} / {subj.marks?.ia2_50 ?? "—"} /{" "}
                                {subj.marks?.ia3_50 ?? "—"}
                              </p>
                            </div>
                            <div className="rounded-lg border border-[#1F5563]/70 bg-[#072A33]/70 p-2.5">
                              <p className="text-[11px] text-[#B5CBD0]">IA component (/25)</p>
                              <p className="teacher-tabular mt-1 font-mono font-semibold text-[#FBF6E9]">
                                {subj.marks?.ia_component_25 ?? "—"}
                              </p>
                            </div>
                            <div className="rounded-lg border border-[#1F5563]/70 bg-[#072A33]/70 p-2.5">
                              <p className="text-[11px] text-[#B5CBD0]">Coursework (/25)</p>
                              <p className="teacher-tabular mt-1 font-mono font-semibold text-[#FBF6E9]">
                                {subj.marks?.coursework_total_25 ?? "—"}
                              </p>
                            </div>
                            <div className="rounded-lg border border-[#1F5563]/70 bg-[#072A33]/70 p-2.5">
                              <p className="text-[11px] text-[#B5CBD0]">Overall (/100)</p>
                              <p className="teacher-tabular mt-1 font-mono font-semibold text-[#FBF6E9]">
                                {subj.marks?.overall_total_100 ?? "Pending ext."}
                              </p>
                            </div>
                          </div>

                          {subj.result?.failure_reason && subj.result.failure_reason !== "None" && (
                            <p className="mt-2.5 text-xs text-[#B5CBD0]">
                              Status note:{" "}
                              <span className="font-medium text-[#FBF6E9]">
                                {subj.result.failure_reason}
                              </span>
                            </p>
                          )}
                        </section>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Intervention History */}
                  <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5">
                    <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
                      <div className="flex items-center gap-2">
                        <ClipboardList className="h-4 w-4 text-[#B5CBD0]" strokeWidth={1.6} />
                        <h3 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                          Intervention History
                        </h3>
                      </div>
                      <Link
                        href="/teacher/interventions"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#F4B223] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <span>Manage in Kanban</span>
                        <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                      </Link>
                    </div>

                    {interventions.length === 0 ? (
                      <p className="py-4 text-xs text-[#B5CBD0]">
                        No interventions recorded yet for this student in your assigned subjects.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {interventions.map((iv) => (
                          <div
                            key={iv.id}
                            className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[#F4B223]">
                                {iv.subject_code} · {iv.intervention_type}
                              </span>
                              <span className="rounded-md border border-[#1F5563] bg-[#0C3A46] px-2 py-0.5 text-[11px] font-medium text-[#FBF6E9]">
                                {iv.status_label}
                              </span>
                            </div>
                            <p className="mt-2 leading-relaxed text-[#FBF6E9]">{iv.reason}</p>
                            <div className="teacher-tabular mt-2 flex flex-wrap gap-3 font-mono text-[11px] text-[#B5CBD0]">
                              <span>Priority: {iv.priority}</span>
                              <span>
                                Tasks: {iv.task_stats?.completed ?? 0}/{iv.task_stats?.total ?? 0}
                              </span>
                              {iv.acknowledged_at && (
                                <span className="inline-flex items-center gap-1 text-[#F4B223]">
                                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                                  Acknowledged{" "}
                                  {new Date(iv.acknowledged_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                            {iv.latest_feedback && (
                              <div className="mt-2.5 rounded-lg border border-[#1F5563] bg-[#0C3A46] p-2.5 text-[11px]">
                                <span className="font-semibold text-[#FBF6E9]">
                                  Latest teacher feedback:
                                </span>{" "}
                                <span className="text-[#B5CBD0]">{iv.latest_feedback}</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Submission & Teacher Feedback Timeline */}
                  <section className="rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5">
                    <div className="flex items-center gap-2 border-b border-[#1F5563] pb-3">
                      <MessageSquareText className="h-4 w-4 text-[#B5CBD0]" strokeWidth={1.6} />
                      <h3 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                        Student Submissions &amp; Notes
                      </h3>
                    </div>

                    {allSubmissions.length === 0 ? (
                      <p className="py-4 text-xs text-[#B5CBD0]">
                        No student progress submissions recorded yet.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {allSubmissions.map((sub) => (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[#FBF6E9]">
                                {sub.subject_code} · Submission #{sub.submission_number}
                              </span>
                              <span className="text-[11px] text-[#B5CBD0]">
                                {new Date(sub.submitted_at).toLocaleDateString()} ·{" "}
                                {sub.status.replace(/_/g, " ")}
                              </span>
                            </div>
                            <p className="mt-2 text-[#FBF6E9]">
                              <strong className="text-[#B5CBD0]">Completed:</strong>{" "}
                              {sub.what_completed}
                            </p>
                            {sub.remaining_difficulties && (
                              <p className="mt-1 text-[#B5CBD0]">
                                <strong>Remaining difficulty:</strong> {sub.remaining_difficulties}
                              </p>
                            )}
                            {sub.teacher_feedback && (
                              <p className="mt-2 rounded-lg border border-[#1F5563] bg-[#0C3A46] px-2.5 py-2 text-[#FBF6E9]">
                                <strong className="text-[#F4B223]">Teacher review:</strong>{" "}
                                {sub.teacher_feedback}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1F5563] bg-[#062229] px-5 py-4 sm:px-6">
              <span className="text-xs text-[#B5CBD0]">Press Esc to close and restore focus</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleClose}
                  className="h-9 rounded-lg border border-[#1F5563] px-3.5 text-xs font-medium text-[#B5CBD0] transition-colors duration-150 hover:bg-[#124855] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  Close
                </button>
                {onAssignIntervention && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onAssignIntervention(studentContext);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                  >
                    <HeartHandshake className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Assign intervention</span>
                  </button>
                )}
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
