export const TEACHER_PALETTE = {
  petrolBg: "#072A33",
  petrolRail: "#062229",
  ivory: "#FBF6E9",
  saffron: "#F4B223",
  cardSurface: "#0C3A46",
  hoverRow: "#124855",
  border: "#1F5563",
  mutedText: "#B5CBD0",
  darkOnIvory: "#072A33",
  secondaryOnIvory: "#3F5F68",
} as const;

export const TEACHER_LAYOUT = {
  sidebarWidthPx: 240,
  maxContentWidthPx: 1280,
  spacingUnitPx: 8,
  cardGapPx: 16,
  cardPaddingPx: 20,
  cardRadiusPx: 18,
} as const;

export const TEACHER_MOTION = {
  easeOutExpo: [0.22, 1, 0.36, 1] as const,
  fastSec: 0.16,
  panelSec: 0.24,
  drawerSec: 0.26,
} as const;

export const TEACHER_FEATURE_LABELS: Record<string, string> = {
  attendance_pct: "Attendance",
  coursework_total_25: "Coursework (/25)",
  ia_component_25: "Internal assessments (/25)",
  ia_trend: "IA1 to IA2 momentum",
  is_lab: "Laboratory component",
  external_50: "External marks (/50)",
};

export function formatTeacherFactorLabel(raw: string | null | undefined): string {
  if (!raw) return "Unavailable";
  const key = raw.toLowerCase().replace(/\s+/g, "_");
  if (TEACHER_FEATURE_LABELS[key]) return TEACHER_FEATURE_LABELS[key];
  return raw.replace(/_/g, " ");
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return "--";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "--";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
