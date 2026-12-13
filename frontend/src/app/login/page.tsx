"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, GraduationCap, RefreshCw, Shield, UserCheck } from "lucide-react";
import Link from "next/link";
import { PerformAILogo } from "@/components/PerformAILogo";
import { apiFetch, setAuthSession } from "@/lib/api";

interface DemoData {
  enabled: boolean;
  notice?: string;
  students: Array<{ usn: string; name: string; year: number; semester: number; temp_password: string }>;
  teachers: Array<{ teacher_id: string; name: string; subjects: string[]; temp_password: string }>;
}

export default function LoginPage() {
  const router = useRouter();
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mismatchRole, setMismatchRole] = useState<"student" | "teacher" | null>(null);
  const [loading, setLoading] = useState(false);
  const [demo, setDemo] = useState<DemoData | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DemoData>("/auth/demo-accounts")
      .then(setDemo)
      .catch(() => setDemo(null));
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMismatchRole(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; user: any }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: identifier.trim(), password, role }),
      });
      setAuthSession(res.access_token, res.user);
      router.push(res.user.role === "student" ? "/student" : "/teacher");
    } catch (err: any) {
      const msg = err.message || "Sign in failed";
      setError(msg);
      if (msg.includes("registered as a teacher")) {
        setMismatchRole("teacher");
      } else if (msg.includes("registered as a student")) {
        setMismatchRole("student");
      }
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (id: string, pass: string, targetRole: "student" | "teacher") => {
    setRole(targetRole);
    setIdentifier(id);
    setPassword(pass);
    setError(null);
    setMismatchRole(null);
  };

  const resetDemoPasswords = async () => {
    setResetMsg(null);
    const devToken = window.prompt(
      "Enter the local X-Dev-Operator-Token to authorize demo password reset (dev only):"
    );
    if (!devToken) {
      setResetMsg("Demo credential reset cancelled: valid X-Dev-Operator-Token is required.");
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>("/auth/demo-reset", {
        method: "POST",
        headers: { "X-Dev-Operator-Token": devToken.trim() },
      });
      setResetMsg(res.message);
    } catch (err: any) {
      setResetMsg(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F1A] px-4 py-8 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex items-center justify-between">
          <PerformAILogo href="/" variant="dark" />
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 px-4 text-sm text-[#A8B0C4] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to overview
          </Link>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          {/* Login Form */}
          <div className="rounded-3xl border border-white/15 bg-[#121829] p-6 sm:p-8 lg:col-span-5">
            <h1 className="font-grotesk text-2xl font-bold">Sign in to PerformAI</h1>
            <p className="mt-1 text-sm text-[#A8B0C4]">
              AJIET Department of Artificial Intelligence &amp; Machine Learning
            </p>

            {/* Role Toggle */}
            <div className="mt-6 grid grid-cols-2 gap-2 rounded-2xl bg-[#0B0F1A] p-1.5">
              <button
                type="button"
                onClick={() => setRole("student")}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 ${
                  role === "student" ? "bg-[#FF7A59] text-white" : "text-[#A8B0C4] hover:text-white"
                }`}
              >
                <GraduationCap className="h-4 w-4" />
                Student
              </button>
              <button
                type="button"
                onClick={() => setRole("teacher")}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 ${
                  role === "teacher" ? "bg-[#F4B223] text-[#072A33]" : "text-[#A8B0C4] hover:text-white"
                }`}
              >
                <UserCheck className="h-4 w-4" />
                Teacher
              </button>
            </div>

            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <label htmlFor="identifier" className="block text-xs font-medium text-[#A8B0C4]">
                  {role === "student" ? "University Seat Number (USN)" : "Teacher ID"}
                </label>
                <input
                  id="identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={role === "student" ? "e.g. 4JK26AI001" : "e.g. TCH019"}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/15 bg-[#0B0F1A] px-3.5 text-sm text-white placeholder:text-white/30 focus:border-[#B8F25B] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-medium text-[#A8B0C4]">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/15 bg-[#0B0F1A] px-3.5 text-sm text-white placeholder:text-white/30 focus:border-[#B8F25B] focus:outline-none"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF7A59]/40 bg-[#FF7A59]/10 p-3 text-xs text-[#FF7A59]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  {mismatchRole && (
                    <button
                      type="button"
                      onClick={() => {
                        setRole(mismatchRole);
                        setError(null);
                        setMismatchRole(null);
                      }}
                      className="rounded-lg border border-white/25 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      {mismatchRole === "teacher" ? "Switch to Teacher" : "Switch to Student"}
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-[#B8F25B] font-semibold text-[#0B0F1A] hover:bg-[#c8f678] disabled:opacity-60 transition"
              >
                {loading ? "Signing in..." : `Sign in as ${role === "student" ? "Student" : "Teacher"}`}
              </button>
            </form>

            <div className="mt-5 flex items-center gap-2 text-xs text-[#A8B0C4]">
              <Shield className="h-4 w-4 text-[#B8F25B] shrink-0" />
              <span>Role and subject permissions are enforced server-side on every request.</span>
            </div>
          </div>

          {/* Fictional Demo Selector */}
          <div className="rounded-3xl border border-white/15 bg-[#121829] p-6 sm:p-8 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <span className="inline-block rounded-full bg-[#B8F25B]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#B8F25B]">
                  Fictional Demo Accounts
                </span>
                <h2 className="mt-1 font-grotesk text-xl font-bold">Quick Demo Login Selector</h2>
                <p className="text-xs text-[#A8B0C4]">
                  {demo?.notice || "Click any fictional demo account below to pre-fill credentials."}
                </p>
              </div>
              <button
                type="button"
                onClick={resetDemoPasswords}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 px-3 text-xs font-medium text-[#A8B0C4] hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reset demo credentials
              </button>
            </div>

            {resetMsg && (
              <p className="mt-3 rounded-xl bg-[#B8F25B]/10 px-3 py-2 text-xs text-[#B8F25B]">{resetMsg}</p>
            )}

            <div className="mt-5 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#FF7A59]">
                  Demo Students (Years 1–3)
                </h3>
                <div className="mt-2.5 max-h-72 space-y-2 overflow-y-auto pr-1">
                  {(demo?.students || []).map((s) => (
                    <button
                      key={s.usn}
                      type="button"
                      onClick={() => fillDemo(s.usn, s.temp_password, "student")}
                      className="w-full rounded-xl border border-white/10 bg-[#0B0F1A] p-3 text-left hover:border-[#FF7A59]/60 transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-white">{s.usn}</span>
                        <span className="text-[11px] text-[#A8B0C4]">
                          Year {s.year} · Sem {s.semester}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#A8B0C4]">{s.name}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F4B223]">
                  Demo Teachers (Subject-Scoped)
                </h3>
                <div className="mt-2.5 max-h-72 space-y-2 overflow-y-auto pr-1">
                  {(demo?.teachers || []).slice(0, 14).map((t) => (
                    <button
                      key={t.teacher_id}
                      type="button"
                      onClick={() => fillDemo(t.teacher_id, t.temp_password, "teacher")}
                      className="w-full rounded-xl border border-white/10 bg-[#0B0F1A] p-3 text-left hover:border-[#F4B223]/60 transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-white">{t.teacher_id}</span>
                        <span className="text-[11px] text-[#F4B223]">{t.subjects.join(", ")}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#A8B0C4]">{t.name}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
