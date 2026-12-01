"use client";

import { useEffect, useState } from "react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

export default function StudentProfilePage() {
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/auth/me")
      .then(setMe)
      .catch((err: any) => setError(err.message || "Unable to load profile"));
  }, []);

  return (
    <StudentShell>
      <div className="mx-auto max-w-2xl rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] sm:p-8">
        <h1 className="font-fraunces text-2xl font-semibold">Student Profile</h1>
        {error ? (
          <p className="mt-4 text-sm text-[#9F2D12]">{error}</p>
        ) : me ? (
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
        ) : (
          <p className="mt-4 text-sm text-[#0F1B3D]/70">Loading profile...</p>
        )}
      </div>
    </StudentShell>
  );
}
