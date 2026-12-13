"use client";

import { useCallback } from "react";
import { LandingNav } from "@/components/landing/LandingNav";
import { HeroSection } from "@/components/landing/HeroSection";
import { HowItWorksSection } from "@/components/landing/HowItWorksSection";
import { RoleGateSection } from "@/components/landing/RoleGateSection";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { usePrefersReducedMotion } from "@/components/landing/useLandingMotion";

export default function LandingPage() {
  const reducedMotion = usePrefersReducedMotion();

  const handleScrollToSection = useCallback(
    (id: string) => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
    },
    [reducedMotion]
  );

  const handleScrollTop = useCallback(() => {
    window.scrollTo({
      top: 0,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [reducedMotion]);

  return (
    <div className="landing-root min-h-screen bg-[#050505] text-white selection:bg-[#D4FF3F] selection:text-[#050505]">
      <LandingNav onScrollToSection={handleScrollToSection} onScrollTop={handleScrollTop} />

      <main>
        <HeroSection
          reducedMotion={reducedMotion}
          onScrollToSection={handleScrollToSection}
        />
        <HowItWorksSection reducedMotion={reducedMotion} />
        <RoleGateSection reducedMotion={reducedMotion} />
      </main>

      <LandingFooter />
    </div>
  );
}
