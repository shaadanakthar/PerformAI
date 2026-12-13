"use client";

import { useEffect, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch, getStoredUser, setAuthSession } from "@/lib/api";

export default function StudentProfilePage() {
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/auth/me")
      .then(setMe)
      .catch((err: any) => setError(err.message || "Unable to load profile"));
  }, []);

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
    <StudentShell>
      <div className="mx-auto max-w-2xl rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] sm:p-8">
        <h1 className="font-fraunces text-2xl font-semibold">Student Profile</h1>
        {error ? (
          <p className="mt-4 text-sm text-[#9F2D12]">{error}</p>
        ) : me ? (
          <>
          <dl className="mt-5 divide-y divide-[#0F1B3D]/10 border-t border-[#0F1B3D]/10 text-sm">
            <div className="grid gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs font-medium text-[#0F1B3D]/65">Full Name</dt>
              <dd className="font-semibold sm:col-span-2">{me.profile.full_name}</dd>
            </div>
            <div className="grid gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs font-medium text-[#0F1B3D]/65">USN</dt>
              <dd className="font-mono font-semibold tabular-nums sm:col-span-2">
                {me.profile.usn}
              </dd>
            </div>
            <div className="grid gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs font-medium text-[#0F1B3D]/65">Department</dt>
              <dd className="font-medium sm:col-span-2">{me.profile.department}</dd>
            </div>
            <div className="grid gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs font-medium text-[#0F1B3D]/65">Academic Year / Scope</dt>
              <dd className="font-medium tabular-nums sm:col-span-2">
                Year {me.profile.year} · Semesters {me.profile.semesters_in_scope}
              </dd>
            </div>
            <div className="grid gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
              <dt className="text-xs font-medium text-[#0F1B3D]/65">Record Classification</dt>
              <dd className="text-xs font-semibold text-[#B5381A] sm:col-span-2">
                {me.profile.data_type}
              </dd>
            </div>
          </dl>
          <form onSubmit={changePassword} className="mt-6 space-y-3 border-t border-[#0F1B3D]/10 pt-5 text-xs">
            <h2 className="font-fraunces text-lg font-semibold">Security &amp; Password</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="st-cur-pw" className="block font-medium text-[#0F1B3D]/75">
                  Current Password
                </label>
                <input
                  id="st-cur-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-[#0F1B3D]/20 bg-white px-3 text-sm text-[#0F1B3D]"
                />
              </div>
              <div>
                <label htmlFor="st-new-pw" className="block font-medium text-[#0F1B3D]/75">
                  New Password (min 8 chars)
                </label>
                <input
                  id="st-new-pw"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-[#0F1B3D]/20 bg-white px-3 text-sm text-[#0F1B3D]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={pwSaving}
              className="min-h-[42px] rounded-lg bg-[#0F1B3D] px-5 font-semibold text-[#F6EEDC] hover:bg-[#192b5e] disabled:opacity-60"
            >
              {pwSaving ? "Updating..." : "Update Password"}
            </button>
            {pwMsg && <p className="text-emerald-800">{pwMsg}</p>}
            {pwErr && <p className="text-[#9F2D12]">{pwErr}</p>}
          </form>
          </>
        ) : (
          <p className="mt-4 text-sm text-[#0F1B3D]/70">Loading profile...</p>
        )}
      </div>
    </StudentShell>
  );
}
