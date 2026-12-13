"use client";

import { useEffect, useState } from "react";

export function LandingNav({
  onScrollToSection,
  onScrollTop,
}: {
  onScrollToSection: (id: string) => void;
  onScrollTop: () => void;
}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-4 pt-4 sm:px-6">
      <div
        data-scrolled={scrolled ? "true" : "false"}
        className={`landing-glass-nav landing-motion mx-auto flex h-16 items-center justify-between gap-2 px-3 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 ${
          scrolled ? "max-w-[1120px]" : "max-w-[1200px]"
        }`}
      >
        <button
          type="button"
          onClick={onScrollTop}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-1 text-left sm:gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
          aria-label="Perform AI — return to top"
        >
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06]"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none">
              <rect x="4" y="13" width="3" height="6" rx="0.75" fill="currentColor" opacity="0.5" />
              <rect x="10.5" y="9" width="3" height="10" rx="0.75" fill="currentColor" opacity="0.78" />
              <rect x="17" y="5" width="3" height="14" rx="0.75" fill="currentColor" />
            </svg>
          </span>
          <span className="landing-display whitespace-nowrap text-[16px] font-medium tracking-[-0.02em] text-white sm:text-[17px]">
            Perform AI
          </span>
        </button>

        <nav className="flex shrink-0 items-center gap-1 sm:gap-3" aria-label="Primary">
          <button
            type="button"
            onClick={() => onScrollToSection("how-it-works")}
            className="inline-flex min-h-[44px] whitespace-nowrap items-center rounded-xl px-2.5 text-xs text-white/[0.64] transition-colors duration-150 hover:text-white sm:px-3 sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => onScrollToSection("role-gate")}
            className="inline-flex min-h-[44px] whitespace-nowrap items-center rounded-xl border border-white/[0.14] bg-white/[0.06] px-3 text-xs font-medium text-white transition-colors duration-150 hover:border-white/25 hover:bg-white/[0.1] sm:px-4 sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
          >
            Sign in
          </button>
        </nav>
      </div>
    </header>
  );
}
