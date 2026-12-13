"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { motion, useInView, useScroll, useTransform } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { LANDING_TOKENS } from "@/styles/landingTokens";
import { useCursorGlow } from "@/components/landing/useLandingMotion";

const HEADLINE_WORDS: Array<{ text: string; serif?: boolean }> = [
  { text: "Know" },
  { text: "who" },
  { text: "needs" },
  { text: "help" },
  { text: "before", serif: true },
  { text: "they" },
  { text: "fall" },
  { text: "behind." },
];

const DEMO_FACTORS = [
  { label: "Attendance", value: "68%", widthPct: 68 },
  { label: "Internal assessment", value: "21/50", widthPct: 42 },
  { label: "Assignment completion", value: "55%", widthPct: 55 },
];

const EASE = LANDING_TOKENS.motion.ease;

export function HeroSection({
  reducedMotion,
  onScrollToSection,
}: {
  reducedMotion: boolean;
  onScrollToSection: (id: string) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelInView = useInView(panelRef, { once: true, amount: 0.25 });
  const [riskScore, setRiskScore] = useState(reducedMotion ? 82 : 0);
  const { onPointerMove } = useCursorGlow(reducedMotion);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });
  const panelY = useTransform(scrollYProgress, [0, 1], reducedMotion ? [0, 0] : [0, -24]);
  const panelRotate = useTransform(scrollYProgress, [0, 1], reducedMotion ? [0, 0] : [0, -1.2]);

  useEffect(() => {
    if (reducedMotion) {
      setRiskScore(82);
      return;
    }
    if (!panelInView) return;

    const target = 82;
    const duration = LANDING_TOKENS.motion.durations.riskCountMs;
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      // Cubic ease-out curve for calm deceleration into 82
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setRiskScore(Math.round(eased * target));
      if (elapsed < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [panelInView, reducedMotion]);

  return (
    <section
      ref={sectionRef}
      aria-labelledby="hero-heading"
      className="relative overflow-hidden pt-32 pb-[96px] sm:pt-36 lg:pt-44 lg:pb-[160px]"
    >
      {/* Subtle dual ambient lighting behind hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-[8%] h-[420px] w-[420px] rounded-full bg-[#D4FF3F]/[0.18] blur-[160px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-40 -left-24 h-[360px] w-[360px] rounded-full bg-white/[0.06] blur-[160px]"
      />

      <div className="relative mx-auto grid max-w-[1200px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12">
        {/* Left: Editorial headline & CTA */}
        <div className="lg:col-span-7">
          <p className="landing-label text-white/[0.64]">EARLY WARNING FOR SCHOOLS</p>

          <h1
            id="hero-heading"
            className="landing-display mt-6 text-[44px] leading-[0.98] text-white sm:text-[64px] lg:text-[88px]"
          >
            {HEADLINE_WORDS.map((word, idx) => (
              <Fragment key={`${word.text}-${idx}`}>
                <span className="inline-block overflow-hidden align-bottom">
                  <motion.span
                    initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reducedMotion
                        ? { duration: 0.15 }
                        : {
                            duration: 0.6,
                            delay: idx * 0.06,
                            ease: EASE,
                          }
                    }
                    className={`inline-block ${word.serif ? "landing-serif-italic pr-[0.06em]" : ""}`}
                  >
                    {word.text}
                  </motion.span>
                </span>
                {idx < HEADLINE_WORDS.length - 1 ? " " : ""}
              </Fragment>
            ))}
          </h1>

          <motion.p
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0.15 }
                : { duration: 0.6, delay: 0.42, ease: EASE }
            }
            className="mt-8 max-w-[56ch] text-[18px] leading-[1.6] text-white/[0.64]"
          >
            Perform AI predicts which students are at risk, shows exactly why, and tells teachers what to do next.
          </motion.p>

          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0.15 }
                : { duration: 0.6, delay: 0.52, ease: EASE }
            }
            className="mt-10 flex flex-wrap items-center gap-6"
          >
            <button
              type="button"
              onClick={() => onScrollToSection("role-gate")}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] bg-[#D4FF3F] px-7 text-[15px] font-medium text-[#050505] transition-colors duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#dcff66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
            >
              <span>Get started</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onScrollToSection("how-it-works")}
              className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-white/[0.64] underline decoration-white/25 underline-offset-4 transition-colors duration-[180ms] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
            >
              See how it works
            </button>
          </motion.div>
        </div>

        {/* Right: Illustrative Demonstration Panel */}
        <div className="lg:col-span-5">
          <motion.div
            ref={panelRef}
            style={{ y: panelY, rotate: panelRotate }}
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0.15 } : { duration: 0.7, delay: 0.2, ease: EASE }}
          >
            <div
              onPointerMove={onPointerMove}
              className={`landing-glass landing-glass-cursor p-6 sm:p-7 ${
                reducedMotion ? "" : "landing-hero-float"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.12] pb-5">
                <div>
                  <p className="landing-label text-white/[0.64]">Student</p>
                  <p className="mt-1 text-[18px] font-medium text-white">Aarav M.</p>
                </div>
                <span className="landing-label rounded-full border border-white/[0.14] bg-white/[0.04] px-3 py-1.5 text-white/[0.64]">
                  ILLUSTRATIVE DATA
                </span>
              </div>

              <div className="mt-6 flex items-end justify-between border-b border-white/[0.12] pb-6">
                <div>
                  <p className="landing-label text-white/[0.64]">Risk indicator</p>
                  <p className="mt-1.5 text-[18px] font-medium text-white">High risk</p>
                </div>
                <div className="text-right">
                  <p className="landing-label text-white/[0.64]">Risk score</p>
                  <p
                    className="landing-display mt-1 text-[48px] leading-none text-[#D4FF3F] tabular-nums"
                    aria-label="Illustrative risk score 82"
                  >
                    {riskScore}
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-4">
                <p className="landing-label text-white/[0.64]">Contributing factors</p>
                {DEMO_FACTORS.map((factor, idx) => (
                  <div key={factor.label}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-white/80">{factor.label}</span>
                      <span className="font-mono text-xs text-white/[0.64] tabular-nums">{factor.value}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <motion.div
                        initial={{ width: reducedMotion ? `${factor.widthPct}%` : "0%" }}
                        animate={
                          panelInView || reducedMotion
                            ? { width: `${factor.widthPct}%` }
                            : { width: "0%" }
                        }
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : {
                                duration: 0.65,
                                delay: 0.25 + idx * 0.12,
                                ease: EASE,
                              }
                        }
                        className="h-full rounded-full bg-white/80"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 border-t border-white/[0.12] pt-5">
                <p className="landing-label text-white/[0.64]">Suggested action</p>
                <p className="mt-2 text-[15px] leading-[1.55] text-white/90">
                  Schedule a short academic check-in and review missed coursework.
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
