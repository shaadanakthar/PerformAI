"use client";

import { useState } from "react";

export function LandingFooter() {
  const [infoOpen, setInfoOpen] = useState<"privacy" | "contact" | null>(null);

  return (
    <footer className="border-t border-white/[0.12] bg-[#050505] py-12">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <p className="text-[15px] text-white/[0.64]">
            Built to help every student get through.
          </p>

          <div className="flex flex-wrap items-center gap-6 text-sm text-white/[0.64]">
            <button
              type="button"
              onClick={() => setInfoOpen((prev) => (prev === "privacy" ? null : "privacy"))}
              className="min-h-[44px] rounded-lg px-1 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F]"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setInfoOpen((prev) => (prev === "contact" ? null : "contact"))}
              className="min-h-[44px] rounded-lg px-1 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4FF3F]"
            >
              Contact
            </button>
            <span className="text-white/[0.44]">&copy; Perform AI</span>
          </div>
        </div>

        {infoOpen && (
          <div className="mt-6 border-t border-white/[0.12] pt-5 text-sm leading-[1.6] text-white/[0.64]">
            {infoOpen === "privacy" ? (
              <p className="max-w-[56ch]">
                Academic records, subject analytics, and study notes remain scoped to authenticated accounts via server-enforced role permissions.
              </p>
            ) : (
              <p className="max-w-[56ch]">
                For academic coordination or evaluator access, reach the AIML department coordinator through your institutional Perform AI workspace.
              </p>
            )}
          </div>
        )}
      </div>
    </footer>
  );
}
