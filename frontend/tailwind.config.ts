import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        grotesk: ["var(--font-space-grotesk)", "system-ui", "sans-serif"],
        fraunces: ["var(--font-fraunces)", "Georgia", "serif"],
      },
      colors: {
        landing: {
          bg: "#0B0F1A",
          lime: "#B8F25B",
          coral: "#FF7A59",
          muted: "#A8B0C4",
        },
        student: {
          bg: "#0F1B3D",
          card: "#F6EEDC",
          accent: "#FF7A59",
        },
        teacher: {
          bg: "#072A33",
          card: "#0C3A46",
          border: "#1F5563",
          ivory: "#FBF6E9",
          gold: "#F4B223",
          muted: "#B5CBD0",
        },
      },
    },
  },
  plugins: [],
};

export default config;
