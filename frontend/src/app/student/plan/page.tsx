"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  FileText,
  GitBranch,
  HeartHandshake,
  MessageSquareText,
  Send,
  UserCheck,
} from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

interface InterventionTask {
  id: number;
  title: string;
  description?: string | null;
  due_date?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
}

interface InterventionSubmission {
  id: number;
  submission_number: number;
  what_completed: string;
  what_learned?: string | null;
  what_improved?: string | null;
  remaining_difficulties?: string | null;
  additional_notes?: string | null;
  needs_further_support: boolean;
  completed_tasks_snapshot?: { completed: number; total: number; completion_pct: number } | null;
  status: string;
  teacher_feedback?: string | null;
  requested_corrections?: string | null;
  next_steps?: string | null;
  reviewed_by_teacher_name?: string | null;
  submitted_at: string;
  reviewed_at?: string | null;
}

interface StudentIntervention {
  id: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  teacher_name: string;
  intervention_type: string;
  priority: string;
  reason: string;
  why_assigned?: string | null;
  recommended_actions?: string | null;
  status: string;
  status_label: string;
  follow_up_date?: string | null;
  assigned_at?: string | null;
  acknowledged_at?: string | null;
  latest_feedback?: string | null;
  latest_feedback_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  tasks: InterventionTask[];
  task_stats: { total: number; completed: number; completion_pct: number };
  submissions: InterventionSubmission[];
  pending_submission_id?: number | null;
  outcomes: any[];
}

