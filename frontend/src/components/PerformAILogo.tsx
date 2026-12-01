import Link from "next/link";

export function PerformAILogo({
  href = "/",
  variant = "dark",
}: {
  href?: string;
  variant?: "dark" | "light" | "student" | "teacher";
}) {
  const accentBg =
    variant === "student"
      ? "bg-[#FF7A59] text-[#0F1B3D]"
      : variant === "teacher"
      ? "bg-[#F4B223] text-[#072A33]"
      : "bg-[#B8F25B] text-[#090D16]";

  const textColor = variant === "light" ? "text-[#090D16]" : "text-[#EEF1F7]";

  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
    >
      <span
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${accentBg}`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Ruled academic signal bars */}
          <rect x="4" y="13" width="3" height="6" rx="0.75" fill="currentColor" opacity="0.55" />
          <rect x="10.5" y="9" width="3" height="10" rx="0.75" fill="currentColor" opacity="0.8" />
          <rect x="17" y="5" width="3" height="14" rx="0.75" fill="currentColor" />
          <path
            d="M4.5 9.5L11.5 6.5L18.5 3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className={`font-grotesk text-xl font-semibold tracking-tight ${textColor}`}>
        PerformAI
      </span>
    </Link>
  );
}
