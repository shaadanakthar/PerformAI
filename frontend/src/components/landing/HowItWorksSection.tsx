"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { LANDING_TOKENS } from "@/styles/landingTokens";

interface StoryStep {
  num: string;
  title: string;
  description: string;
}

const STEPS: StoryStep[] = [
  {
    num: "01",
    title: "PREDICT",
    description: "We read attendance, scores and submissions every week.",
  },
  {
    num: "02",
    title: "EXPLAIN",
    description: "Every prediction comes with its reasons, in plain language.",
  },
  {
    num: "03",
    title: "ACT",
    description: "Get a clear next step, then see if it worked.",
  },
];

const EXPLAIN_FACTORS = [
  {
    label: "Attendance",
    strength: 72,
    note: "Dropped to 68% over three consecutive weeks.",
  },
  {
    label: "Internal assessments",
    strength: 56,
    note: "Scored 21/50 in IA2, 9 marks below IA1.",
  },
  {
    label: "Weekly submissions",
    strength: 45,
    note: "55% of coursework modules completed on time.",
  },
];

const EASE = LANDING_TOKENS.motion.ease;

function PredictVisual({ active }: { active: boolean }) {
  return (
    <div className="landing-glass p-6 sm:p-8">
      <div className="flex items-center justify-between border-b border-white/[0.12] pb-4">
        <span className="landing-label text-white/[0.64]">Academic trajectory · W1–W8</span>
        <span className="landing-label text-white/[0.64]">Sample signal</span>
      </div>
      <div className="mt-6">
        <svg viewBox="0 0 520 200" className="h-auto w-full" role="img" aria-label="Student performance timeline dipping from week 5">
          {/* Hairline grid */}
          <line x1="24" y1="45" x2="496" y2="45" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
          <line x1="24" y1="100" x2="496" y2="100" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
          <line x1="24" y1="155" x2="496" y2="155" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />

          {/* Vertical marker line at Week 5 */}
          <line x1="290" y1="24" x2="290" y2="168" stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />

          {/* Performance curve bending downward from W5 */}
          <path
            d="M 28 62 C 110 58, 195 56, 290 66 C 350 72, 415 112, 492 146"
            fill="none"
            stroke="rgba(255,255,255,0.88)"
            strokeWidth="2.2"
            strokeLinecap="round"
            style={{ opacity: active ? 1 : 0.55 }}
          />

          {/* Decline marker */}
          <circle cx="290" cy="66" r="10" fill="rgba(255,255,255,0.1)" />
          <circle cx="290" cy="66" r="4.5" fill="#FFFFFF" />

          <text x="304" y="42" fill="rgba(255,255,255,0.84)" fontSize="11" fontFamily="Inter, sans-serif">
            Decline begins · Week 5
          </text>

          {/* Week labels */}
          {["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"].map((w, idx) => (
            <text
              key={w}
              x={28 + idx * 66}
              y="188"
              fill={w === "W5" ? "#FFFFFF" : "rgba(255,255,255,0.44)"}
              fontSize="11"
              fontFamily="Inter, sans-serif"
            >
              {w}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}

function ExplainVisual() {
  return (
    <div className="landing-glass p-6 sm:p-8">
      <div className="flex items-center justify-between border-b border-white/[0.12] pb-4">
        <span className="landing-label text-white/[0.64]">Attribution breakdown</span>
        <span className="landing-label text-white/[0.64]">Plain language</span>
      </div>
      <div className="mt-6 space-y-6">
        {EXPLAIN_FACTORS.map((item) => (
          <div key={item.label} className="space-y-2">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-[15px] font-medium text-white">{item.label}</span>
              <span className="text-xs text-white/[0.64] tabular-nums">Weight {item.strength}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-white/80"
                style={{ width: `${item.strength}%` }}
              />
            </div>
            <p className="text-sm leading-[1.5] text-white/[0.64]">{item.note}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ActVisual() {
  return (
    <div className="landing-glass p-6 sm:p-8">
      <div className="flex items-center justify-between border-b border-white/[0.12] pb-4">
        <span className="landing-label text-white/[0.64]">Before &amp; after check-in</span>
        <span className="landing-label text-[#D4FF3F]">Recovery</span>
      </div>
      <div className="mt-6">
        <svg
          viewBox="0 0 520 200"
          className="h-auto w-full"
          role="img"
          aria-label="Academic trend before intervention declining, then recovering in chartreuse after check-in"
        >
          <line x1="24" y1="45" x2="496" y2="45" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
          <line x1="24" y1="100" x2="496" y2="100" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
          <line x1="24" y1="155" x2="496" y2="155" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />

          {/* Before intervention: neutral downward line */}
          <path
            d="M 28 76 C 100 84, 180 112, 260 140"
            fill="none"
            stroke="rgba(255,255,255,0.52)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Check-in inflection vertical rule */}
          <line x1="260" y1="24" x2="260" y2="168" stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />

          {/* After intervention: chartreuse recovery curve ONLY */}
          <path
            d="M 260 140 C 330 132, 405 90, 492 54"
            fill="none"
            stroke="#D4FF3F"
            strokeWidth="2.6"
            strokeLinecap="round"
          />

          <circle cx="260" cy="140" r="9" fill="rgba(212,255,63,0.16)" />
          <circle cx="260" cy="140" r="4.5" fill="#D4FF3F" />

          <text x="150" y="40" fill="rgba(255,255,255,0.58)" fontSize="11" fontFamily="Inter, sans-serif">
            Before check-in
          </text>
          <text x="274" y="40" fill="#D4FF3F" fontSize="11" fontFamily="Inter, sans-serif">
            After intervention
          </text>

          {["W3", "W4", "W5", "W6", "W7", "W8", "W9", "W10"].map((w, idx) => (
            <text
              key={w}
              x={28 + idx * 66}
              y="188"
              fill={w === "W6" ? "#FFFFFF" : "rgba(255,255,255,0.44)"}
              fontSize="11"
              fontFamily="Inter, sans-serif"
            >
              {w}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function HowItWorksSection({ reducedMotion }: { reducedMotion: boolean }) {
  const sectionRef = useRef<HTMLElement>(null);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeStep, setActiveStep] = useState(0);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start center", "end center"],
  });
  const lineScaleY = useTransform(scrollYProgress, [0, 1], [0.12, 1]);

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    stepRefs.current.forEach((el, idx) => {
      if (!el) return;
      const obs = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setActiveStep(idx);
            }
          }
        },
        { rootMargin: "-35% 0px -35% 0px", threshold: 0.1 }
      );
      obs.observe(el);
      observers.push(obs);
    });
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const current = STEPS[activeStep] || STEPS[0];

  const renderVisual = (idx: number) => {
    if (idx === 0) return <PredictVisual active={activeStep === 0} />;
    if (idx === 1) return <ExplainVisual />;
    return <ActVisual />;
  };

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      aria-labelledby="how-it-works-heading"
      className="border-t border-white/[0.12] py-[96px] lg:py-[160px]"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="lg:grid lg:grid-cols-12 lg:gap-12">
          {/* Desktop Sticky Narrative Column */}
          <div className="hidden lg:col-span-5 lg:block">
            <div className="sticky top-32">
              <p id="how-it-works-heading" className="landing-label text-white/[0.64]">
                HOW IT WORKS
              </p>

              <div className="relative mt-8 pl-7">
                {/* Hairline background track + Chartreuse progress line on the far left */}
                <div
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 left-0 w-[2px] rounded-full bg-white/[0.12]"
                />
                <motion.div
                  aria-hidden="true"
                  style={
                    reducedMotion
                      ? { scaleY: (activeStep + 1) / STEPS.length }
                      : { scaleY: lineScaleY }
                  }
                  className="landing-motion absolute top-0 bottom-0 left-0 w-[2px] origin-top rounded-full bg-[#D4FF3F]"
                />

                <motion.div
                  key={current.num}
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0.1 : 0.45, ease: EASE }}
                >
                  <p className="landing-label text-white/[0.64]">
                    {current.num} · {current.title}
                  </p>
                  <h2 className="landing-display mt-3 text-[40px] leading-[1.08] text-white">
                    {current.title === "PREDICT" && "Catch early shifts."}
                    {current.title === "EXPLAIN" && "See what drives it."}
                    {current.title === "ACT" && "Verify the recovery."}
                  </h2>
                  <p className="mt-4 max-w-[40ch] text-[18px] leading-[1.6] text-white/[0.64]">
                    {current.description}
                  </p>
                </motion.div>

                {/* Step quick-jump controls */}
                <div className="mt-10 flex flex-col gap-2">
                  {STEPS.map((step, idx) => {
                    const isActive = idx === activeStep;
                    return (
                      <button
                        key={step.num}
                        type="button"
                        onClick={() => {
                          setActiveStep(idx);
                          stepRefs.current[idx]?.scrollIntoView({
                            behavior: reducedMotion ? "auto" : "smooth",
                            block: "center",
                          });
                        }}
                        className={`flex min-h-[44px] items-center justify-between rounded-xl border px-4 text-left text-sm transition-colors duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] ${
                          isActive
                            ? "border-white/25 bg-white/[0.06] text-white"
                            : "border-transparent text-white/[0.44] hover:text-white/80"
                        }`}
                      >
                        <span className="landing-label">
                          {step.num} {step.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Mobile section heading */}
          <div className="mb-12 lg:hidden">
            <p className="landing-label text-white/[0.64]">HOW IT WORKS</p>
            <h2 className="landing-display mt-3 text-[32px] leading-[1.08] text-white">
              From early signal to verified recovery.
            </h2>
          </div>

          {/* Right Column: Storytelling Stages */}
          <div className="space-y-16 lg:col-span-7 lg:space-y-28">
            {STEPS.map((step, idx) => {
              const isActive = idx === activeStep;
              return (
                <motion.div
                  key={step.num}
                  ref={(el) => {
                    stepRefs.current[idx] = el;
                  }}
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: reducedMotion ? 0.12 : 0.6, ease: EASE }}
                  className={`transition-opacity duration-[450ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive ? "lg:opacity-100" : "lg:opacity-45"
                  }`}
                >
                  {/* Mobile inline step text */}
                  <div className="mb-5 lg:hidden">
                    <p className="landing-label text-white/[0.64]">
                      {step.num} {step.title}
                    </p>
                    <p className="mt-2 max-w-[56ch] text-[18px] leading-[1.6] text-white/80">
                      {step.description}
                    </p>
                  </div>

                  {renderVisual(idx)}
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
