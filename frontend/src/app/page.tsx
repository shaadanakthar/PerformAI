"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Check, Menu, Play, X } from "lucide-react";
import { PerformAILogo } from "@/components/PerformAILogo";

const NAV_LINKS = [
  { href: "#early-warning", label: "Early Warning" },
  { href: "#explainability", label: "Explainability" },
  { href: "#interventions", label: "Interventions" },
  { href: "#for-schools", label: "For Schools" },
];

const SHAP_FACTORS = [
  {
    label: "Subject attendance (74.2%)",
    value: "+0.18 risk",
    direction: "risk" as const,
    width: "72%",
  },
  {
    label: "IA1 to IA2 drop (-10 marks)",
    value: "+0.12 risk",
    direction: "risk" as const,
    width: "48%",
  },
  {
    label: "Assignment & quiz score (17/25)",
    value: "-0.09 risk",
    direction: "protective" as const,
    width: "36%",
  },
];

const PILLARS = [
  {
    index: "01",
    title: "AI Academic Mentor",
    description:
      "Every student receives a calm, private Gemini-powered study companion grounded in their own attendance, IA progress, uploaded notes, and adaptive weekly study plans.",
  },
  {
    index: "02",
    title: "Classroom Intelligence & Collective Learning",
    description:
      "Subject-scoped analytics, class heatmaps, learning-gap detection, and teacher-curated peer learning groups with strict role-based data boundaries.",
  },
  {
    index: "03",
    title: "Academic Early Warning Radar",
    description:
      "Spot attendance drops, IA1-to-IA2 momentum shifts, and coursework gaps weeks before university finals, with SHAP explanations and human-approved interventions.",
  },
];

