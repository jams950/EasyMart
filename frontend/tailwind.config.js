/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#14213D", 50: "#F1F4F9", 100: "#DDE4EF", 200: "#B7C4DA", 300: "#8A9DBE", 400: "#5B7299", 500: "#3A5078", 600: "#28395C", 700: "#1C2B4A", 800: "#14213D", 900: "#0C1428", 950: "#070C19" },
        emerald: { DEFAULT: "#10B981", 50: "#ECFDF5", 100: "#D1FAE5", 200: "#A7F3D0", 300: "#6EE7B7", 400: "#34D399", 500: "#10B981", 600: "#059669", 700: "#047857", 800: "#065F46", 900: "#064E3B" },
        sky: { soft: "#EAF3FF" },
        surface: "#F8FAFC",
        ink: "#1E293B",
      },
      fontFamily: {
        sans: ['"Inter Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
        display: ['"Plus Jakarta Sans Variable"', '"Inter Variable"', "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(20,33,61,0.04), 0 1px 3px rgba(20,33,61,0.06)",
        lift: "0 4px 6px -2px rgba(20,33,61,0.05), 0 12px 24px -6px rgba(20,33,61,0.10)",
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      keyframes: { "fade-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } } },
      animation: { "fade-in": "fade-in .25s ease-out" },
    },
  },
  plugins: [],
};
