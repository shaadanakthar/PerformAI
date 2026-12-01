"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, CheckCircle2, HeartHandshake, X, XCircle } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";

export default function TeacherInterventionsPage() {
  const [data, setData] = useState<any>({ items: [], causation_note: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outcomeTarget, setOutcomeTarget] = useState<any>(null);
  const [afterScore, setAfterScore] = useState(68);
  const [afterAtt, setAfterAtt] = useState(86);
  const [outcomeStatus, setOutcomeStatus] = useState("improving");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    apiFetch("/interventions")
      .then(setData)
      .catch((err: any) => setError(err.message || "Unable to load interventions"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!outcomeTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOutcomeTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [outcomeTarget]);

  const decide = async (id: number, status: string) => {
    setError(null);
    try {
      await apiFetch(`/interventions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      load();
    } catch (err: any) {
      setError(err.message || "Unable to update intervention status");
    }
  };

  const saveOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeTarget || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/interventions/${outcomeTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "completed",
          after_score: Number(afterScore),
          after_attendance: Number(afterAtt),
          outcome_status: outcomeStatus,
          notes,
        }),
      });
      setOutcomeTarget(null);
      setNotes("");
      load();
    } catch (err: any) {
      setError(err.message || "Unable to record outcome");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TeacherShell
      title="Interventions & Outcome Tracker"
      subtitle="Human-approved academic support workflow · Before/after progress tracking"
    >
      {data.causation_note && (
        <div className="mb-4 rounded-xl border border-[#1F5563] bg-[#0C3A46] px-4 py-3 text-xs text-[#B5CBD0]">
          {data.causation_note}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
      ) : data.items.length === 0 ? (
        <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-8">
          <div className="max-w-lg">
            <div className="flex items-center gap-2 text-[#F4B223]">
              <HeartHandshake className="h-4 w-4" strokeWidth={1.5} />
              <span className="text-xs font-semibold">No active interventions</span>
            </div>
            <h2 className="mt-2 font-grotesk text-lg font-semibold text-[#FBF6E9]">
              No interventions proposed for your assigned subjects yet
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#B5CBD0]">
              Review student risk factors on the cohort overview or propose a targeted support plan
              (remedial classes, peer tutoring, or guardian outreach) from any student record.
            </p>
            <Link
              href="/teacher"
              className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <span>Review Cohort Overview</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {data.items.map((iv: any) => (
            <article
              key={iv.id}
              className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <HeartHandshake className="h-4 w-4 text-[#F4B223]" strokeWidth={1.5} />
                    <span className="font-grotesk text-base font-semibold">
                      {iv.intervention_type}
                    </span>
                    <span className="rounded-md bg-[#072A33] px-2 py-0.5 font-mono text-xs text-[#F4B223]">
                      {iv.subject_code}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#B5CBD0]">
                    Student: <strong className="text-[#FBF6E9]">{iv.student_name}</strong> (
                    <span className="font-mono tabular-nums">{iv.usn}</span>) · Status:{" "}
                    <span className="font-semibold capitalize text-[#F4B223]">
                      {String(iv.status || "").replace("_", " ")}
                    </span>
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-[#FBF6E9]/90">{iv.reason}</p>
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {iv.status === "proposed" && (
                    <>
                      <button
                        type="button"
                        onClick={() => decide(iv.id, "approved")}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F4B223] px-3 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <Check className="h-4 w-4" strokeWidth={1.5} />
                        <span>Approve &amp; Assign</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => decide(iv.id, "dismissed")}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#1F5563] px-3 text-[#B5CBD0] transition-colors duration-150 hover:bg-[#072A33] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        <XCircle className="h-4 w-4" strokeWidth={1.5} />
                        <span>Dismiss</span>
                      </button>
                    </>
                  )}
                  {(iv.status === "approved" || iv.status === "in_progress") && (
                    <button
                      type="button"
                      onClick={() => setOutcomeTarget(iv)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FBF6E9] px-3 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                      <span>Record Outcome</span>
                    </button>
                  )}
                </div>
              </div>

              {iv.outcomes && iv.outcomes.length > 0 && (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {iv.outcomes.map((o: any) => (
                    <div
                      key={o.id}
                      className="rounded-xl border border-[#1F5563] bg-[#072A33] p-3 text-xs"
                    >
                      <p className="font-semibold capitalize text-[#F4B223]">
                        Outcome: {String(o.outcome_status || "").replace("_", " ")}
                      </p>
                      <p className="mt-1 font-mono tabular-nums text-[#B5CBD0]">
                        Score: {o.before_score ?? "-"} → {o.after_score ?? "-"} · Att:{" "}
                        {o.before_attendance ?? "-"}% → {o.after_attendance ?? "-"}%
                      </p>
                      {o.notes && <p className="mt-1 text-[#FBF6E9]/80">{o.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {outcomeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Before and After Outcome"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOutcomeTarget(null);
          }}
        >
          <form
            onSubmit={saveOutcome}
            className="w-full max-w-md rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6 text-xs"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
              <div>
                <h3 className="font-grotesk text-lg font-semibold">Record Before/After Outcome</h3>
                <p className="mt-1 font-mono text-[#B5CBD0]">
                  {outcomeTarget.student_name} ({outcomeTarget.subject_code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#B5CBD0]">Observed After Score</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={afterScore}
                  onChange={(e) => setAfterScore(Number(e.target.value))}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div>
                <label className="block text-[#B5CBD0]">Observed After Att %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={afterAtt}
                  onChange={(e) => setAfterAtt(Number(e.target.value))}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[#B5CBD0]">Outcome Status</label>
                <select
                  value={outcomeStatus}
                  onChange={(e) => setOutcomeStatus(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <option value="improving">Improving</option>
                  <option value="stable">Stable</option>
                  <option value="needs_followup">Needs follow-up</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[#B5CBD0]">Notes</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {saving ? "Saving..." : "Save Outcome"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
