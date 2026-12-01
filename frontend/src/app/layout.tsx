import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PerformAI — Academic Intelligence Platform | AJIET AIML",
  description:
    "AI-powered academic mentorship, classroom intelligence, and early warning radar for AJ Institute of Engineering and Technology (AIML).",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[#0B0F1A] text-white antialiased">{children}</body>
    </html>
  );
}