const WORKFLOW_STEPS = [
  {
    index: "01",
    title: "Connect data",
    description:
      "Import Excel or CSV attendance, IA1–IA3 marks, assignments, and labs with strict validation.",
  },
  {
    index: "02",
    title: "Model scores patterns",
    description:
      "VTU CBCS rules and the ML radar surface learning gaps, SHAP factors, and trajectories.",
  },
  {
    index: "03",
    title: "Teacher receives an action plan",
    description:
      "Educators approve targeted interventions while students receive structured weekly study plans.",
  },
];

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function LandingPage() {
  const [tourOpen, setTourOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTourOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="font-landing min-h-screen bg-[#090D16] text-[#EEF1F7] selection:bg-[#B8F25B] selection:text-[#090D16]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#EEF1F7]/[0.08] bg-[#090D16]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <PerformAILogo href="/" variant="dark" />

          <nav
            className="hidden items-center gap-6 text-sm text-[#A1ACC2] md:flex"
            aria-label="Primary"
          >
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-md px-1 py-2 transition-colors duration-150 hover:text-[#EEF1F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-4">
            <Link
              href="/login"
              className="hidden min-h-[40px] items-center rounded-lg px-3 text-sm font-medium text-[#A1ACC2] transition-colors duration-150 hover:text-[#EEF1F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B] sm:inline-flex"
            >
              Log in
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-[36px] items-center rounded-lg bg-[#B8F25B] px-4 text-sm font-medium text-[#090D16] transition-[transform,background-color] duration-150 hover:bg-[#c6f578] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#090D16]"
            >
              Open live demo
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#EEF1F7]/[0.08] bg-[#0F1624] text-[#EEF1F7] transition-colors duration-150 hover:border-[#EEF1F7]/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B] md:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            id="mobile-nav"
            aria-label="Mobile Navigation"
            className="border-t border-[#EEF1F7]/[0.08] bg-[#0F1624] px-4 py-4 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#A1ACC2] transition-colors duration-150 hover:bg-[#151E30] hover:text-[#EEF1F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
                >
                  {item.label}
                </a>
              ))}
              <div className="mt-2 border-t border-[#EEF1F7]/[0.08] pt-2">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#EEF1F7] transition-colors duration-150 hover:bg-[#151E30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
                >
                  Log in
                </Link>
              </div>
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="px-4 pb-16 pt-12 sm:px-6 lg:px-8 lg:pb-20 lg:pt-16">
          <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="landing-motion lg:col-span-6"
            >
              <p className="font-landing-mono text-xs tracking-[0.01em] text-[#8591AA]">
                AJIET · Department of AIML
              </p>

              <h1 className="mt-4 max-w-xl text-4xl font-medium leading-[1.08] tracking-[-0.025em] text-[#EEF1F7] sm:text-5xl lg:text-[52px]">
                See who&apos;s falling behind before they do
              </h1>

              <p className="mt-5 max-w-lg text-base leading-7 text-[#A1ACC2] sm:text-[18px]">
                Academic early warning, SHAP explainability, and guided VTU study plans built to
                help faculty and students act earlier.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B8F25B] px-5 text-sm font-medium text-[#090D16] transition-[transform,background-color] duration-150 hover:bg-[#c6f578] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#090D16]"
                >
                  Try the live dashboard
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </Link>
                <button
                  type="button"
                  onClick={() => setTourOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#EEF1F7]/[0.12] bg-[#0F1624] px-5 text-sm font-medium text-[#EEF1F7] transition-colors duration-150 hover:border-[#EEF1F7]/[0.24] hover:bg-[#151E30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
                >
                  <Play className="h-4 w-4 text-[#A1ACC2]" strokeWidth={1.5} />
                  Watch the product tour
                </button>
              </div>
            </motion.div>

            {/* Diagnostic Early Warning Dossier (Illustrative Example) */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.06, ease: EASE_OUT }}
              className="landing-motion lg:col-span-6"
            >
              <div className="rounded-2xl border border-[#EEF1F7]/[0.08] bg-[#0F1624] p-5 sm:p-6">
                {/* Dossier Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEF1F7]/[0.08] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-landing-mono text-xs text-[#EEF1F7]">BCS401</span>
                      <span className="text-xs text-[#8591AA]" aria-hidden="true">
                        /
                      </span>
                      <span className="text-sm font-medium text-[#EEF1F7]">
                        Analysis &amp; Design of Algorithms
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#8591AA]">
                      Early warning dossier · Illustrative example
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-md border border-[#FF7A59]/30 bg-[#FF7A59]/10 px-2.5 py-1 text-xs font-medium text-[#FF7A59]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FF7A59]" aria-hidden="true" />
                    <span>Watch · Moderate confidence</span>
                  </div>
                </div>

                {/* Primary Metrics Row */}
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {/* IA1 -> IA2 Trajectory */}
                  <div className="rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                    <div className="flex items-center justify-between text-xs text-[#A1ACC2]">
                      <span>Internal assessment (IA1 → IA2)</span>
                      <span className="font-landing-mono text-[#FF7A59]">-10 pts</span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="font-landing-mono text-3xl font-medium tracking-tight text-[#EEF1F7]">
                        34 → 24
                      </span>
                      <span className="font-landing-mono text-xs text-[#8591AA]">/ 50</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#EEF1F7]/[0.08] pt-3 text-xs">
                      <div>
                        <span className="text-[#8591AA]">IA1</span>
                        <p className="font-landing-mono mt-0.5 text-[#EEF1F7]">34 / 50</p>
                      </div>
                      <div>
                        <span className="text-[#8591AA]">IA2</span>
                        <p className="font-landing-mono mt-0.5 text-[#FF7A59]">24 / 50</p>
                      </div>
                    </div>
                  </div>

                  {/* Attendance Threshold */}
                  <div className="rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                    <div className="flex items-center justify-between text-xs text-[#A1ACC2]">
                      <span>Subject attendance</span>
                      <span className="font-landing-mono text-[#FF7A59]">Condonation zone</span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="font-landing-mono text-3xl font-medium tracking-tight text-[#EEF1F7]">
                        74.2%
                      </span>
                      <span className="font-landing-mono text-xs text-[#8591AA]">
                        vs 75.0% min
                      </span>
                    </div>
                    <div className="mt-3">
                      <div className="relative h-2 w-full rounded-sm bg-[#090D16]">
                        <div
                          className="h-full rounded-sm bg-[#FF7A59]"
                          style={{ width: "74.2%" }}
                        />
                        <div
                          className="absolute -top-1 bottom-[-4px] w-px bg-[#EEF1F7]/50"
                          style={{ left: "75%" }}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="font-landing-mono mt-2 flex justify-between text-[11px] text-[#8591AA]">
                        <span>0%</span>
                        <span>75% VTU threshold</span>
                        <span>100%</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* SHAP Attribution Breakdown */}
                <div className="mt-4 rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                  <div className="flex items-center justify-between border-b border-[#EEF1F7]/[0.08] pb-2.5 text-xs">
                    <span className="font-medium text-[#EEF1F7]">
                      Top contributing factors (SHAP attribution)
                    </span>
                    <span className="font-landing-mono text-[#8591AA]">Risk weight</span>
                  </div>

                  <div className="mt-3 space-y-3">
                    {SHAP_FACTORS.map((factor) => (
                      <div
                        key={factor.label}
                        className="grid grid-cols-1 gap-1.5 sm:grid-cols-12 sm:items-center sm:gap-3"
                      >
                        <span className="text-xs text-[#A1ACC2] sm:col-span-6">
                          {factor.label}
                        </span>
                        <div className="flex items-center gap-3 sm:col-span-6">
                          <div className="h-1.5 flex-1 rounded-sm bg-[#090D16]">
                            <div
                              className={`h-full rounded-sm ${
                                factor.direction === "risk" ? "bg-[#FF7A59]" : "bg-[#B8F25B]"
                              }`}
                              style={{ width: factor.width }}
                            />
                          </div>
                          <span
                            className={`font-landing-mono w-20 text-right text-xs ${
                              factor.direction === "risk" ? "text-[#FF7A59]" : "text-[#B8F25B]"
                            }`}
                          >
                            {factor.value}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Suggested Teacher Action */}
                <div className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                  <div className="flex items-start gap-2.5">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B8F25B]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-medium text-[#EEF1F7]">Suggested teacher action</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#A1ACC2]">
                        Propose IA3 recovery preparation &amp; check-in on Dynamic Programming module.
                      </p>
                    </div>
                  </div>
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#B8F25B]" strokeWidth={1.5} />
                </div>

                <p className="font-landing-mono mt-3 text-[11px] text-[#8591AA]">
                  Illustrative sample data for preview · Not an active student record
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Department Workflows / Pillars */}
        <section
          id="for-schools"
          className="scroll-mt-20 border-t border-[#EEF1F7]/[0.08] px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <p className="text-xs font-medium text-[#8591AA]">Built for AJIET AIML</p>
              <h2 className="mt-2 text-2xl font-medium leading-tight tracking-[-0.02em] text-[#EEF1F7] sm:text-3xl">
                Three workflows across students and faculty
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#A1ACC2]">
                Designed around VTU internal assessments, attendance rules, and faculty mentorship
                with strict role-based separation.
              </p>
            </div>

            <div className="divide-y divide-[#EEF1F7]/[0.08] border-y border-[#EEF1F7]/[0.08] lg:col-span-8">
              {PILLARS.map((pillar) => (
                <div
                  key={pillar.index}
                  className="grid gap-3 py-6 sm:grid-cols-12 sm:gap-6 sm:py-7"
                >
                  <div className="sm:col-span-5">
                    <span className="font-landing-mono text-xs text-[#8591AA]">
                      {pillar.index}
                    </span>
                    <h3 className="mt-1 text-lg font-medium text-[#EEF1F7]">{pillar.title}</h3>
                  </div>
                  <p className="text-sm leading-relaxed text-[#A1ACC2] sm:col-span-7">
                    {pillar.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Predict · Explain · Act + How it works */}
        <section
          id="early-warning"
          className="scroll-mt-20 border-t border-[#EEF1F7]/[0.08] bg-[#0C121E] px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
        >
          <div className="mx-auto max-w-7xl">
            <div className="max-w-xl">
              <p className="text-xs font-medium text-[#8591AA]">Diagnostic pipeline</p>
              <h2 className="mt-2 text-2xl font-medium leading-tight tracking-[-0.02em] text-[#EEF1F7] sm:text-3xl">
                Predict, explain, and act with an audit trail
              </h2>
            </div>

            <div className="mt-8 grid divide-y divide-[#EEF1F7]/[0.08] rounded-2xl border border-[#EEF1F7]/[0.08] bg-[#0F1624] md:grid-cols-3 md:divide-x md:divide-y-0">
              <div className="p-6">
                <span className="font-landing-mono text-xs text-[#8591AA]">01</span>
                <h3 className="mt-3 text-xl font-medium text-[#EEF1F7]">Predict</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#A1ACC2]">
                  Scikit-learn ensembles evaluated across Precision, Recall, F1, ROC-AUC, and
                  calibration forecast academic support needs without leaking future marks.
                </p>
              </div>

              <div id="explainability" className="scroll-mt-20 p-6">
                <span className="font-landing-mono text-xs text-[#8591AA]">02</span>
                <h3 className="mt-3 text-xl font-medium text-[#EEF1F7]">Explain</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#A1ACC2]">
                  Every prediction includes SHAP feature attributions, confidence levels, data
                  sufficiency notices, and plain-English guidance distinguishing correlation from
                  causation.
                </p>
              </div>

              <div id="interventions" className="scroll-mt-20 p-6">
                <span className="font-landing-mono text-xs text-[#8591AA]">03</span>
                <h3 className="mt-3 text-xl font-medium text-[#EEF1F7]">Act</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#A1ACC2]">
                  Teachers review and approve remedial classes, peer tutoring, or guardian outreach,
                  tracking before-and-after outcomes inside an immutable audit trail.
                </p>
              </div>
            </div>

            {/* How it works */}
            <div className="mt-8 rounded-2xl border border-[#EEF1F7]/[0.08] bg-[#0F1624] p-6">
              <p className="text-xs font-medium text-[#8591AA]">How it works</p>
              <div className="mt-5 grid gap-6 md:grid-cols-3">
                {WORKFLOW_STEPS.map((step) => (
                  <div key={step.index} className="flex items-start gap-3">
                    <span className="font-landing-mono inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#EEF1F7]/[0.08] bg-[#151E30] text-xs font-medium text-[#EEF1F7]">
                      {step.index}
                    </span>
                    <div>
                      <h4 className="text-sm font-medium text-[#EEF1F7]">{step.title}</h4>
                      <p className="mt-1 text-xs leading-relaxed text-[#A1ACC2]">
                        {step.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="border-t border-[#EEF1F7]/[0.08] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 rounded-2xl border border-[#EEF1F7]/[0.08] bg-[#0F1624] p-6 sm:p-8 md:flex-row md:items-center lg:p-12">
            <div>
              <h2 className="text-2xl font-medium tracking-[-0.02em] text-[#EEF1F7] sm:text-3xl">
                Catch it early, change the outcome
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#A1ACC2] sm:text-base">
                Explore the live AJIET AIML demo portal across 1st, 2nd, and 3rd year cohorts with
                separate Student and Teacher experiences.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#B8F25B] px-6 text-sm font-medium text-[#090D16] transition-[transform,background-color] duration-150 hover:bg-[#c6f578] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1624]"
            >
              Open live demo
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#EEF1F7]/[0.08] px-4 py-8 text-xs text-[#8591AA] sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <span>PerformAI · AJIET AIML Academic Intelligence Platform</span>
          <span>Demo dataset uses fictional student records &amp; synthetic ML validation</span>
        </div>
      </footer>

      {/* Product Tour Modal */}
      {tourOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070D]/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setTourOpen(false);
          }}
        >
          <div className="w-full max-w-2xl rounded-2xl border border-[#EEF1F7]/[0.12] bg-[#0F1624] p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-[#EEF1F7]/[0.08] pb-4">
              <div>
                <p className="font-landing-mono text-xs text-[#8591AA]">Walkthrough</p>
                <h3 id="tour-modal-title" className="mt-1 text-xl font-medium text-[#EEF1F7]">
                  PerformAI Walkthrough
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTourOpen(false)}
                aria-label="Close product tour"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#EEF1F7]/[0.08] text-[#A1ACC2] transition-colors duration-150 hover:bg-[#151E30] hover:text-[#EEF1F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-sm text-[#A1ACC2]">
              <div className="rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                <p className="font-medium text-[#EEF1F7]">1. Student Portal</p>
                <p className="mt-1 leading-relaxed">
                  Students log in with USN (e.g.{" "}
                  <code className="font-landing-mono text-[#EEF1F7]">4JK26AI001</code>) to view
                  their Momentum score, weekly study tasks, trajectory estimates, VTU grade history,
                  and private Gemini AI Mentor.
                </p>
              </div>

              <div className="rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                <p className="font-medium text-[#EEF1F7]">2. Teacher Portal</p>
                <p className="mt-1 leading-relaxed">
                  Faculty log in with Teacher ID (e.g.{" "}
                  <code className="font-landing-mono text-[#EEF1F7]">TCH019</code> or{" "}
                  <code className="font-landing-mono text-[#EEF1F7]">TCH001</code>) to inspect
                  assigned subjects, SHAP risk explanations, Digital Twin simulations, and approve
                  interventions.
                </p>
              </div>

              <div className="rounded-xl border border-[#EEF1F7]/[0.08] bg-[#151E30] p-4">
                <p className="font-medium text-[#EEF1F7]">3. Document RAG &amp; Academic Engine</p>
                <p className="mt-1 leading-relaxed">
                  Upload PDF, DOCX, or XLSX notes for cited Q&amp;A, run Excel/CSV bulk imports with
                  preview validation, and compute IA3 recovery and VTU CBCS rules transparently.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setTourOpen(false)}
                className="min-h-[44px] rounded-lg border border-[#EEF1F7]/[0.12] px-5 text-sm font-medium text-[#EEF1F7] transition-colors duration-150 hover:bg-[#151E30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
              >
                Close
              </button>
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B8F25B] px-5 text-sm font-medium text-[#090D16] transition-[transform,background-color] duration-150 hover:bg-[#c6f578] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F25B]"
              >
                Launch demo login
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
