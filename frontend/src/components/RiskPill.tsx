import { AlertTriangle, CheckCircle2, Eye } from "lucide-react";

export function RiskPill({ band }: { band: string }) {
  const b = band.toLowerCase();
  if (b === "high") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FBF6E9] px-2.5 py-0.5 text-xs font-semibold text-[#072A33]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>High</span>
      </span>
    );
  }
  if (b === "watch") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#F4B223]/55 bg-[#F4B223]/12 px-2.5 py-0.5 text-xs font-semibold text-[#F4B223]">
        <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>Watch</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1F5563] bg-[#072A33] px-2.5 py-0.5 text-xs font-medium text-[#B5CBD0]">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#F4B223]" strokeWidth={1.5} aria-hidden="true" />
      <span>On track</span>
    </span>
  );
}
