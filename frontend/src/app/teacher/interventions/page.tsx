"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Columns3,
  FileCheck2,
  HeartHandshake,
  LayoutList,
  MessageSquarePlus,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";
import { TEACHER_MOTION, getInitials } from "@/styles/teacherTokens";

interface SubjectSummary {
  id: number;
  code: string;
  name: string;
  semester: number;
  is_assigned_to_me?: boolean | null;
}

interface RosterStudent {
  student_id: number;
  usn: string;
  student_name: string;
  attendance_pct: number;
}

interface TaskItem {
  id: number;
  title: string;
  description?: string | null;
  due_date?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
}

interface SubmissionItem {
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

interface TeacherIntervention {
  id: number;
  student_id: number;
  usn: string;
  student_name: string;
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
  tasks: TaskItem[];
  task_stats: { total: number; completed: number; completion_pct: number };
  submissions: SubmissionItem[];
  pending_submission_id?: number | null;
  outcomes: any[];
}

const INTERVENTION_TYPES = [
  "Remedial classes",
  "Peer tutor",
  "Individual academic support",
  "Additional practice",
  "Parent or guardian contact",
  "Counselor referral",
];

type KanbanBucket = "suggested" | "assigned" | "in_progress" | "outcome";

const KANBAN_COLUMNS: Array<{ key: KanbanBucket; title: string; description: string }> = [
  { key: "suggested", title: "Suggested", description: "Proposed faculty drafts" },
  { key: "assigned", title: "Assigned", description: "Approved & awaiting/acknowledged" },
  {
    key: "in_progress",
    title: "In progress",
    description: "Active tasks, submitted or in revision",
  },
  {
    key: "outcome",
    title: "Worked / Didn't",
    description: "Completed outcomes & closed plans",
  },
];

function getKanbanBucket(status: string): KanbanBucket {
  if (status === "proposed") return "suggested";
  if (status === "approved" || status === "assigned" || status === "acknowledged") return "assigned";
  if (
    status === "in_progress" ||
    status === "submitted_for_review" ||
    status === "revision_requested"
  ) {
    return "in_progress";
  }
  return "outcome";
}

function formatDate(iso?: string | null) {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function statusPillClass(status: string) {
  switch (status) {
    case "submitted_for_review":
    case "proposed":
      return "bg-[#FBF6E9] text-[#072A33] font-semibold";
    case "completed":
      return "border border-[#F4B223]/75 bg-[#F4B223]/15 text-[#F4B223] font-semibold";
    case "revision_requested":
      return "border border-[#B5CBD0]/60 bg-transparent text-[#FBF6E9] font-medium";
    default:
      return "border border-[#1F5563] bg-[#072A33] text-[#B5CBD0] font-medium";
  }
}

function TeacherInterventionsContent() {
  const shouldReduceMotion = useReducedMotion();
  const searchParams = useSearchParams();
  const focusIdParam = searchParams.get("intervention_id");
  const focusId = focusIdParam ? Number(focusIdParam) : null;

  const [data, setData] = useState<{ items: TeacherIntervention[]; causation_note: string }>({
    items: [],
    causation_note: "",
  });
  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [inspectedIvId, setInspectedIvId] = useState<number | null>(null);

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createSubjectId, setCreateSubjectId] = useState<number | "">("");
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [createStudentId, setCreateStudentId] = useState<number | "">("");
  const [createType, setCreateType] = useState(INTERVENTION_TYPES[0]);
  const [createPriority, setCreatePriority] = useState("medium");
  const [createReason, setCreateReason] = useState("");
  const [createWhy, setCreateWhy] = useState("");
  const [createActions, setCreateActions] = useState("");
  const [createDueDate, setCreateDueDate] = useState("");
  const [createTasks, setCreateTasks] = useState<
    Array<{ title: string; description: string; due_date: string }>
  >([{ title: "", description: "", due_date: "" }]);
  const [creating, setCreating] = useState(false);

  // Add Task inline state per intervention
  const [newTaskTitle, setNewTaskTitle] = useState<Record<number, string>>({});
  const [newTaskDue, setNewTaskDue] = useState<Record<number, string>>({});
  const [addingTaskId, setAddingTaskId] = useState<number | null>(null);

  // Review Submission Modal state
  const [reviewTarget, setReviewTarget] = useState<{
    iv: TeacherIntervention;
    sub: SubmissionItem | null;
  } | null>(null);
  const [feedbackText, setFeedbackText] = useState("");
  const [correctionsText, setCorrectionsText] = useState("");
  const [nextStepsText, setNextStepsText] = useState("");
  const [reviewing, setReviewing] = useState(false);

  // Outcome & Complete Modal state
  const [outcomeTarget, setOutcomeTarget] = useState<TeacherIntervention | null>(null);
  const [afterScore, setAfterScore] = useState(68);
  const [afterAtt, setAfterAtt] = useState(86);
  const [outcomeStatus, setOutcomeStatus] = useState("improving");
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [closingFeedback, setClosingFeedback] = useState("");
  const [completing, setCompleting] = useState(false);

  // Cancel / Dismiss confirmation
  const [cancelTarget, setCancelTarget] = useState<TeacherIntervention | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ivRes, subjRes] = await Promise.all([apiFetch("/interventions"), apiFetch("/subjects")]);
      const items: TeacherIntervention[] = ivRes.items || [];
      setData({ items, causation_note: ivRes.causation_note || "" });
      const assignedSubs: SubjectSummary[] = (subjRes || []).filter(
        (s: SubjectSummary) => s.is_assigned_to_me
      );
      setSubjects(assignedSubs);
      if (assignedSubs.length > 0) {
        setCreateSubjectId((prev) => (prev === "" ? assignedSubs[0].id : prev));
      }
      if (focusId && items.some((x) => x.id === focusId)) {
        setInspectedIvId(focusId);
      }
    } catch (err: any) {
      setError(err.message || "Unable to load interventions");
    } finally {
      setLoading(false);
    }
  }, [focusId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!createOpen || !createSubjectId) return;
    setRosterLoading(true);
    apiFetch(`/subjects/${createSubjectId}/students`)
      .then((res) => {
        const list: RosterStudent[] = res.students || [];
        setRoster(list);
        setCreateStudentId(list[0]?.student_id ?? "");
      })
      .catch(() => setRoster([]))
      .finally(() => setRosterLoading(false));
  }, [createOpen, createSubjectId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (reviewTarget) setReviewTarget(null);
      else if (outcomeTarget) setOutcomeTarget(null);
      else if (cancelTarget) setCancelTarget(null);
      else if (createOpen) setCreateOpen(false);
      else if (inspectedIvId !== null) setInspectedIvId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reviewTarget, outcomeTarget, cancelTarget, createOpen, inspectedIvId]);

  const replaceItem = (updated: TeacherIntervention) => {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((x) => (x.id === updated.id ? updated : x)),
    }));
  };

  const approveIntervention = async (iv: TeacherIntervention) => {
    setError(null);
    setToast(null);
    try {
      const updated = await apiFetch<TeacherIntervention>(`/interventions/${iv.id}/approve`, {
        method: "POST",
      });
      replaceItem(updated);
      setToast(`Approved and assigned "${iv.intervention_type}" to ${iv.student_name}.`);
    } catch (err: any) {
      setError(err.message || "Unable to approve intervention");
    }
  };

  const handleCreateSubmit = async (assignImmediately: boolean) => {
    if (!createSubjectId || !createStudentId || !createReason.trim() || creating) return;
    setCreating(true);
    setError(null);
    setToast(null);
    try {
      const validTasks = createTasks
        .filter((t) => t.title.trim().length >= 2)
        .map((t) => ({
          title: t.title.trim(),
          description: t.description.trim() || null,
          due_date: t.due_date || null,
        }));

      const created = await apiFetch<TeacherIntervention>("/interventions", {
        method: "POST",
        body: JSON.stringify({
          student_id: Number(createStudentId),
          subject_id: Number(createSubjectId),
          intervention_type: createType,
          priority: createPriority,
          reason: createReason.trim(),
          why_assigned: createWhy.trim() || null,
          recommended_actions: createActions.trim() || null,
          follow_up_date: createDueDate || null,
          tasks: validTasks,
          assign_immediately: assignImmediately,
        }),
      });

      setData((prev) => ({ ...prev, items: [created, ...prev.items] }));
      setCreateOpen(false);
      setCreateReason("");
      setCreateWhy("");
      setCreateActions("");
      setCreateDueDate("");
      setCreateTasks([{ title: "", description: "", due_date: "" }]);
      setToast(
        assignImmediately
          ? `Assigned "${created.intervention_type}" to ${created.student_name} (${created.subject_code}).`
          : `Saved proposal for ${created.student_name} (${created.subject_code}).`
      );
    } catch (err: any) {
      setError(err.message || "Unable to create intervention");
    } finally {
      setCreating(false);
    }
  };

  const handleAddTask = async (iv: TeacherIntervention) => {
    const title = (newTaskTitle[iv.id] || "").trim();
    if (title.length < 2 || addingTaskId) return;
    setAddingTaskId(iv.id);
    setError(null);
    try {
      const updated = await apiFetch<TeacherIntervention>(`/interventions/${iv.id}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title,
          due_date: newTaskDue[iv.id] || null,
        }),
      });
      replaceItem(updated);
      setNewTaskTitle((prev) => ({ ...prev, [iv.id]: "" }));
      setNewTaskDue((prev) => ({ ...prev, [iv.id]: "" }));
      setToast(`Added task "${title}" to ${iv.student_name}'s support plan.`);
    } catch (err: any) {
      setError(err.message || "Unable to add task");
    } finally {
      setAddingTaskId(null);
    }
  };

  const openReviewModal = (iv: TeacherIntervention) => {
    const pendingSub =
      iv.submissions.find((s) => s.id === iv.pending_submission_id) ||
      iv.submissions[iv.submissions.length - 1] ||
      null;
    setReviewTarget({ iv, sub: pendingSub });
    setFeedbackText(pendingSub?.teacher_feedback || iv.latest_feedback || "");
    setCorrectionsText(pendingSub?.requested_corrections || "");
    setNextStepsText(pendingSub?.next_steps || "");
  };

  const submitReviewDecision = async (decision: "accept" | "request_revision" | "feedback_only") => {
    if (!reviewTarget || feedbackText.trim().length < 3 || reviewing) return;
    setReviewing(true);
    setError(null);
    setToast(null);
    try {
      const updated = await apiFetch<TeacherIntervention>(
        `/interventions/${reviewTarget.iv.id}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            decision,
            teacher_feedback: feedbackText.trim(),
            requested_corrections: correctionsText.trim() || null,
            next_steps: nextStepsText.trim() || null,
            submission_id: reviewTarget.sub?.id || null,
          }),
        }
      );
      replaceItem(updated);
      setReviewTarget(null);
      setToast(
        decision === "accept"
          ? "Progress accepted and student notified."
          : decision === "request_revision"
          ? "Revision requested and student notified."
          : "Feedback saved and student notified."
      );
    } catch (err: any) {
      setError(err.message || "Unable to submit review decision");
    } finally {
      setReviewing(false);
    }
  };

  const saveCompleteAndOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeTarget || completing) return;
    setCompleting(true);
    setError(null);
    setToast(null);
    try {
      const updated = await apiFetch<TeacherIntervention>(
        `/interventions/${outcomeTarget.id}/complete`,
        {
          method: "POST",
          body: JSON.stringify({
            after_score: afterScore,
            after_attendance: afterAtt,
            outcome_status: outcomeStatus,
            notes: outcomeNotes.trim() || null,
            teacher_feedback: closingFeedback.trim() || null,
          }),
        }
      );
      replaceItem(updated);
      setOutcomeTarget(null);
      setOutcomeNotes("");
      setClosingFeedback("");
      setToast(`Marked "${outcomeTarget.intervention_type}" completed for ${outcomeTarget.student_name}.`);
    } catch (err: any) {
      setError(err.message || "Unable to complete intervention");
    } finally {
      setCompleting(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await apiFetch<TeacherIntervention>(`/interventions/${cancelTarget.id}/cancel`, {
        method: "POST",
      });
      replaceItem(updated);
      setToast(`Updated "${cancelTarget.intervention_type}" status to ${updated.status_label}.`);
      setCancelTarget(null);
    } catch (err: any) {
      setError(err.message || "Unable to cancel intervention");
    } finally {
      setCancelling(false);
    }
  };

  const filteredItems = useMemo(() => {
    return data.items.filter((iv) => {
      if (subjectFilter && String(iv.subject_id) !== subjectFilter) return false;
      if (priorityFilter && iv.priority !== priorityFilter) return false;
      if (pendingOnly && !iv.pending_submission_id) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          iv.student_name.toLowerCase().includes(q) ||
          iv.usn.toLowerCase().includes(q) ||
          iv.subject_code.toLowerCase().includes(q) ||
          iv.intervention_type.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [data.items, subjectFilter, priorityFilter, pendingOnly, searchQuery]);

  const bucketItems = useMemo(() => {
    const groups: Record<KanbanBucket, TeacherIntervention[]> = {
      suggested: [],
      assigned: [],
      in_progress: [],
      outcome: [],
    };
    for (const iv of filteredItems) {
      groups[getKanbanBucket(iv.status)].push(iv);
    }
    return groups;
  }, [filteredItems]);

  const outcomeChartData = useMemo(() => {
    const rows: Array<{ label: string; before: number; after: number }> = [];
    for (const iv of data.items) {
      const o = iv.outcomes?.[0];
      if (o && typeof o.before_score === "number" && typeof o.after_score === "number") {
        rows.push({
          label: `${iv.usn.slice(-3)}·${iv.subject_code}`,
          before: Number(o.before_score),
          after: Number(o.after_score),
        });
      }
    }
    return rows.slice(0, 12);
  }, [data.items]);

  const inspectedIv = useMemo(
    () => data.items.find((x) => x.id === inspectedIvId) || null,
    [data.items, inspectedIvId]
  );

  const pendingReviewsCount = useMemo(
    () => data.items.filter((i) => i.pending_submission_id !== null && i.pending_submission_id !== undefined).length,
    [data.items]
  );

  return (
    <TeacherShell
      title="Intervention Kanban & Follow-through"
      subtitle="Propose, approve, review student progress submissions, and verify post-support academic outcomes"
      headerAction={
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          <span>New intervention</span>
        </button>
      }
    >
      {toast && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-[18px] border border-[#F4B223]/55 bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="rounded p-1 text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] px-5 py-3 text-xs text-[#FBF6E9]"
        >
          {error}
        </div>
      )}

      {/* Summary & Filters Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[190px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#B5CBD0]"
              strokeWidth={1.6}
            />
            <input
              type="text"
              aria-label="Search interventions by student, USN, or subject"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, USN, or subject..."
              className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] pl-9 pr-3 text-sm text-[#FBF6E9] placeholder:text-[#B5CBD0]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            />
          </div>

          <select
            aria-label="Filter interventions by subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <option value="">All subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter interventions by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <button
            type="button"
            onClick={() => setPendingOnly((v) => !v)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] ${
              pendingOnly
                ? "border-[#FBF6E9] bg-[#FBF6E9] font-semibold text-[#072A33]"
                : "border-[#1F5563] bg-[#072A33] text-[#B5CBD0] hover:text-[#FBF6E9]"
            }`}
          >
            <span>Reviews ({pendingReviewsCount})</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-[#1F5563] bg-[#072A33] p-1">
          <button
            type="button"
            onClick={() => setViewMode("kanban")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors duration-150 ${
              viewMode === "kanban"
                ? "bg-[#F4B223] font-semibold text-[#072A33]"
                : "text-[#B5CBD0] hover:text-[#FBF6E9]"
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>Kanban</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors duration-150 ${
              viewMode === "list"
                ? "bg-[#F4B223] font-semibold text-[#072A33]"
                : "text-[#B5CBD0] hover:text-[#FBF6E9]"
            }`}
          >
            <LayoutList className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>Ledger</span>
          </button>
        </div>
      </div>

      {/* Kanban or List View */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-72 animate-pulse rounded-[18px] border border-[#1F5563] bg-[#0C3A46]/60"
            />
          ))}
        </div>
      ) : viewMode === "kanban" ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {KANBAN_COLUMNS.map((col) => {
            const colList = bucketItems[col.key];
            return (
              <section
                key={col.key}
                aria-label={`${col.title} column`}
                className="flex min-h-[340px] flex-col rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-4"
              >
                <div className="flex items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
                  <div>
                    <h2 className="font-grotesk text-base font-semibold text-[#FBF6E9]">
                      {col.title}
                    </h2>
                    <p className="text-[11px] text-[#B5CBD0]">{col.description}</p>
                  </div>
                  <span className="teacher-tabular rounded-full border border-[#1F5563] bg-[#072A33] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#FBF6E9]">
                    {colList.length}
                  </span>
                </div>

                <div className="mt-3 flex-1 space-y-3">
                  {colList.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#1F5563] px-3 py-6 text-center text-xs text-[#B5CBD0]">
                      No interventions in {col.title.toLowerCase()}.
                    </p>
                  ) : (
                    colList.map((iv) => {
                      const hasPendingSub = Boolean(iv.pending_submission_id);
                      const latestOutcome = iv.outcomes?.[0];
                      return (
                        <article
                          key={iv.id}
                          className="rounded-[14px] border border-[#1F5563] bg-[#072A33] p-3.5 text-xs transition-colors duration-150 hover:border-[#F4B223]/55 hover:bg-[#124855]/75"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0C3A46] font-grotesk text-[11px] font-semibold text-[#FBF6E9]">
                                {getInitials(iv.student_name)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[#FBF6E9]">
                                  {iv.student_name}
                                </p>
                                <p className="teacher-tabular truncate font-mono text-[11px] text-[#B5CBD0]">
                                  {iv.usn} · {iv.subject_code}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${statusPillClass(
                                iv.status
                              )}`}
                            >
                              {iv.status_label}
                            </span>
                          </div>

                          <p className="mt-2 font-medium text-[#FBF6E9]">{iv.intervention_type}</p>
                          <p className="mt-1 line-clamp-2 leading-relaxed text-[#B5CBD0]">
                            {iv.reason}
                          </p>

                          <div className="teacher-tabular mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#1F5563]/70 pt-2.5 font-mono text-[11px] text-[#B5CBD0]">
                            <span className="uppercase">{iv.priority}</span>
                            <span>
                              Tasks {iv.task_stats.completed}/{iv.task_stats.total}
                            </span>
                            {iv.follow_up_date && <span>Due {formatDate(iv.follow_up_date)}</span>}
                          </div>

                          {hasPendingSub && (
                            <div className="mt-2 rounded-lg bg-[#FBF6E9] px-2.5 py-1.5 text-[11px] font-semibold text-[#072A33]">
                              Student submission awaiting review
                            </div>
                          )}

                          {latestOutcome && (
                            <div className="mt-2 rounded-lg border border-[#1F5563] bg-[#0C3A46] px-2.5 py-1.5 text-[11px] text-[#FBF6E9]">
                              Outcome:{" "}
                              <strong className="text-[#F4B223]">
                                {latestOutcome.outcome_status.replace(/_/g, " ")}
                              </strong>
                              {typeof latestOutcome.after_score === "number" &&
                                ` (${latestOutcome.before_score ?? "—"} → ${latestOutcome.after_score})`}
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            {iv.status === "proposed" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => approveIntervention(iv)}
                                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#F4B223] px-2.5 text-[11px] font-semibold text-[#072A33] hover:bg-[#f6bf47]"
                                >
                                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  <span>Approve &amp; assign</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelTarget(iv)}
                                  className="h-8 rounded-lg border border-[#1F5563] px-2.5 text-[11px] font-medium text-[#B5CBD0] hover:bg-[#0C3A46] hover:text-[#FBF6E9]"
                                >
                                  Dismiss
                                </button>
                              </>
                            )}

                            {(col.key === "assigned" || col.key === "in_progress") && (
                              <>
                                {(hasPendingSub || iv.submissions.length > 0) && (
                                  <button
                                    type="button"
                                    onClick={() => openReviewModal(iv)}
                                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#F4B223] px-2.5 text-[11px] font-semibold text-[#072A33] hover:bg-[#f6bf47]"
                                  >
                                    <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    <span>Review</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOutcomeTarget(iv);
                                    setOutcomeStatus("improving");
                                    setClosingFeedback(iv.latest_feedback || "");
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#1F5563] bg-[#0C3A46] px-2.5 text-[11px] font-medium text-[#FBF6E9] hover:border-[#F4B223]"
                                >
                                  <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                                  <span>Complete</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => setInspectedIvId(iv.id)}
                              className="h-8 rounded-lg border border-[#1F5563] px-2.5 text-[11px] font-medium text-[#B5CBD0] hover:bg-[#0C3A46] hover:text-[#FBF6E9]"
                            >
                              Details
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* Detailed Ledger Table Mode */
        <section className="overflow-hidden rounded-[18px] border border-[#1F5563] bg-[#0C3A46]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3">Subject</th>
                  <th className="px-3 py-3">Plan &amp; Priority</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Tasks</th>
                  <th className="px-3 py-3 text-right">Submissions</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F5563]/60">
                {filteredItems.map((iv) => (
                  <tr key={iv.id} className="hover:bg-[#124855]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#FBF6E9]">{iv.student_name}</p>
                      <p className="teacher-tabular font-mono text-[11px] text-[#B5CBD0]">
                        {iv.usn}
                      </p>
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold text-[#FBF6E9]">
                      {iv.subject_code}
                    </td>
                    <td className="px-3 py-3">
                      <p className="text-[#FBF6E9]">{iv.intervention_type}</p>
                      <p className="text-[11px] uppercase text-[#B5CBD0]">{iv.priority}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] ${statusPillClass(
                          iv.status
                        )}`}
                      >
                        {iv.status_label}
                      </span>
                    </td>
                    <td className="teacher-tabular px-3 py-3 text-right font-mono text-[#FBF6E9]">
                      {iv.task_stats.completed}/{iv.task_stats.total}
                    </td>
                    <td className="teacher-tabular px-3 py-3 text-right font-mono text-[#B5CBD0]">
                      {iv.submissions.length}
                      {iv.pending_submission_id ? " (pending)" : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        {iv.status === "proposed" && (
                          <button
                            type="button"
                            onClick={() => approveIntervention(iv)}
                            className="h-8 rounded-lg bg-[#F4B223] px-2.5 text-[11px] font-semibold text-[#072A33]"
                          >
                            Assign
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectedIvId(iv.id)}
                          className="h-8 rounded-lg border border-[#1F5563] px-2.5 text-[11px] text-[#FBF6E9] hover:bg-[#072A33]"
                        >
                          Manage
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Before / After Outcomes Chart (Real outcome records only — never fabricated) */}
      <section className="mt-6 rounded-[18px] border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F5563] pb-3">
          <div>
            <p className="teacher-section-label text-[#B5CBD0]">Outcome Tracking</p>
            <h2 className="mt-1 font-grotesk text-base font-semibold text-[#FBF6E9]">
              Recorded Before vs. After Performance
            </h2>
          </div>
          {data.causation_note && (
            <p className="max-w-xl text-[11px] text-[#B5CBD0]">{data.causation_note}</p>
          )}
        </div>

        {outcomeChartData.length === 0 ? (
          <p className="py-6 text-xs text-[#B5CBD0]">
            No completed intervention outcome pairs recorded yet. Completing an intervention with
            post-support score/attendance metrics will populate this comparison chart.
          </p>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={outcomeChartData}>
                <CartesianGrid stroke="#1F5563" strokeDasharray="3 3" />
                <XAxis dataKey="label" stroke="#B5CBD0" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#B5CBD0" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#072A33",
                    borderColor: "#1F5563",
                    color: "#FBF6E9",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", color: "#B5CBD0" }} />
                <Line
                  type="monotone"
                  dataKey="before"
                  name="Before score"
                  stroke="#B5CBD0"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="after"
                  name="After score"
                  stroke="#F4B223"
                  strokeWidth={2.5}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Intervention Workflow Detail Drawer / Modal */}
      <AnimatePresence>
        {inspectedIv && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/70"
            role="dialog"
            aria-modal="true"
            aria-label={`Manage intervention for ${inspectedIv.student_name}`}
            onClick={(event) => {
              if (event.target === event.currentTarget) setInspectedIvId(null);
            }}
          >
            <motion.aside
              initial={shouldReduceMotion ? { opacity: 1 } : { x: 24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { x: 24, opacity: 0 }}
              transition={{
                duration: shouldReduceMotion ? 0 : TEACHER_MOTION.drawerSec,
                ease: TEACHER_MOTION.easeOutExpo,
              }}
              className="teacher-glass-surface flex h-full w-full max-w-2xl flex-col border-l border-[#1F5563] text-[#FBF6E9] shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4 border-b border-[#1F5563] px-6 py-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] ${statusPillClass(
                        inspectedIv.status
                      )}`}
                    >
                      {inspectedIv.status_label}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#F4B223]">
                      {inspectedIv.subject_code}
                    </span>
                  </div>
                  <h3 className="mt-1.5 font-grotesk text-xl font-semibold text-[#FBF6E9]">
                    {inspectedIv.student_name} · {inspectedIv.intervention_type}
                  </h3>
                  <p className="teacher-tabular mt-0.5 font-mono text-xs text-[#B5CBD0]">
                    {inspectedIv.usn} · Assigned {formatDate(inspectedIv.assigned_at)} · Due{" "}
                    {formatDate(inspectedIv.follow_up_date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedIvId(null)}
                  aria-label="Close intervention details"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F5563] bg-[#0C3A46] hover:bg-[#124855]"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
                {/* Summary & Rationale */}
                <div className="rounded-[14px] border border-[#1F5563] bg-[#0C3A46] p-4">
                  <p className="font-semibold text-[#FBF6E9]">Academic concern</p>
                  <p className="mt-1 leading-relaxed text-[#B5CBD0]">{inspectedIv.reason}</p>
                  {inspectedIv.why_assigned && inspectedIv.why_assigned !== inspectedIv.reason && (
                    <p className="mt-2 leading-relaxed text-[#B5CBD0]">
                      <strong className="text-[#FBF6E9]">Rationale:</strong>{" "}
                      {inspectedIv.why_assigned}
                    </p>
                  )}
                  {inspectedIv.recommended_actions && (
                    <p className="mt-2 leading-relaxed text-[#B5CBD0]">
                      <strong className="text-[#FBF6E9]">Recommended actions:</strong>{" "}
                      {inspectedIv.recommended_actions}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-[#B5CBD0]">
                    {inspectedIv.acknowledged_at ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#F4B223]">
                        <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Acknowledged {formatDate(inspectedIv.acknowledged_at)}
                      </span>
                    ) : (
                      <span>Awaiting student acknowledgement</span>
                    )}
                    {inspectedIv.follow_up_date && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" strokeWidth={1.6} />
                        Follow-up {formatDate(inspectedIv.follow_up_date)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Tasks & Inline Add Task */}
                <div className="rounded-[14px] border border-[#1F5563] bg-[#0C3A46] p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-grotesk text-sm font-semibold text-[#FBF6E9]">
                      Assigned Tasks ({inspectedIv.task_stats.completed}/
                      {inspectedIv.task_stats.total})
                    </h4>
                    <span className="teacher-tabular font-mono font-semibold text-[#F4B223]">
                      {inspectedIv.task_stats.completion_pct}%
                    </span>
                  </div>

                  {inspectedIv.tasks.length === 0 ? (
                    <p className="mt-2 text-[#B5CBD0]">No tasks attached yet.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {inspectedIv.tasks.map((t) => (
                        <li
                          key={t.id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 py-2"
                        >
                          <div className="flex items-start gap-2">
                            {t.is_completed ? (
                              <CheckCircle2
                                className="mt-0.5 h-4 w-4 shrink-0 text-[#F4B223]"
                                strokeWidth={1.75}
                              />
                            ) : (
                              <Circle
                                className="mt-0.5 h-4 w-4 shrink-0 text-[#B5CBD0]"
                                strokeWidth={1.6}
                              />
                            )}
                            <div>
                              <p
                                className={
                                  t.is_completed
                                    ? "line-through text-[#B5CBD0]"
                                    : "font-medium text-[#FBF6E9]"
                                }
                              >
                                {t.title}
                              </p>
                              {t.description && (
                                <p className="mt-0.5 text-[11px] text-[#B5CBD0]">{t.description}</p>
                              )}
                            </div>
                          </div>
                          {t.due_date && (
                            <span className="shrink-0 font-mono text-[10px] text-[#B5CBD0]">
                              {formatDate(t.due_date)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {!["completed", "cancelled", "dismissed"].includes(inspectedIv.status) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="Add another student task..."
                        value={newTaskTitle[inspectedIv.id] || ""}
                        onChange={(e) =>
                          setNewTaskTitle((prev) => ({ ...prev, [inspectedIv.id]: e.target.value }))
                        }
                        className="h-9 min-w-[180px] flex-1 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      />
                      <input
                        type="date"
                        value={newTaskDue[inspectedIv.id] || ""}
                        onChange={(e) =>
                          setNewTaskDue((prev) => ({ ...prev, [inspectedIv.id]: e.target.value }))
                        }
                        className="h-9 rounded-lg border border-[#1F5563] bg-[#072A33] px-2.5 text-xs text-[#FBF6E9]"
                      />
                      <button
                        type="button"
                        disabled={addingTaskId === inspectedIv.id}
                        onClick={() => handleAddTask(inspectedIv)}
                        className="h-9 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-semibold text-[#F4B223] hover:bg-[#124855]"
                      >
                        {addingTaskId === inspectedIv.id ? "Adding..." : "Add task"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Progress Submissions */}
                <div className="rounded-[14px] border border-[#1F5563] bg-[#0C3A46] p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-grotesk text-sm font-semibold text-[#FBF6E9]">
                      Progress Submissions ({inspectedIv.submissions.length})
                    </h4>
                    {inspectedIv.submissions.length > 0 &&
                      !["completed", "cancelled", "dismissed"].includes(inspectedIv.status) && (
                        <button
                          type="button"
                          onClick={() => openReviewModal(inspectedIv)}
                          className="h-8 rounded-lg bg-[#F4B223] px-3 text-[11px] font-semibold text-[#072A33]"
                        >
                          Review submission
                        </button>
                      )}
                  </div>
                  {inspectedIv.submissions.length === 0 ? (
                    <p className="mt-2 text-[#B5CBD0]">No student progress submissions yet.</p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {inspectedIv.submissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-lg border border-[#1F5563] bg-[#072A33] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#FBF6E9]">
                              Submission #{sub.submission_number}
                            </span>
                            <span className="font-mono text-[11px] text-[#B5CBD0]">
                              {formatDate(sub.submitted_at)} · {sub.status.replace(/_/g, " ")}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[#FBF6E9]">{sub.what_completed}</p>
                          {sub.remaining_difficulties && (
                            <p className="mt-1 text-[#B5CBD0]">
                              <strong>Difficulties:</strong> {sub.remaining_difficulties}
                            </p>
                          )}
                          {sub.teacher_feedback && (
                            <p className="mt-2 rounded bg-[#0C3A46] px-2.5 py-1.5 text-[#FBF6E9]">
                              <strong className="text-[#F4B223]">Feedback:</strong>{" "}
                              {sub.teacher_feedback}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F5563] bg-[#062229] px-6 py-4">
                <div className="flex flex-wrap gap-2">
                  {inspectedIv.status === "proposed" && (
                    <button
                      type="button"
                      onClick={() => approveIntervention(inspectedIv)}
                      className="h-9 rounded-lg bg-[#F4B223] px-3.5 text-xs font-semibold text-[#072A33]"
                    >
                      Approve &amp; assign
                    </button>
                  )}
                  {!["proposed", "completed", "cancelled", "dismissed"].includes(
                    inspectedIv.status
                  ) && (
                    <>
                      <button
                        type="button"
                        onClick={() => openReviewModal(inspectedIv)}
                        className="h-9 rounded-lg border border-[#F4B223]/60 px-3.5 text-xs font-semibold text-[#F4B223] hover:bg-[#124855]"
                      >
                        Provide feedback
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOutcomeTarget(inspectedIv);
                          setOutcomeStatus("improving");
                          setClosingFeedback(inspectedIv.latest_feedback || "");
                        }}
                        className="h-9 rounded-lg bg-[#F4B223] px-3.5 text-xs font-semibold text-[#072A33]"
                      >
                        Mark complete &amp; record outcome
                      </button>
                    </>
                  )}
                  {!["completed", "cancelled", "dismissed"].includes(inspectedIv.status) && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(inspectedIv)}
                      className="h-9 rounded-lg border border-[#1F5563] px-3 text-xs text-[#B5CBD0] hover:bg-[#124855] hover:text-[#FBF6E9]"
                    >
                      {inspectedIv.status === "proposed" ? "Dismiss" : "Cancel plan"}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedIvId(null)}
                  className="h-9 rounded-lg border border-[#1F5563] px-3.5 text-xs text-[#FBF6E9]"
                >
                  Close
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Create Intervention Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create Academic Intervention"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="teacher-glass-surface max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[18px] border border-[#1F5563] p-6 text-[#FBF6E9] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
              <div className="flex items-center gap-2">
                <HeartHandshake className="h-5 w-5 text-[#F4B223]" strokeWidth={1.75} />
                <h3 className="font-grotesk text-lg font-semibold">
                  Create &amp; Assign Intervention
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded p-1.5 hover:bg-[#124855]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Assigned subject</label>
                  <select
                    value={createSubjectId}
                    onChange={(e) => setCreateSubjectId(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Enrolled student</label>
                  <select
                    value={createStudentId}
                    disabled={rosterLoading || roster.length === 0}
                    onChange={(e) => setCreateStudentId(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                  >
                    {rosterLoading ? (
                      <option>Loading roster...</option>
                    ) : roster.length === 0 ? (
                      <option>No enrolled students</option>
                    ) : (
                      roster.map((st) => (
                        <option key={st.student_id} value={st.student_id}>
                          {st.student_name} ({st.usn}) — {Number(st.attendance_pct).toFixed(0)}%
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Type</label>
                  <select
                    value={createType}
                    onChange={(e) => setCreateType(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                  >
                    {INTERVENTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Priority</label>
                  <select
                    value={createPriority}
                    onChange={(e) => setCreatePriority(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Due date</label>
                  <input
                    type="date"
                    value={createDueDate}
                    onChange={(e) => setCreateDueDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[#B5CBD0]">Academic concern *</label>
                <textarea
                  rows={2}
                  value={createReason}
                  onChange={(e) => setCreateReason(e.target.value)}
                  placeholder="Describe the specific attendance or assessment concern..."
                  className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-sm text-[#FBF6E9]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">Why assigned</label>
                  <textarea
                    rows={2}
                    value={createWhy}
                    onChange={(e) => setCreateWhy(e.target.value)}
                    placeholder="Context visible to the student..."
                    className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-xs text-[#FBF6E9]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#B5CBD0]">
                    Recommended actions
                  </label>
                  <textarea
                    rows={2}
                    value={createActions}
                    onChange={(e) => setCreateActions(e.target.value)}
                    placeholder="Concrete expectations..."
                    className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-xs text-[#FBF6E9]"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="font-medium text-[#B5CBD0]">Student tasks</label>
                  <button
                    type="button"
                    onClick={() =>
                      setCreateTasks((prev) => [
                        ...prev,
                        { title: "", description: "", due_date: "" },
                      ])
                    }
                    className="text-[11px] font-semibold text-[#F4B223]"
                  >
                    + Add another task
                  </button>
                </div>
                <div className="space-y-2">
                  {createTasks.map((t, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-xl border border-[#1F5563] bg-[#072A33] p-2.5 sm:grid-cols-12"
                    >
                      <input
                        type="text"
                        placeholder="Task title"
                        value={t.title}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCreateTasks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, title: v } : row))
                          );
                        }}
                        className="h-9 rounded border border-[#1F5563] bg-[#0C3A46] px-2.5 text-xs text-[#FBF6E9] sm:col-span-7"
                      />
                      <input
                        type="date"
                        value={t.due_date}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCreateTasks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, due_date: v } : row))
                          );
                        }}
                        className="h-9 rounded border border-[#1F5563] bg-[#0C3A46] px-2 text-xs text-[#FBF6E9] sm:col-span-4"
                      />
                      {createTasks.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCreateTasks((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove task"
                          className="inline-flex h-9 items-center justify-center rounded border border-[#1F5563] text-[#B5CBD0] hover:text-[#FBF6E9] sm:col-span-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2.5 border-t border-[#1F5563] pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs text-[#B5CBD0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creating || !createReason.trim() || !createStudentId}
                onClick={() => handleCreateSubmit(false)}
                className="min-h-[40px] rounded-lg border border-[#FBF6E9]/40 bg-[#072A33] px-4 text-xs font-semibold text-[#FBF6E9] disabled:opacity-50"
              >
                Save as proposal
              </button>
              <button
                type="button"
                disabled={creating || !createReason.trim() || !createStudentId}
                onClick={() => handleCreateSubmit(true)}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] disabled:opacity-50"
              >
                {creating ? "Saving..." : "Approve & assign now"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Student Submission Modal */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Review Student Progress Submission"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewTarget(null);
          }}
        >
          <div className="teacher-glass-surface max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-[18px] border border-[#1F5563] p-6 text-[#FBF6E9]">
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
              <div>
                <h3 className="font-grotesk text-lg font-semibold">Review Student Progress</h3>
                <p className="text-xs text-[#B5CBD0]">
                  {reviewTarget.iv.student_name} ({reviewTarget.iv.usn}) ·{" "}
                  {reviewTarget.iv.subject_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                aria-label="Close modal"
                className="rounded p-1.5 hover:bg-[#124855]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reviewTarget.sub && (
              <div className="mt-4 rounded-xl border border-[#1F5563] bg-[#072A33] p-4 text-xs">
                <p className="font-semibold text-[#F4B223]">
                  Submission #{reviewTarget.sub.submission_number}
                </p>
                <p className="mt-1.5 text-[#FBF6E9]">{reviewTarget.sub.what_completed}</p>
                {reviewTarget.sub.remaining_difficulties && (
                  <p className="mt-1 text-[#B5CBD0]">
                    <strong>Remaining difficulties:</strong>{" "}
                    {reviewTarget.sub.remaining_difficulties}
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-[#B5CBD0]">Teacher feedback *</label>
                <textarea
                  rows={3}
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Provide specific academic guidance..."
                  className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-sm text-[#FBF6E9]"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[#B5CBD0]">
                  Requested corrections (if returning)
                </label>
                <input
                  type="text"
                  value={correctionsText}
                  onChange={(e) => setCorrectionsText(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[#B5CBD0]">Next steps</label>
                <input
                  type="text"
                  value={nextStepsText}
                  onChange={(e) => setNextStepsText(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-[#1F5563] pt-4">
              <button
                type="button"
                disabled={reviewing || feedbackText.trim().length < 3}
                onClick={() => submitReviewDecision("request_revision")}
                className="min-h-[40px] rounded-lg border border-[#B5CBD0]/50 px-3.5 text-xs font-semibold text-[#FBF6E9] disabled:opacity-50"
              >
                Request revision
              </button>
              <button
                type="button"
                disabled={reviewing || feedbackText.trim().length < 3}
                onClick={() => submitReviewDecision("feedback_only")}
                className="min-h-[40px] rounded-lg border border-[#1F5563] bg-[#072A33] px-3.5 text-xs font-medium text-[#FBF6E9] disabled:opacity-50"
              >
                Send feedback only
              </button>
              <button
                type="button"
                disabled={reviewing || feedbackText.trim().length < 3}
                onClick={() => submitReviewDecision("accept")}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] disabled:opacity-50"
              >
                Accept progress
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete & Record Outcome Modal */}
      {outcomeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Complete Intervention & Record Outcome"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOutcomeTarget(null);
          }}
        >
          <form
            onSubmit={saveCompleteAndOutcome}
            className="teacher-glass-surface w-full max-w-md rounded-[18px] border border-[#1F5563] p-6 text-[#FBF6E9]"
          >
            <div className="flex items-center justify-between border-b border-[#1F5563] pb-3">
              <div>
                <h3 className="font-grotesk text-lg font-semibold">Complete Intervention</h3>
                <p className="text-xs text-[#B5CBD0]">
                  {outcomeTarget.student_name} · {outcomeTarget.subject_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                aria-label="Close modal"
                className="rounded p-1.5 hover:bg-[#124855]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[#B5CBD0]">After score (/100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={afterScore}
                    onChange={(e) => setAfterScore(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono text-sm text-[#FBF6E9]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[#B5CBD0]">After attendance (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={afterAtt}
                    onChange={(e) => setAfterAtt(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono text-sm text-[#FBF6E9]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[#B5CBD0]">Outcome status</label>
                <select
                  value={outcomeStatus}
                  onChange={(e) => setOutcomeStatus(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                >
                  <option value="improving">Improving</option>
                  <option value="stable">Stable</option>
                  <option value="needs_followup">Needs follow-up</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[#B5CBD0]">Closing teacher feedback</label>
                <textarea
                  rows={2}
                  value={closingFeedback}
                  onChange={(e) => setClosingFeedback(e.target.value)}
                  className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-sm text-[#FBF6E9]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#B5CBD0]">Outcome notes</label>
                <textarea
                  rows={2}
                  value={outcomeNotes}
                  onChange={(e) => setOutcomeNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-sm text-[#FBF6E9]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs text-[#B5CBD0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={completing}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] disabled:opacity-50"
              >
                {completing ? "Saving..." : "Mark complete"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel / Dismiss Confirmation Modal */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm cancel or dismiss"
        >
          <div className="teacher-glass-surface w-full max-w-md rounded-[18px] border border-[#1F5563] p-6 text-[#FBF6E9]">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F4B223]" strokeWidth={1.75} />
              <div>
                <h3 className="font-grotesk text-base font-semibold">
                  {cancelTarget.status === "proposed"
                    ? "Dismiss proposed intervention?"
                    : "Cancel assigned intervention?"}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#B5CBD0]">
                  This closes &ldquo;{cancelTarget.intervention_type}&rdquo; for{" "}
                  {cancelTarget.student_name} ({cancelTarget.subject_code}).
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="min-h-[38px] rounded-lg border border-[#1F5563] px-4 text-xs text-[#B5CBD0]"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={confirmCancel}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FBF6E9] px-4 text-xs font-semibold text-[#072A33] disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{cancelling ? "Updating..." : "Confirm"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </TeacherShell>
  );
}

export default function TeacherInterventionsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#072A33] text-sm text-[#B5CBD0]">
          Loading interventions workflow...
        </div>
      }
    >
      <TeacherInterventionsContent />
    </Suspense>
  );
}