function formatDate(iso?: string | null) {
  if (!iso) return "-";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function priorityStyle(priority: string) {
  switch (priority) {
    case "urgent":
      return "bg-[#B5381A] text-[#F6EEDC]";
    case "high":
      return "bg-[#FF7A59]/25 text-[#8A240D] border border-[#FF7A59]/50";
    case "low":
      return "bg-[#0F1B3D]/10 text-[#0F1B3D]/80";
    default:
      return "bg-[#0F1B3D] text-[#F6EEDC]";
  }
}

function statusStyle(status: string) {
  switch (status) {
    case "completed":
      return "bg-[#155E4B]/15 text-[#155E4B] border border-[#155E4B]/30";
    case "submitted_for_review":
      return "bg-[#0F1B3D] text-[#F6EEDC]";
    case "revision_requested":
      return "bg-[#FF7A59]/25 text-[#8A240D] border border-[#B5381A]/40";
    case "cancelled":
    case "dismissed":
      return "bg-[#0F1B3D]/10 text-[#0F1B3D]/60";
    default:
      return "bg-white text-[#0F1B3D] border border-[#0F1B3D]/20";
  }
}

function submissionBadge(status: string) {
  if (status === "accepted") {
    return { label: "Accepted", cls: "bg-[#155E4B]/15 text-[#155E4B]" };
  }
  if (status === "revision_requested") {
    return { label: "Revision Requested", cls: "bg-[#FF7A59]/25 text-[#8A240D]" };
  }
  return { label: "Awaiting Review", cls: "bg-[#0F1B3D] text-[#F6EEDC]" };
}

function StudentPlanContent() {
  const searchParams = useSearchParams();
  const focusIdParam = searchParams.get("intervention_id");
  const focusId = focusIdParam ? Number(focusIdParam) : null;

  const [dash, setDash] = useState<any>(null);
  const [kg, setKg] = useState<any>(null);
  const [interventions, setInterventions] = useState<StudentIntervention[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);
  const [togglingTaskId, setTogglingTaskId] = useState<number | null>(null);
  const [submittingId, setSubmittingId] = useState<number | null>(null);

  // Per-intervention progress submission form draft state
  const [drafts, setDrafts] = useState<
    Record<
      number,
      {
        what_completed: string;
        what_learned: string;
        what_improved: string;
        remaining_difficulties: string;
        additional_notes: string;
        needs_further_support: boolean;
      }
    >
  >({});

  const loadAll = useCallback(async () => {
    try {
      const [dashRes, kgRes, ivRes] = await Promise.all([
        apiFetch("/students/me/dashboard"),
        apiFetch("/analytics/knowledge-graph"),
        apiFetch("/interventions"),
      ]);
      setDash(dashRes);
      setKg(kgRes);
      const items: StudentIntervention[] = ivRes.items || [];
      setInterventions(items);
      setExpandedId((prev) => {
        if (focusId && items.some((x) => x.id === focusId)) return focusId;
        if (prev && items.some((x) => x.id === prev)) return prev;
        return items[0]?.id ?? null;
      });
    } catch (err: any) {
      setError(err.message || "Unable to load learning plan");
    } finally {
      setLoading(false);
    }
  }, [focusId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (focusId && interventions.some((x) => x.id === focusId)) {
      setExpandedId(focusId);
    }
  }, [focusId, interventions]);

  const updateInterventionItem = (updated: StudentIntervention) => {
    setInterventions((prev) => prev.map((iv) => (iv.id === updated.id ? updated : iv)));
  };

  const getDraft = (id: number) =>
    drafts[id] || {
      what_completed: "",
      what_learned: "",
      what_improved: "",
      remaining_difficulties: "",
      additional_notes: "",
      needs_further_support: false,
    };

  const setDraftField = (id: number, patch: Partial<ReturnType<typeof getDraft>>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...getDraft(id), ...patch } }));
  };

  const toggleStudyTask = async (id: number) => {
    setActionErr(null);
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
    } catch (err: any) {
      setActionErr(err.message || "Could not update weekly study task.");
    }
  };

  const acknowledgeIntervention = async (iv: StudentIntervention) => {
    if (acknowledgingId) return;
    setAcknowledgingId(iv.id);
    setActionErr(null);
    setActionMsg(null);
    try {
      const updated = await apiFetch<StudentIntervention>(`/interventions/${iv.id}/acknowledge`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      updateInterventionItem(updated);
      setActionMsg(`Acknowledged "${iv.intervention_type}" for ${iv.subject_code}.`);
    } catch (err: any) {
      setActionErr(err.message || "Could not acknowledge support plan.");
    } finally {
      setAcknowledgingId(null);
    }
  };

  const toggleInterventionTask = async (ivId: number, taskId: number) => {
    if (togglingTaskId) return;
    setTogglingTaskId(taskId);
    setActionErr(null);
    setActionMsg(null);
    try {
      const updated = await apiFetch<StudentIntervention>(
        `/interventions/${ivId}/tasks/${taskId}/toggle`,
        { method: "POST" }
      );
      updateInterventionItem(updated);
    } catch (err: any) {
      setActionErr(err.message || "Unable to update task completion.");
    } finally {
      setTogglingTaskId(null);
    }
  };

  const submitProgress = async (e: React.FormEvent, iv: StudentIntervention) => {
    e.preventDefault();
    const draft = getDraft(iv.id);
    if (!draft.what_completed.trim() || submittingId) return;
    setSubmittingId(iv.id);
    setActionErr(null);
    setActionMsg(null);
    try {
      const updated = await apiFetch<StudentIntervention>(`/interventions/${iv.id}/submissions`, {
        method: "POST",
        body: JSON.stringify({
          what_completed: draft.what_completed.trim(),
          what_learned: draft.what_learned.trim() || null,
          what_improved: draft.what_improved.trim() || null,
          remaining_difficulties: draft.remaining_difficulties.trim() || null,
          additional_notes: draft.additional_notes.trim() || null,
          needs_further_support: draft.needs_further_support,
        }),
      });
      updateInterventionItem(updated);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[iv.id];
        return next;
      });
      setActionMsg(`Progress submitted for ${iv.subject_code}. Your faculty mentor has been notified.`);
    } catch (err: any) {
      setActionErr(err.message || "Unable to submit progress.");
    } finally {
      setSubmittingId(null);
    }
  };

  const activeCount = useMemo(
    () => interventions.filter((iv) => !["completed", "cancelled", "dismissed"].includes(iv.status)).length,
    [interventions]
  );

  return (
    <StudentShell>
      <div className="space-y-6">
        <div className="border-b border-[#F6EEDC]/[0.12] pb-6">
          <h1 className="font-fraunces text-3xl font-semibold tracking-tight text-[#F6EEDC]">
            My Learning Plan &amp; Support
          </h1>
          <p className="mt-1.5 text-sm text-[#F6EEDC]/80">
            Acknowledge faculty support plans, complete assigned steps, submit your progress, and
            track feedback alongside your weekly study routine.
          </p>
        </div>

        {(actionMsg || actionErr) && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl px-4 py-3 text-xs font-medium ${
              actionErr
                ? "border border-[#FF7A59]/50 bg-[#B5381A]/20 text-[#F6EEDC]"
                : "border border-[#F6EEDC]/20 bg-[#162652] text-[#F6EEDC]"
            }`}
          >
            {actionErr || actionMsg}
          </div>
        )}

        {loading ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-72 rounded-2xl bg-[#F6EEDC]/10 lg:col-span-7" />
            <div className="h-72 rounded-2xl bg-[#F6EEDC]/10 lg:col-span-5" />
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-[#F6EEDC] p-6 text-sm text-[#0F1B3D]">{error}</div>
        ) : (
          <>
            {/* Faculty Support Plans - Interactive Workflow */}
            <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0F1B3D]/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <HeartHandshake className="h-5 w-5 text-[#B5381A]" strokeWidth={1.5} />
                  <div>
                    <h2 className="font-fraunces text-xl font-semibold">Faculty Support Plans</h2>
                    <p className="text-xs text-[#0F1B3D]/70">
                      Personalized interventions assigned by your course faculty
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                  <span className="rounded-lg bg-[#0F1B3D] px-2.5 py-1 font-medium text-[#F6EEDC]">
                    {activeCount} Active
                  </span>
                  <span className="rounded-lg border border-[#0F1B3D]/15 bg-white px-2.5 py-1 text-[#0F1B3D]">
                    {interventions.length} Total
                  </span>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                {interventions.length === 0 ? (
                  <div className="rounded-xl border border-[#0F1B3D]/10 bg-white/80 p-6 text-sm text-[#0F1B3D]/80">
                    <p className="font-medium text-[#0F1B3D]">
                      No faculty support plans are assigned right now.
                    </p>
                    <p className="mt-1 text-xs text-[#0F1B3D]/70">
                      Keep following your Weekly Action Checklist below. Any support plan assigned
                      by a course mentor will appear here and in your notification bell.
                    </p>
                  </div>
                ) : (
                  interventions.map((iv) => {
                    const isExpanded = expandedId === iv.id;
                    const isHighlighted = focusId === iv.id;
                    const isTerminal = ["completed", "cancelled", "dismissed"].includes(iv.status);
                    const hasPendingReview =
                      Boolean(iv.pending_submission_id) || iv.status === "submitted_for_review";
                    const draft = getDraft(iv.id);

                    return (
                      <article
                        key={iv.id}
                        id={`intervention-${iv.id}`}
                        className={`rounded-2xl border bg-white/90 transition-colors ${
                          isHighlighted
                            ? "border-[#B5381A] ring-2 ring-[#FF7A59]/40"
                            : "border-[#0F1B3D]/12"
                        }`}
                      >
                        {/* Header summary row */}
                        <div className="p-4 sm:p-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-[#0F1B3D] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#F6EEDC]">
                                  {iv.subject_code}
                                </span>
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${priorityStyle(
                                    iv.priority
                                  )}`}
                                >
                                  {iv.priority} priority
                                </span>
                                <span
                                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${statusStyle(
                                    iv.status
                                  )}`}
                                >
                                  {iv.status_label}
                                </span>
                              </div>
                              <h3 className="text-base font-semibold text-[#0F1B3D]">
                                {iv.intervention_type} — {iv.subject_name}
                              </h3>
                              <p className="text-xs text-[#0F1B3D]/75">
                                Mentor: <strong className="text-[#0F1B3D]">{iv.teacher_name}</strong>{" "}
                                · Assigned {formatDate(iv.assigned_at || iv.created_at)}
                                {iv.follow_up_date ? ` · Due ${iv.follow_up_date}` : ""}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {!iv.acknowledged_at && !isTerminal && (
                                <button
                                  type="button"
                                  disabled={acknowledgingId === iv.id}
                                  onClick={() => acknowledgeIntervention(iv)}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#FF7A59] px-4 text-xs font-semibold text-[#0F1B3D] transition-colors hover:bg-[#ff8f73] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                >
                                  <UserCheck className="h-4 w-4" strokeWidth={1.5} />
                                  <span>
                                    {acknowledgingId === iv.id ? "Saving..." : "Acknowledge Plan"}
                                  </span>
                                </button>
                              )}
                              {iv.acknowledged_at && (
                                <span className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#155E4B]/10 px-3 font-mono text-[11px] font-medium text-[#155E4B]">
                                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                                  Acknowledged {formatDate(iv.acknowledged_at)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpandedId(isExpanded ? null : iv.id)}
                                aria-expanded={isExpanded}
                                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/60 px-3.5 text-xs font-semibold text-[#0F1B3D] transition-colors hover:bg-[#F6EEDC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                              >
                                <span>{isExpanded ? "Hide Workspace" : "Open Workspace"}</span>
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" strokeWidth={1.5} />
                                ) : (
                                  <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Quick task progress bar */}
                          {iv.task_stats.total > 0 && (
                            <div className="mt-3.5">
                              <div className="flex items-center justify-between text-[11px] font-medium text-[#0F1B3D]/75">
                                <span>
                                  Assigned Tasks ({iv.task_stats.completed}/{iv.task_stats.total})
                                </span>
                                <span className="font-mono tabular-nums">
                                  {iv.task_stats.completion_pct}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0F1B3D]/10">
                                <div
                                  className="h-full rounded-full bg-[#B5381A] transition-all duration-200"
                                  style={{ width: `${iv.task_stats.completion_pct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Expanded Interactive Workspace */}
                        {isExpanded && (
                          <div className="space-y-5 border-t border-[#0F1B3D]/10 bg-[#F6EEDC]/35 p-4 sm:p-5">
                            {/* Concern, Why Assigned & Recommended Actions */}
                            <div className="grid gap-3 md:grid-cols-2">
                              <div className="rounded-xl border border-[#0F1B3D]/10 bg-white p-4">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F1B3D]/60">
                                  Academic Concern &amp; Context
                                </p>
                                <p className="mt-1.5 text-sm leading-relaxed text-[#0F1B3D]">
                                  {iv.reason}
                                </p>
                                {iv.why_assigned && iv.why_assigned !== iv.reason && (
                                  <p className="mt-2 border-t border-[#0F1B3D]/10 pt-2 text-xs leading-relaxed text-[#0F1B3D]/80">
                                    <strong className="text-[#0F1B3D]">Why assigned:</strong>{" "}
                                    {iv.why_assigned}
                                  </p>
                                )}
                              </div>
                              <div className="rounded-xl border border-[#0F1B3D]/10 bg-white p-4">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F1B3D]/60">
                                  Recommended Next Actions
                                </p>
                                <p className="mt-1.5 text-sm leading-relaxed text-[#0F1B3D]/90">
                                  {iv.recommended_actions ||
                                    "Complete the assigned steps below and submit a brief summary of your progress."}
                                </p>
                                <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] text-[#0F1B3D]/70">
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3.5 w-3.5" strokeWidth={1.5} />
                                    Due: {iv.follow_up_date || "Flexible"}
                                  </span>
                                  {iv.completed_at && (
                                    <span className="inline-flex items-center gap-1 text-[#155E4B]">
                                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                                      Completed: {formatDate(iv.completed_at)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Latest Teacher Feedback Banner */}
                            {iv.latest_feedback && (
                              <div className="rounded-xl border border-[#B5381A]/30 bg-white p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-[#B5381A]">
                                    <MessageSquareText className="h-4 w-4" strokeWidth={1.5} />
                                    <span>Latest Teacher Feedback</span>
                                  </div>
                                  {iv.latest_feedback_at && (
                                    <span className="font-mono text-[11px] text-[#0F1B3D]/65">
                                      {formatDate(iv.latest_feedback_at)}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-2 text-sm leading-relaxed text-[#0F1B3D]">
                                  {iv.latest_feedback}
                                </p>
                              </div>
                            )}

                            {/* Assigned Tasks Checklist */}
                            <div className="rounded-xl border border-[#0F1B3D]/10 bg-white p-4">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="text-sm font-semibold text-[#0F1B3D]">
                                  Assigned Tasks ({iv.task_stats.completed}/{iv.task_stats.total})
                                </h4>
                                {isTerminal && (
                                  <span className="text-[11px] font-medium text-[#0F1B3D]/60">
                                    Read-only ({iv.status_label})
                                  </span>
                                )}
                              </div>
                              {iv.tasks.length === 0 ? (
                                <p className="mt-2 text-xs text-[#0F1B3D]/70">
                                  No discrete task items were listed. Review the recommended actions
                                  above and submit your progress summary when ready.
                                </p>
                              ) : (
                                <div className="mt-3 space-y-2">
                                  {iv.tasks.map((task) => (
                                    <button
                                      key={task.id}
                                      type="button"
                                      disabled={isTerminal || togglingTaskId === task.id}
                                      onClick={() => toggleInterventionTask(iv.id, task.id)}
                                      className="flex min-h-[48px] w-full items-start gap-3 rounded-xl border border-[#0F1B3D]/10 bg-[#F6EEDC]/40 p-3.5 text-left transition-colors hover:bg-[#F6EEDC]/70 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                    >
                                      {task.is_completed ? (
                                        <CheckCircle2
                                          className="mt-0.5 h-4 w-4 shrink-0 text-[#155E4B]"
                                          strokeWidth={1.75}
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
                                            task.is_completed ? "line-through opacity-65" : ""
                                          }`}
                                        >
                                          {task.title}
                                        </p>
                                        {task.description && (
                                          <p className="mt-0.5 text-xs text-[#0F1B3D]/75">
                                            {task.description}
                                          </p>
                                        )}
                                        <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-[#0F1B3D]/65">
                                          {task.due_date && <span>Due {task.due_date}</span>}
                                          {task.completed_at && (
                                            <span className="text-[#155E4B]">
                                              Done {formatDate(task.completed_at)}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Progress Submission Form */}
                            {!isTerminal && (
                              <div className="rounded-xl border border-[#0F1B3D]/10 bg-white p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="text-sm font-semibold text-[#0F1B3D]">
                                    Submit Progress for Review
                                  </h4>
                                  {hasPendingReview && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-[#0F1B3D] px-2.5 py-1 text-[11px] font-medium text-[#F6EEDC]">
                                      <Clock className="h-3 w-3" strokeWidth={1.5} />
                                      Awaiting Teacher Review
                                    </span>
                                  )}
                                </div>

                                {hasPendingReview ? (
                                  <p className="mt-2.5 rounded-lg bg-[#F6EEDC]/70 p-3 text-xs text-[#0F1B3D]/80">
                                    Your latest progress report has been sent to{" "}
                                    <strong>{iv.teacher_name}</strong>. You can submit another
                                    update once your mentor completes their review.
                                  </p>
                                ) : (
                                  <form
                                    onSubmit={(e) => submitProgress(e, iv)}
                                    className="mt-3 space-y-3 text-xs"
                                  >
                                    <div>
                                      <label
                                        htmlFor={`what-completed-${iv.id}`}
                                        className="block font-medium text-[#0F1B3D]"
                                      >
                                        What did you complete? *
                                      </label>
                                      <textarea
                                        id={`what-completed-${iv.id}`}
                                        rows={2}
                                        required
                                        minLength={3}
                                        value={draft.what_completed}
                                        onChange={(e) =>
                                          setDraftField(iv.id, { what_completed: e.target.value })
                                        }
                                        placeholder="Describe the exercises, notes, or remedial sessions you completed"
                                        className="mt-1 w-full rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/30 p-3 text-sm text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                      />
                                    </div>
                                    <div className="grid gap-3 sm:grid-cols-2">
                                      <div>
                                        <label
                                          htmlFor={`what-learned-${iv.id}`}
                                          className="block font-medium text-[#0F1B3D]"
                                        >
                                          What did you learn?
                                        </label>
                                        <input
                                          id={`what-learned-${iv.id}`}
                                          type="text"
                                          value={draft.what_learned}
                                          onChange={(e) =>
                                            setDraftField(iv.id, { what_learned: e.target.value })
                                          }
                                          placeholder="Key concepts clarified"
                                          className="mt-1 h-11 w-full rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/30 px-3 text-sm text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                        />
                                      </div>
                                      <div>
                                        <label
                                          htmlFor={`what-improved-${iv.id}`}
                                          className="block font-medium text-[#0F1B3D]"
                                        >
                                          What improved?
                                        </label>
                                        <input
                                          id={`what-improved-${iv.id}`}
                                          type="text"
                                          value={draft.what_improved}
                                          onChange={(e) =>
                                            setDraftField(iv.id, { what_improved: e.target.value })
                                          }
                                          placeholder="Quiz accuracy, attendance streak, confidence"
                                          className="mt-1 h-11 w-full rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/30 px-3 text-sm text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                        />
                                      </div>
                                    </div>
                                    <div className="grid gap-3 sm:grid-cols-2">
                                      <div>
                                        <label
                                          htmlFor={`remaining-diff-${iv.id}`}
                                          className="block font-medium text-[#0F1B3D]"
                                        >
                                          Remaining difficulties
                                        </label>
                                        <input
                                          id={`remaining-diff-${iv.id}`}
                                          type="text"
                                          value={draft.remaining_difficulties}
                                          onChange={(e) =>
                                            setDraftField(iv.id, {
                                              remaining_difficulties: e.target.value,
                                            })
                                          }
                                          placeholder="Topics still needing help"
                                          className="mt-1 h-11 w-full rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/30 px-3 text-sm text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                        />
                                      </div>
                                      <div>
                                        <label
                                          htmlFor={`additional-notes-${iv.id}`}
                                          className="block font-medium text-[#0F1B3D]"
                                        >
                                          Additional notes
                                        </label>
                                        <input
                                          id={`additional-notes-${iv.id}`}
                                          type="text"
                                          value={draft.additional_notes}
                                          onChange={(e) =>
                                            setDraftField(iv.id, {
                                              additional_notes: e.target.value,
                                            })
                                          }
                                          placeholder="Optional context for faculty review"
                                          className="mt-1 h-11 w-full rounded-xl border border-[#0F1B3D]/15 bg-[#F6EEDC]/30 px-3 text-sm text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                        />
                                      </div>
                                    </div>
                                    <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-xs font-medium text-[#0F1B3D]">
                                      <input
                                        type="checkbox"
                                        checked={draft.needs_further_support}
                                        onChange={(e) =>
                                          setDraftField(iv.id, {
                                            needs_further_support: e.target.checked,
                                          })
                                        }
                                        className="h-4 w-4 rounded border-[#0F1B3D]/30 accent-[#B5381A]"
                                      />
                                      <span>
                                        Flag that I need additional mentor guidance on remaining
                                        difficulties
                                      </span>
                                    </label>
                                    <div className="flex justify-end">
                                      <button
                                        type="submit"
                                        disabled={submittingId === iv.id}
                                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F1B3D] px-5 text-xs font-semibold text-[#F6EEDC] transition-colors hover:bg-[#172856] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                                      >
                                        <Send className="h-4 w-4" strokeWidth={1.5} />
                                        <span>
                                          {submittingId === iv.id
                                            ? "Submitting..."
                                            : iv.status === "revision_requested"
                                            ? "Submit Revised Progress"
                                            : "Submit Progress"}
                                        </span>
                                      </button>
                                    </div>
                                  </form>
                                )}
                              </div>
                            )}

                            {/* Submission & Feedback History */}
                            {iv.submissions.length > 0 && (
                              <div className="rounded-xl border border-[#0F1B3D]/10 bg-white p-4">
                                <div className="flex items-center gap-2">
                                  <FileText className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                                  <h4 className="text-sm font-semibold text-[#0F1B3D]">
                                    Submission &amp; Review History ({iv.submissions.length})
                                  </h4>
                                </div>
                                <div className="mt-3 space-y-3">
                                  {[...iv.submissions].reverse().map((sub) => {
                                    const badge = submissionBadge(sub.status);
                                    return (
                                      <div
                                        key={sub.id}
                                        className="rounded-xl border border-[#0F1B3D]/10 bg-[#F6EEDC]/35 p-3.5 text-xs"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="font-mono font-semibold text-[#0F1B3D]">
                                            Submission #{sub.submission_number} · Submitted{" "}
                                            {formatDate(sub.submitted_at)}
                                          </span>
                                          <span
                                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                                          >
                                            {badge.label}
                                          </span>
                                        </div>
                                        <p className="mt-2 text-sm text-[#0F1B3D]">
                                          <strong>Completed:</strong> {sub.what_completed}
                                        </p>
                                        {sub.what_learned && (
                                          <p className="mt-1 text-[#0F1B3D]/80">
                                            <strong>Learned:</strong> {sub.what_learned}
                                          </p>
                                        )}
                                        {sub.what_improved && (
                                          <p className="mt-1 text-[#0F1B3D]/80">
                                            <strong>Improved:</strong> {sub.what_improved}
                                          </p>
                                        )}
                                        {sub.remaining_difficulties && (
                                          <p className="mt-1 text-[#0F1B3D]/80">
                                            <strong>Difficulties:</strong>{" "}
                                            {sub.remaining_difficulties}
                                          </p>
                                        )}
                                        {sub.completed_tasks_snapshot &&
                                          sub.completed_tasks_snapshot.total > 0 && (
                                            <p className="mt-1 font-mono text-[11px] text-[#0F1B3D]/65">
                                              Tasks snapshot: {sub.completed_tasks_snapshot.completed}/
                                              {sub.completed_tasks_snapshot.total} (
                                              {sub.completed_tasks_snapshot.completion_pct}%)
                                            </p>
                                          )}
                                        {sub.teacher_feedback && (
                                          <div className="mt-2.5 rounded-lg border border-[#0F1B3D]/10 bg-white p-3">
                                            <p className="font-semibold text-[#B5381A]">
                                              Teacher Review{" "}
                                              {sub.reviewed_by_teacher_name
                                                ? `by ${sub.reviewed_by_teacher_name}`
                                                : ""}{" "}
                                              {sub.reviewed_at
                                                ? `· ${formatDate(sub.reviewed_at)}`
                                                : ""}
                                            </p>
                                            <p className="mt-1 text-xs text-[#0F1B3D]">
                                              {sub.teacher_feedback}
                                            </p>
                                            {sub.requested_corrections && (
                                              <p className="mt-1 text-xs text-[#8A240D]">
                                                <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                                                <strong>Requested updates:</strong>{" "}
                                                {sub.requested_corrections}
                                              </p>
                                            )}
                                            {sub.next_steps && (
                                              <p className="mt-1 text-xs text-[#0F1B3D]/85">
                                                <strong>Next steps:</strong> {sub.next_steps}
                                              </p>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Recorded Final / Before-After Outcomes */}
                            {iv.outcomes.length > 0 && (
                              <div className="rounded-xl border border-[#155E4B]/25 bg-white p-4">
                                <h4 className="text-sm font-semibold text-[#155E4B]">
                                  Recorded Outcome Summary
                                </h4>
                                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                  {iv.outcomes.map((o) => (
                                    <div
                                      key={o.id}
                                      className="rounded-lg border border-[#0F1B3D]/10 bg-[#F6EEDC]/40 p-3 text-xs"
                                    >
                                      <p className="font-semibold capitalize text-[#0F1B3D]">
                                        Outcome: {String(o.outcome_status || "").replace("_", " ")}
                                      </p>
                                      <p className="mt-1 font-mono tabular-nums text-[#0F1B3D]/80">
                                        Score: {o.before_score ?? "-"} → {o.after_score ?? "-"} ·
                                        Attendance: {o.before_attendance ?? "-"}% →{" "}
                                        {o.after_attendance ?? "-"}%
                                      </p>
                                      {o.notes && (
                                        <p className="mt-1 text-[#0F1B3D]/80">{o.notes}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>

            {/* Weekly Action Checklist & Knowledge Graph */}
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-5">
                <h2 className="font-fraunces text-xl font-semibold">Weekly Action Checklist</h2>
                <div className="mt-4 space-y-2.5">
                  {(dash?.study_plan?.tasks || []).length === 0 ? (
                    <p className="rounded-xl border border-[#0F1B3D]/10 bg-white/75 p-4 text-sm text-[#0F1B3D]/75">
                      No general weekly checklist items queued.
                    </p>
                  ) : (
                    (dash?.study_plan?.tasks || []).map((t: any) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleStudyTask(t.id)}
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
                    ))
                  )}
                </div>
              </section>

              <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] lg:col-span-7">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                  <h2 className="font-fraunces text-xl font-semibold">
                    AIML Knowledge Graph &amp; Prerequisites
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#0F1B3D]/75">
                  Topics recommended for revision before moving into advanced AIML subjects.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {(kg?.nodes || [])
                    .filter((n: any) => n.student_score !== null || n.prereqs.length > 0)
                    .slice(0, 8)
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
            </div>
          </>
        )}
      </div>
    </StudentShell>
  );
}

export default function StudentPlanPage() {
  return (
    <Suspense
      fallback={
        <StudentShell>
          <div className="h-72 rounded-2xl bg-[#F6EEDC]/10" />
        </StudentShell>
      }
    >
      <StudentPlanContent />
    </Suspense>
  );
}
