"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { apiFetch, setAuthSession } from "@/lib/api";
import { LANDING_TOKENS } from "@/styles/landingTokens";
import { useCursorGlow } from "@/components/landing/useLandingMotion";

type RoleChoice = "teacher" | "student" | null;

const EASE = LANDING_TOKENS.motion.ease;

function TeacherLineIllustration() {
  return (
    <svg
      viewBox="0 0 88 52"
      className="h-12 w-auto text-white/75"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="84" height="40" rx="8" stroke="currentColor" strokeOpacity="0.32" />
      <line x1="16" y1="34" x2="16" y2="26" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <line x1="28" y1="34" x2="28" y2="20" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <line x1="40" y1="34" x2="40" y2="16" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="64" cy="24" r="8" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.5" />
      <line x1="69.5" y1="29.5" x2="75" y2="35" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function StudentLineIllustration() {
  return (
    <svg
      viewBox="0 0 88 52"
      className="h-12 w-auto text-white/75"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="84" height="40" rx="8" stroke="currentColor" strokeOpacity="0.32" />
      <path
        d="M 16 34 C 28 34, 34 28, 44 24 C 54 20, 62 17, 72 15"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="72" cy="15" r="3.5" fill="currentColor" />
      <line x1="16" y1="38" x2="72" y2="38" stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 3" />
    </svg>
  );
}

export function RoleGateSection({ reducedMotion }: { reducedMotion: boolean }) {
  const router = useRouter();
  const identifierRef = useRef<HTMLInputElement>(null);
  const { onPointerMove } = useCursorGlow(reducedMotion);

  const [selectedRole, setSelectedRole] = useState<RoleChoice>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mismatchRole, setMismatchRole] = useState<"teacher" | "student" | null>(null);
  const [successTransition, setSuccessTransition] = useState(false);

  const selectRole = (role: "teacher" | "student") => {
    setSelectedRole(role);
    setErrorMsg(null);
    setMismatchRole(null);
    setTimeout(() => {
      identifierRef.current?.focus();
    }, 180);
  };

  const resetRole = () => {
    setSelectedRole(null);
    setErrorMsg(null);
    setMismatchRole(null);
    setPassword("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRole) return;
    setErrorMsg(null);
    setMismatchRole(null);
    setLoading(true);

    try {
      const res = await apiFetch<{ access_token: string; user: any }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          role: selectedRole,
        }),
      });
      setAuthSession(res.access_token, res.user);
      setSuccessTransition(true);
      const targetPath = res.user.role === "teacher" ? "/teacher" : "/student";
      if (reducedMotion) {
        router.push(targetPath);
      } else {
        setTimeout(() => router.push(targetPath), 260);
      }
    } catch (err: any) {
      const message = err?.message || "Unable to sign in. Check your credentials and try again.";
      setErrorMsg(message);
      if (message.includes("registered as a teacher")) {
        setMismatchRole("teacher");
      } else if (message.includes("registered as a student")) {
        setMismatchRole("student");
      }
      setLoading(false);
    }
  };

  const switchToCorrectRole = () => {
    if (!mismatchRole) return;
    setSelectedRole(mismatchRole);
    setErrorMsg(null);
    setMismatchRole(null);
    setTimeout(() => {
      identifierRef.current?.focus();
    }, 180);
  };

  const teacherSelected = selectedRole === "teacher";
  const studentSelected = selectedRole === "student";
  const teacherDisabled = selectedRole === "student";
  const studentDisabled = selectedRole === "teacher";

  return (
    <section
      id="role-gate"
      aria-labelledby="role-gate-heading"
      className="relative flex min-h-screen items-center overflow-hidden border-t border-white/[0.12] bg-[#050505] py-[96px] lg:py-[160px]"
    >
      {/* Ambient lighting strictly behind the glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/3 h-[440px] w-[440px] -translate-y-1/2 rounded-full bg-[#D4FF3F]/[0.18] blur-[160px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-1/4 h-[380px] w-[380px] -translate-y-1/2 rounded-full bg-white/[0.06] blur-[160px]"
      />

      <div className="relative mx-auto w-full max-w-[1200px] px-4 sm:px-6">
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: reducedMotion ? 0.12 : 0.6, ease: EASE }}
          className="max-w-[56ch]"
        >
          <p className="landing-label text-white/[0.64]">ROLE GATE</p>
          <h2
            id="role-gate-heading"
            className="landing-display mt-4 text-[36px] leading-[1.05] text-white sm:text-[56px]"
          >
            Who are you?
          </h2>
          <p className="mt-4 text-[18px] leading-[1.6] text-white/[0.64]">
            We&apos;ll take you to the right place.
          </p>
        </motion.div>

        {/* Two side-by-side glass role cards */}
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {/* Teacher Card */}
          <motion.button
            type="button"
            disabled={teacherDisabled || successTransition}
            aria-disabled={teacherDisabled}
            aria-pressed={teacherSelected}
            tabIndex={teacherDisabled ? -1 : 0}
            onPointerMove={onPointerMove}
            onClick={() => selectRole("teacher")}
            animate={
              reducedMotion
                ? { opacity: teacherDisabled ? 0.3 : 1 }
                : {
                    opacity: teacherDisabled ? 0.3 : 1,
                    scale: successTransition && teacherSelected ? 1.03 : teacherSelected ? 1.015 : 1,
                  }
            }
            transition={{ duration: reducedMotion ? 0.12 : 0.55, ease: EASE }}
            className={`landing-glass landing-glass-cursor group min-h-[44px] p-7 text-left transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] sm:p-8 ${
              teacherSelected
                ? "!border-[#D4FF3F]"
                : teacherDisabled
                ? "pointer-events-none"
                : "hover:-translate-y-[6px]"
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <TeacherLineIllustration />
              <span
                className={`landing-label rounded-full border px-3 py-1 ${
                  teacherSelected
                    ? "border-[#D4FF3F]/60 text-[#D4FF3F]"
                    : "border-white/[0.14] text-white/[0.44]"
                }`}
              >
                {teacherSelected ? "Selected" : "Faculty"}
              </span>
            </div>
            <h3 className="landing-display mt-8 text-[28px] leading-tight text-white">
              I&apos;m a teacher
            </h3>
            <p className="mt-2.5 max-w-[38ch] text-[16px] leading-[1.55] text-white/[0.64]">
              See who needs support and what to do.
            </p>
          </motion.button>

          {/* Student Card */}
          <motion.button
            type="button"
            disabled={studentDisabled || successTransition}
            aria-disabled={studentDisabled}
            aria-pressed={studentSelected}
            tabIndex={studentDisabled ? -1 : 0}
            onPointerMove={onPointerMove}
            onClick={() => selectRole("student")}
            animate={
              reducedMotion
                ? { opacity: studentDisabled ? 0.3 : 1 }
                : {
                    opacity: studentDisabled ? 0.3 : 1,
                    scale: successTransition && studentSelected ? 1.03 : studentSelected ? 1.015 : 1,
                  }
            }
            transition={{ duration: reducedMotion ? 0.12 : 0.55, ease: EASE }}
            className={`landing-glass landing-glass-cursor group min-h-[44px] p-7 text-left transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] sm:p-8 ${
              studentSelected
                ? "!border-[#D4FF3F]"
                : studentDisabled
                ? "pointer-events-none"
                : "hover:-translate-y-[6px]"
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <StudentLineIllustration />
              <span
                className={`landing-label rounded-full border px-3 py-1 ${
                  studentSelected
                    ? "border-[#D4FF3F]/60 text-[#D4FF3F]"
                    : "border-white/[0.14] text-white/[0.44]"
                }`}
              >
                {studentSelected ? "Selected" : "Learner"}
              </span>
            </div>
            <h3 className="landing-display mt-8 text-[28px] leading-tight text-white">
              I&apos;m a student
            </h3>
            <p className="mt-2.5 max-w-[38ch] text-[16px] leading-[1.55] text-white/[0.64]">
              See your progress and your plan for this week.
            </p>
          </motion.button>
        </div>

        {/* Slide-up Role-Locked Login Panel */}
        <AnimatePresence>
          {selectedRole && (
            <motion.div
              key="role-login-panel"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
              transition={{ duration: reducedMotion ? 0.15 : 0.5, ease: EASE }}
              className="mt-6"
            >
              <div
                onPointerMove={onPointerMove}
                className="landing-glass landing-glass-cursor p-6 sm:p-8"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.12] pb-5">
                  <div>
                    <p className="landing-label text-[#D4FF3F]">
                      {selectedRole === "teacher" ? "Role locked · Teacher" : "Role locked · Student"}
                    </p>
                    <h3 className="landing-display mt-1.5 text-[24px] text-white">
                      {selectedRole === "teacher" ? "Sign in with Teacher ID" : "Sign in with USN"}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={resetRole}
                    disabled={loading || successTransition}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-white/[0.14] px-4 text-sm text-white/[0.64] transition-colors duration-[180ms] hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F]"
                  >
                    {selectedRole === "teacher" ? "Not a teacher? Switch" : "Not a student? Switch"}
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="mt-6 grid gap-5 md:grid-cols-12 md:items-end">
                  <div className="md:col-span-4">
                    <label
                      htmlFor="gate-identifier"
                      className="landing-label block text-white/[0.64]"
                    >
                      {selectedRole === "teacher" ? "Teacher ID" : "USN"}
                    </label>
                    <input
                      ref={identifierRef}
                      id="gate-identifier"
                      name="identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={selectedRole === "teacher" ? "e.g. TCH001" : "e.g. 4JK26AI001"}
                      className="mt-2 min-h-[48px] w-full rounded-[14px] border border-white/[0.14] bg-white/[0.04] px-4 text-[15px] text-white placeholder:text-white/30 focus:border-[#D4FF3F] focus:outline-none focus:ring-1 focus:ring-[#D4FF3F]"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label
                      htmlFor="gate-password"
                      className="landing-label block text-white/[0.64]"
                    >
                      Password
                    </label>
                    <input
                      id="gate-password"
                      name="password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="mt-2 min-h-[48px] w-full rounded-[14px] border border-white/[0.14] bg-white/[0.04] px-4 text-[15px] text-white placeholder:text-white/30 focus:border-[#D4FF3F] focus:outline-none focus:ring-1 focus:ring-[#D4FF3F]"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <button
                      type="submit"
                      disabled={loading || successTransition}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#D4FF3F] px-6 text-[15px] font-medium text-[#050505] transition-colors duration-[180ms] hover:bg-[#dcff66] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
                    >
                      <span>
                        {successTransition
                          ? "Opening workspace..."
                          : loading
                          ? "Verifying..."
                          : selectedRole === "teacher"
                          ? "Continue as teacher"
                          : "Continue as student"}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </form>

                {/* Accessible Role-Lock & Auth Error Region */}
                <div aria-live="polite" className="mt-4">
                  {errorMsg && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/25 bg-white/[0.06] px-4 py-3 text-sm text-white"
                    >
                      <span>{errorMsg}</span>
                      {mismatchRole && (
                        <button
                          type="button"
                          onClick={switchToCorrectRole}
                          className="inline-flex min-h-[44px] items-center rounded-xl border border-[#D4FF3F] px-4 text-xs font-medium text-[#D4FF3F] transition-colors hover:bg-[#D4FF3F]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F]"
                        >
                          {mismatchRole === "teacher" ? "Switch to Teacher" : "Switch to Student"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
