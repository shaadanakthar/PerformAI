"use client";

import { useEffect, useState } from "react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch, getStoredUser, setAuthSession } from "@/lib/api";

export default function TeacherProfilePage() {
  const [me, setMe] = useState<any>(null);
  const [fullName, setFullName] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/auth/me")
      .then((res) => {
        setMe(res);
        setFullName(res.profile.full_name);
      })
      .catch((err: any) => setError(err.message || "Unable to load teacher profile"));
  }, []);

  const updateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await apiFetch("/teachers/me/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName }),
      });
      setSavedMsg(`Updated profile display spelling to "${res.full_name}" (recorded in audit log).`);
    } catch (err: any) {
      setError(err.message || "Unable to update display name");
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwSaving) return;
    setPwSaving(true);
    setPwMsg(null);
    setPwErr(null);
    try {
      const res = await apiFetch<{ access_token: string; message: string }>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setAuthSession(res.access_token, me || getStoredUser());
      setCurrentPassword("");
      setNewPassword("");
      setPwMsg(res.message);
    } catch (err: any) {
      setPwErr(err.message || "Unable to update password");
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <TeacherShell
      title="Teacher Profile"
      subtitle="Authorized faculty identity & subject assignments"
    >
      {error && (
        <div
          role="alert"
          className="mx-auto mb-4 max-w-2xl rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {error}
        </div>
      )}

      {me && (
        <div className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-6 text-sm">
          <dl className="divide-y divide-[#1F5563] border-b border-[#1F5563]">
            <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs text-[#B5CBD0]">Teacher ID</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#F4B223] sm:col-span-2">
                {me.profile.teacher_id}
              </dd>
            </div>
            <div className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs text-[#B5CBD0]">Department</dt>
              <dd className="font-medium text-[#FBF6E9] sm:col-span-2">
                {me.profile.department}
              </dd>
            </div>
          </dl>

          <form onSubmit={updateName} className="space-y-2.5 text-xs">
            <label htmlFor="teacher-display-name" className="block text-[#B5CBD0]">
              Authorized Display Name (supplied spellings are preserved unless updated here)
            </label>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
              <input
                id="teacher-display-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#1F5563] bg-[#072A33] px-3.5 text-sm text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              />
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] shrink-0 rounded-lg bg-[#F4B223] px-5 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {saving ? "Saving..." : "Save Spelling"}
              </button>
            </div>
            {savedMsg && <p className="text-[#F4B223]">{savedMsg}</p>}
          </form>

          <div>
            <h2 className="font-grotesk text-base font-semibold">Assigned Subjects</h2>
            <div className="mt-3 divide-y divide-[#1F5563] rounded-xl border border-[#1F5563] bg-[#072A33] text-xs">
              {me.profile.assigned_subjects.map((s: any) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <span>
                    <strong className="font-mono text-[#F4B223]">{s.code}</strong> — {s.name}
                  </span>
                  <span className="font-mono tabular-nums text-[#B5CBD0]">
                    Sem {s.semester} · {s.category}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={changePassword} className="space-y-3 border-t border-[#1F5563] pt-5 text-xs">
            <h2 className="font-grotesk text-base font-semibold">Security &amp; Password</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tch-cur-pw" className="block text-[#B5CBD0]">
                  Current Password
                </label>
                <input
                  id="tch-cur-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                />
              </div>
              <div>
                <label htmlFor="tch-new-pw" className="block text-[#B5CBD0]">
                  New Password (min 8 chars)
                </label>
                <input
                  id="tch-new-pw"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-sm text-[#FBF6E9]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={pwSaving}
              className="min-h-[42px] rounded-lg bg-[#F4B223] px-5 font-semibold text-[#072A33] hover:bg-[#f6bf47] disabled:opacity-60"
            >
              {pwSaving ? "Updating..." : "Update Password"}
            </button>
            {pwMsg && <p className="text-[#F4B223]">{pwMsg}</p>}
            {pwErr && <p className="text-red-300">{pwErr}</p>}
          </form>
        </div>
      )}
    </TeacherShell>
  );
}
