"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";

export default function TeacherSettingsPage() {
  const [settingsList, setSettingsList] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    Promise.all([apiFetch("/settings"), apiFetch("/subjects")])
      .then(([st, all]) => {
        setSettingsList(st || []);
        setSubjects((all || []).filter((s: any) => s.is_assigned_to_me));
      })
      .catch((err: any) => setError(err.message || "Unable to load settings"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const updateCredits = async (subjId: number, credits: number, isNonCredit: boolean) => {
    setError(null);
    try {
      await apiFetch(`/subjects/${subjId}/config`, {
        method: "PATCH",
        body: JSON.stringify({ credits, is_non_credit: isNonCredit }),
      });
      setMsg("Subject credits updated and SGPA/CGPA recalculated where configured.");
      load();
    } catch (err: any) {
      setError(err.message || "Unable to update subject credits");
    }
  };

  const updateSetting = async (key: string, val: string) => {
    setError(null);
    try {
      await apiFetch(`/settings/${key}`, {
        method: "PUT",
        body: JSON.stringify({ value_json: val }),
      });
      setMsg(`Updated setting '${key}'.`);
      load();
    } catch (err: any) {
      setError(err.message || "Unable to update setting");
    }
  };

  return (
    <TeacherShell
      title="Configurable Academic Rules & Subject Credits"
      subtitle="Configure pending VTU subject credits, IA3 eligibility thresholds, and CBCS rules"
    >
      {msg && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#F4B223]"
        >
          {msg}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F4B223]/50 bg-[#0C3A46] px-4 py-3 text-xs text-[#FBF6E9]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="h-48 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
          <div className="h-48 rounded-2xl border border-[#1F5563] bg-[#0C3A46]/60" />
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <h2 className="font-grotesk text-base font-semibold">Assigned Subject Credits</h2>
            <p className="mt-1 text-xs text-[#B5CBD0]">
              Missing credits are marked Pending Configuration until supplied here.
            </p>
            <div className="mt-4 divide-y divide-[#1F5563] border-t border-[#1F5563]">
              {subjects.map((s) => (
                <CreditRow key={s.id} subj={s} onSave={updateCredits} />
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5">
            <h2 className="font-grotesk text-base font-semibold">System Academic Thresholds</h2>
            <div className="mt-4 divide-y divide-[#1F5563] border-t border-[#1F5563]">
              {settingsList.map((st) => (
                <SettingRow key={st.key} item={st} onSave={updateSetting} />
              ))}
            </div>
          </section>
        </div>
      )}
    </TeacherShell>
  );
}

function CreditRow({
  subj,
  onSave,
}: {
  subj: any;
  onSave: (id: number, c: number, nc: boolean) => void;
}) {
  const [credits, setCredits] = useState<string>(
    subj.credits !== null ? String(subj.credits) : "4"
  );
  const [nonCredit, setNonCredit] = useState<boolean>(subj.is_non_credit);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-xs">
      <div>
        <span className="font-mono font-semibold text-[#F4B223]">{subj.code}</span> — {subj.name}
        <p className="mt-0.5 text-[11px] text-[#B5CBD0]">
          Status:{" "}
          {subj.credits_configured ? `Configured (${subj.credits} credits)` : "Pending Configuration"}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={nonCredit}
            onChange={(e) => setNonCredit(e.target.checked)}
            className="accent-[#F4B223]"
          />
          <span>Non-credit</span>
        </label>
        <input
          type="number"
          aria-label={`Credits for ${subj.code}`}
          min={0}
          max={10}
          step="0.5"
          disabled={nonCredit}
          value={nonCredit ? "0" : credits}
          onChange={(e) => setCredits(e.target.value)}
          className="min-h-[38px] w-20 rounded-lg border border-[#1F5563] bg-[#072A33] px-2.5 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        />
        <button
          type="button"
          onClick={() => onSave(subj.id, nonCredit ? 0 : Number(credits), nonCredit)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F4B223] px-3 font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          <Save className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Save</span>
        </button>
      </div>
    </div>
  );
}

function SettingRow({
  item,
  onSave,
}: {
  item: any;
  onSave: (k: string, v: string) => void;
}) {
  const [val, setVal] = useState(JSON.stringify(item.value));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-xs">
      <div className="max-w-xl">
        <p className="font-mono font-semibold text-[#F4B223]">{item.key}</p>
        <p className="mt-0.5 text-[#B5CBD0]">{item.description}</p>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          aria-label={`Value for ${item.key}`}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="min-h-[38px] w-32 rounded-lg border border-[#1F5563] bg-[#072A33] px-2.5 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        />
        <button
          type="button"
          onClick={() => onSave(item.key, val)}
          className="min-h-[38px] rounded-lg border border-[#F4B223]/60 px-3 font-semibold text-[#F4B223] transition-colors duration-150 hover:bg-[#072A33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
        >
          Update
        </button>
      </div>
    </div>
  );
}
