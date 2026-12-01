"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";

export default function TeacherAttendancePage() {
  const [records, setRecords] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState<any>(null);
  const [decision, setDecision] = useState("approved");
  const [notes, setNotes] = useState("");
  const [editRow, setEditRow] = useState<any>(null);
  const [conducted, setConducted] = useState(40);
  const [attended, setAttended] = useState(34);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    const q = subjectFilter ? `?subject_id=${subjectFilter}` : "";
    apiFetch(`/attendance${q}`)
      .then((r) => setRecords(r.records || []))
      .catch((err: any) => setError(err.message || "Unable to load attendance records"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    apiFetch("/subjects")
      .then((all) => setSubjects(all.filter((s: any) => s.is_assigned_to_me)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [subjectFilter]);

  useEffect(() => {
    if (!reviewing && !editRow) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setReviewing(null);
        setEditRow(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reviewing, editRow]);

  const submitCondonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewing || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/attendance/${reviewing.id}/condonation-review`, {
        method: "POST",
        body: JSON.stringify({ decision, notes }),
      });
      setMsg(`Condonation review saved for ${reviewing.usn}.`);
      setReviewing(null);
      setNotes("");
      load();
    } catch (err: any) {
      setError(err.message || "Unable to save condonation review");
    } finally {
      setSaving(false);
    }
  };

  const saveManualAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRow || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch("/attendance/record", {
        method: "POST",
        body: JSON.stringify({
          student_id: editRow.student_id,
          subject_id: editRow.subject_id,
          total_classes_conducted: conducted,
          classes_attended: attended,
          component: editRow.component,
        }),
      });
      setMsg(`Updated attendance for ${editRow.usn} in ${editRow.subject_code}.`);
      setEditRow(null);
      load();
    } catch (err: any) {
      setError(err.message || "Unable to update attendance");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TeacherShell
      title="Attendance & Condonation Workflow"
      subtitle="85% minimum threshold · 75–85% teacher-authorized condonation review · <50% departmental attention"
    >
      {msg && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => setMsg(null)}
            aria-label="Dismiss message"
            className="rounded p-1 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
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

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-4">
        <select
          aria-label="Filter attendance by assigned subject"
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="h-10 min-w-0 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-medium text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          <option value="">All assigned subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>
        <p className="text-xs text-[#B5CBD0]">
          Sorted lowest attendance first · Audit trail enforced on all edits and condonations
        </p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
              <tr>
                <th className="px-4 py-3">USN</th>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3 text-right">Classes</th>
                <th className="px-4 py-3 text-right">Attendance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Condonation</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F5563]/60">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#B5CBD0]">
                    Loading attendance records...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#B5CBD0]">
                    No attendance records found for this filter.
                  </td>
                </tr>
              ) : (
                records.slice(0, 60).map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-[#B5CBD0]">
                      {r.usn}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-[#FBF6E9]">
                      {r.student_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-[#F4B223]">
                      {r.subject_code}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-[#B5CBD0]">
                      {r.attended}/{r.conducted}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#FBF6E9]">
                      {Number(r.percentage).toFixed(1)}%
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#B5CBD0]">{r.status_label}</td>
                    <td className="whitespace-nowrap px-4 py-3 capitalize text-[#B5CBD0]">
                      {r.condonation_status.replace("_", " ")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditRow(r);
                            setConducted(r.conducted);
                            setAttended(r.attended);
                          }}
                          className="rounded-lg border border-[#1F5563] px-2.5 py-1.5 font-medium text-[#FBF6E9] transition-colors duration-150 hover:border-[#F4B223] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewing(r);
                            setDecision("approved");
                            setNotes(r.condonation_notes || "");
                          }}
                          className="rounded-lg bg-[#F4B223] px-2.5 py-1.5 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                        >
                          Review
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {reviewing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Medical or Activity Condonation Review"
          onClick={(event) => {
            if (event.target === event.currentTarget) setReviewing(null);
          }}
        >
          <form
            onSubmit={submitCondonation}
            className="w-full max-w-md rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
              <div>
                <h3 className="font-grotesk text-lg font-semibold">
                  Medical / Activity Condonation Review
                </h3>
                <p className="mt-1 font-mono text-xs tabular-nums text-[#B5CBD0]">
                  {reviewing.student_name} ({reviewing.usn}) · {reviewing.subject_code} (
                  {Number(reviewing.percentage).toFixed(1)}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <select
                aria-label="Condonation decision"
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                className="h-11 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <option value="approved">Approve condonation recommendation</option>
                <option value="rejected">Reject condonation</option>
                <option value="pending_review">Keep pending review</option>
              </select>
              <textarea
                rows={3}
                required
                aria-label="Supporting documentation notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Supporting medical or university event documentation reference"
                className="w-full rounded-lg border border-[#1F5563] bg-[#072A33] p-3 text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {saving ? "Saving..." : "Save Audit Decision"}
              </button>
            </div>
          </form>
        </div>
      )}

      {editRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Attendance"
          onClick={(event) => {
            if (event.target === event.currentTarget) setEditRow(null);
          }}
        >
          <form
            onSubmit={saveManualAttendance}
            className="w-full max-w-md rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
              <div>
                <h3 className="font-grotesk text-lg font-semibold">Update Attendance</h3>
                <p className="mt-1 font-mono text-xs text-[#B5CBD0]">
                  {editRow.student_name} · {editRow.subject_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditRow(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="att-conducted" className="block text-[#B5CBD0]">
                  Total Conducted
                </label>
                <input
                  id="att-conducted"
                  type="number"
                  min={0}
                  value={conducted}
                  onChange={(e) => setConducted(Number(e.target.value))}
                  className="mt-1 h-11 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div>
                <label htmlFor="att-attended" className="block text-[#B5CBD0]">
                  Classes Attended
                </label>
                <input
                  id="att-attended"
                  type="number"
                  min={0}
                  max={conducted}
                  value={attended}
                  onChange={(e) => setAttended(Number(e.target.value))}
                  className="mt-1 h-11 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditRow(null)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 text-xs transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {saving ? "Saving..." : "Save Attendance"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
