"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, FileUp, Upload, X } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiDownload, apiFetch } from "@/lib/api";

export default function TeacherAssessmentsPage() {
  const [subjects, setSubjects] = useState<any[]>([]);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(true);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>({});
  const [savingMarks, setSavingMarks] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Bulk import state
  const [importType, setImportType] = useState<"marks" | "attendance" | "students" | "teachers">(
    "marks"
  );
  const [preview, setPreview] = useState<any>(null);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitSummary, setCommitSummary] = useState<any>(null);

  useEffect(() => {
    apiFetch("/subjects")
      .then((all) => {
        const mine = all.filter((s: any) => s.is_assigned_to_me);
        setSubjects(mine);
        if (mine[0]) setSubjectId(mine[0].id);
        else setLoadingRoster(false);
      })
      .catch((err: any) => {
        setErrorMsg(err.message || "Unable to load assigned subjects");
        setLoadingRoster(false);
      });
  }, []);

  const loadRoster = () => {
    if (!subjectId) return;
    setLoadingRoster(true);
    apiFetch(`/subjects/${subjectId}/students`)
      .then((res) => setStudents(res.students || []))
      .catch((err: any) => setErrorMsg(err.message || "Unable to load student marks"))
      .finally(() => setLoadingRoster(false));
  };

  useEffect(() => {
    loadRoster();
  }, [subjectId]);

  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditing(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing]);

  const currentSubject = subjects.find((s) => s.id === subjectId);

  const openEdit = (st: any) => {
    setEditing(st);
    setErrorMsg(null);
    setForm({
      ia1_50: st.ia1_50 ?? 0,
      ia2_50: st.ia2_50 ?? 0,
      ia3_50: st.ia3_50 ?? "",
      assignment1_8: st.assignment1_8 ?? 0,
      assignment2_8: st.assignment2_8 ?? 0,
      quiz_9: st.quiz_9 ?? 0,
      lab_viva_5: st.lab_viva_5 ?? 0,
      lab_record_10: st.lab_record_10 ?? 0,
      lab_execution_10: st.lab_execution_10 ?? 0,
      external_raw_100: st.external_raw_100 ?? "",
      workflow_state: st.workflow_state || "draft",
    });
  };

  const saveMarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !subjectId || savingMarks) return;
    setSavingMarks(true);
    setErrorMsg(null);
    const payload = {
      student_id: editing.student_id,
      subject_id: subjectId,
      ia1_50: Number(form.ia1_50),
      ia2_50: Number(form.ia2_50),
      ia3_50: form.ia3_50 === "" ? null : Number(form.ia3_50),
      assignment1_8: currentSubject?.is_lab ? null : Number(form.assignment1_8),
      assignment2_8: currentSubject?.is_lab ? null : Number(form.assignment2_8),
      quiz_9: currentSubject?.is_lab ? null : Number(form.quiz_9),
      lab_viva_5: currentSubject?.is_lab ? Number(form.lab_viva_5) : null,
      lab_record_10: currentSubject?.is_lab ? Number(form.lab_record_10) : null,
      lab_execution_10: currentSubject?.is_lab ? Number(form.lab_execution_10) : null,
      external_raw_100: form.external_raw_100 === "" ? null : Number(form.external_raw_100),
      workflow_state: form.workflow_state,
    };
    try {
      const res = await apiFetch("/marks", { method: "POST", body: JSON.stringify(payload) });
      setStatusMsg(
        `Saved ${editing.usn} (${res.workflow_state}, v${res.version}): IA ${res.ia_component_25}/25 + CW ${res.coursework_total_25}/25 → ${res.overall_total_100 !== null ? `Total ${res.overall_total_100}/100` : "External Pending"} (${res.official_grade}).`
      );
      setEditing(null);
      loadRoster();
    } catch (err: any) {
      setErrorMsg(err.message || "Unable to save marks");
    } finally {
      setSavingMarks(false);
    }
  };

  const handlePreviewUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCommitSummary(null);
    setErrorMsg(null);
    setUploadingPreview(true);
    const fd = new FormData();
    fd.append("import_type", importType);
    fd.append("file", file);
    try {
      const res = await apiFetch("/imports/preview", { method: "POST", body: fd });
      setPreview(res);
    } catch (err: any) {
      setErrorMsg(err.message || "Unable to validate uploaded file");
    } finally {
      setUploadingPreview(false);
      e.target.value = "";
    }
  };

  const confirmImport = async () => {
    if (!preview?.preview_id || committing) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/imports/commit/${preview.preview_id}`, { method: "POST" });
      setCommitSummary(res);
      setPreview(null);
      loadRoster();
    } catch (err: any) {
      setErrorMsg(err.message || "Import commit failed");
    } finally {
      setCommitting(false);
    }
  };

  return (
    <TeacherShell
      title="Assessments, Marks Entry & Bulk Imports"
      subtitle="IA1/IA2/IA3 recovery · Assignment/Quiz or Lab evaluation · Draft → Submitted → Finalized versioning"
    >
      {statusMsg && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Dismiss status"
            className="rounded p-1 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#FBF6E9]"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="rounded p-1 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* Bulk Upload & Validation Card */}
      <section className="mb-6 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-grotesk text-base font-semibold">
              Bulk Excel / CSV Import Pipeline
            </h2>
            <p className="mt-0.5 text-xs text-[#B5CBD0]">
              Validates file type, required columns, USN/Teacher IDs, subject scope, mark ranges,
              and duplicates before commit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Import data type"
              value={importType}
              onChange={(e) => setImportType(e.target.value as any)}
              className="h-10 rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <option value="marks">Marks</option>
              <option value="attendance">Attendance</option>
              <option value="students">Students</option>
              <option value="teachers">Teachers</option>
            </select>
            <button
              type="button"
              onClick={() =>
                apiDownload(
                  `/imports/template/${importType}?fmt=xlsx`,
                  `${importType}_template.xlsx`
                ).catch((err: any) => setErrorMsg(err.message || "Template download failed"))
              }
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#1F5563] px-3 text-xs text-[#FBF6E9] transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <Download className="h-4 w-4" strokeWidth={1.5} />
              <span>Excel Template</span>
            </button>
            <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-within:ring-2 focus-within:ring-[#F4B223]">
              <FileUp className="h-4 w-4" strokeWidth={1.5} />
              <span>{uploadingPreview ? "Validating..." : "Upload CSV / Excel"}</span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="sr-only"
                onChange={handlePreviewUpload}
              />
            </label>
          </div>
        </div>

        {preview && (
          <div className="mt-4 rounded-xl border border-[#1F5563] bg-[#072A33] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="tabular-nums">
                Preview: <strong>{preview.valid_count}</strong> valid row(s),{" "}
                <strong className="text-[#F4B223]">{preview.error_count}</strong> error(s) out of{" "}
                {preview.total_rows}.
              </p>
              {preview.can_commit && (
                <button
                  type="button"
                  disabled={committing}
                  onClick={confirmImport}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F4B223] px-4 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <Upload className="h-4 w-4" strokeWidth={1.5} />
                  <span>{committing ? "Committing..." : "Confirm & Commit Valid Rows"}</span>
                </button>
              )}
            </div>
            {preview.errors.length > 0 && (
              <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto text-[#FBF6E9]/85">
                {preview.errors.map((err: any, i: number) => (
                  <li key={i}>
                    • Row {err.row} ({err.field}): {err.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {commitSummary && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-4 py-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span className="tabular-nums">
              Import complete: {commitSummary.successful_rows} successful,{" "}
              {commitSummary.failed_rows} failed.
            </span>
          </div>
        )}
      </section>

      {/* Subject Selector */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-4">
        <select
          aria-label="Select assigned subject for marks"
          value={subjectId || ""}
          onChange={(e) => setSubjectId(Number(e.target.value))}
          className="h-10 w-full min-w-0 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs font-semibold text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] sm:w-auto"
        >
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name} ({s.is_lab ? "Lab" : "Theory"})
            </option>
          ))}
        </select>
        <span className="font-mono text-xs tabular-nums text-[#B5CBD0]">
          {students.length} students enrolled
        </span>
      </div>

      {/* Subject Marks Table */}
      <section className="overflow-hidden rounded-2xl border border-[#1F5563] bg-[#0C3A46]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F5563] bg-[#062229] font-medium text-[#B5CBD0]">
              <tr>
                <th className="px-4 py-3">USN</th>
                <th className="px-4 py-3">Student</th>
                <th className="whitespace-nowrap px-4 py-3">IA1 / IA2 / IA3</th>
                <th className="px-4 py-3 text-right">IA (/25)</th>
                <th className="px-4 py-3 text-right">CW (/25)</th>
                <th className="px-4 py-3 text-right">Ext (/100)</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F5563]/60">
              {loadingRoster ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#B5CBD0]">
                    Loading enrolled marks...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#B5CBD0]">
                    No students enrolled in this subject.
                  </td>
                </tr>
              ) : (
                students.map((st) => (
                  <tr key={st.student_id}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-[#B5CBD0]">
                      {st.usn}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-[#FBF6E9]">
                      {st.student_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-[#B5CBD0]">
                      {st.ia1_50} / {st.ia2_50} / {st.ia3_50 ?? "-"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                      {st.ia_component_25}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                      {st.coursework_total_25}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                      {st.external_raw_100 ?? "Pending"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#F4B223]">
                      {st.overall_total_100 ?? "Pending"} ({st.official_grade})
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 capitalize text-[#B5CBD0]">
                      {st.workflow_state} (v{st.version})
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(st)}
                        className="rounded-lg bg-[#F4B223] px-3 py-1.5 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                      >
                        Edit Marks
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Marks Entry"
          onClick={(event) => {
            if (event.target === event.currentTarget) setEditing(null);
          }}
        >
          <form
            onSubmit={saveMarks}
            className="w-full max-w-lg rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6 text-xs"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#1F5563] pb-3">
              <h3 className="font-grotesk text-lg font-semibold">
                Marks Entry — {editing.student_name} ({editing.usn})
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#B5CBD0]">IA1 (/50)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={form.ia1_50}
                  onChange={(e) => setForm({ ...form, ia1_50: e.target.value })}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div>
                <label className="block text-[#B5CBD0]">IA2 (/50)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={form.ia2_50}
                  onChange={(e) => setForm({ ...form, ia2_50: e.target.value })}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div>
                <label className="block text-[#B5CBD0]">IA3 Recovery (/50)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  placeholder="Optional"
                  value={form.ia3_50}
                  onChange={(e) => setForm({ ...form, ia3_50: e.target.value })}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>

              {currentSubject?.is_lab ? (
                <>
                  <div>
                    <label className="block text-[#B5CBD0]">Viva (/5)</label>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step="0.5"
                      value={form.lab_viva_5}
                      onChange={(e) => setForm({ ...form, lab_viva_5: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#B5CBD0]">Record (/10)</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step="0.5"
                      value={form.lab_record_10}
                      onChange={(e) => setForm({ ...form, lab_record_10: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#B5CBD0]">Execution (/10)</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step="0.5"
                      value={form.lab_execution_10}
                      onChange={(e) => setForm({ ...form, lab_execution_10: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-[#B5CBD0]">Assign 1 (/8)</label>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      step="0.5"
                      value={form.assignment1_8}
                      onChange={(e) => setForm({ ...form, assignment1_8: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#B5CBD0]">Assign 2 (/8)</label>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      step="0.5"
                      value={form.assignment2_8}
                      onChange={(e) => setForm({ ...form, assignment2_8: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#B5CBD0]">Quiz (/9)</label>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      step="0.5"
                      value={form.quiz_9}
                      onChange={(e) => setForm({ ...form, quiz_9: e.target.value })}
                      className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    />
                  </div>
                </>
              )}

              <div className="col-span-2">
                <label className="block text-[#B5CBD0]">External Exam Raw (/100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={form.external_raw_100}
                  onChange={(e) => setForm({ ...form, external_raw_100: e.target.value })}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                />
              </div>
              <div>
                <label className="block text-[#B5CBD0]">Workflow</label>
                <select
                  value={form.workflow_state}
                  onChange={(e) => setForm({ ...form, workflow_state: e.target.value })}
                  className="mt-1 h-10 w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                >
                  <option value="draft">Draft</option>
                  <option value="submitted">Submitted</option>
                  <option value="finalized">Finalized</option>
                </select>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] rounded-lg border border-[#1F5563] px-4 transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMarks}
                className="min-h-[40px] rounded-lg bg-[#F4B223] px-5 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {savingMarks ? "Saving..." : "Save Versioned Marks"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
