import { AlertTriangle, CheckCircle2, Eye } from "lucide-react";

export function RiskPill({ band }: { band: string }) {
  const normalized = (band || "").toLowerCase();

  if (normalized === "high") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF6E9] px-2.5 py-0.5 text-xs font-semibold text-[#072A33]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>High</span>
      </span>
    );
  }

  if (normalized === "watch") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B5CBD0]/55 bg-transparent px-2.5 py-0.5 text-xs font-medium text-[#FBF6E9]">
        <Eye className="h-3.5 w-3.5 shrink-0 text-[#B5CBD0]" strokeWidth={1.75} aria-hidden="true" />
        <span>Watch</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F4B223]/75 bg-[#F4B223]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F4B223]">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>On track</span>
    </span>
  );
}
