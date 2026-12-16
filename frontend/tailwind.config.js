import colors from "tailwindcss/colors";
import plugin from "tailwindcss/plugin";

/*
 * Two themes from one set of class names (design tokens as CSS variables).
 *
 * Colour roles: deep navy #243B6B brand and headings · blue #4263EB primary buttons and links ·
 * teal #13B8A6 shopping actions (add to cart, checkout) · emerald #059669 success · purple #8B5CF6
 * processing · orange #FFB547 warnings and highlights · coral #F36B4A alerts.
 * Light (default): page #F1F5F9, cards #FFFFFF, text #243B6B, secondary #64748B, borders #E2E8F0.
 * Dark (<html class="dark">): page #101827, cards #1E293B, text #F8FAFC, secondary #CBD5E1, borders #334155.
 *
 * Every colour below is a CSS variable holding "R G B", so Tailwind opacity modifiers (bg-red-50/40)
 * keep working. The dark values re-map each palette for a black background: light tints (50-300)
 * become dark tints, dark text shades (700-950) become light, and the fills (400-600) stay put.
 */
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const MIRROR = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 400, 500: 500, 600: 600, 700: 300, 800: 200, 900: 100, 950: 50 };
const PALETTES = ["red", "orange", "amber", "yellow", "lime", "green", "teal", "cyan", "sky", "blue", "indigo", "violet", "purple", "pink", "rose"];
const GREYS = ["slate", "gray", "zinc", "stone", "neutral"];

const rgb = (hex) => { const h = hex.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(" "); };
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name) => Object.fromEntries(SHADES.map((s) => [s, v(`${name}-${s}`)]));

const darkGrey = { 50: "#263449", 100: "#2B3A52", 200: "#334155", 300: "#475569", 400: "#94A3B8", 500: "#CBD5E1", 600: "#D5DEE9", 700: "#E2E8F0", 800: "#F1F5F9", 900: "#F8FAFC", 950: "#FFFFFF" };
const emeraldLight = { ...colors.emerald };
const emeraldDark = { 50: "#052E1F", 100: "#063D2A", 200: "#0B5A40", 300: "#047857", 400: "#34D399", 500: "#10B981", 600: "#059669", 700: "#34D399", 800: "#6EE7B7", 900: "#A7F3D0", 950: "#D1FAE5" };
const navyLight = { 50: "#EEF2FA", 100: "#DCE4F3", 200: "#B9C8E6", 300: "#8FA5D2", 400: "#5F7BB5", 500: "#3F5C99", 600: "#314C84", 700: "#2A4377", 800: "#243B6B", 900: "#1A2B50", 950: "#111C36" };
const navyDark = { 50: "#1C2A47", 100: "#22325A", 200: "#2C3F6E", 300: "#3A5089", 400: "#5F7BB5", 500: "#8FA5D2", 600: "#2A4377", 700: "#22385F", 800: "#1B2A4A", 900: "#15213B", 950: "#0B1224" };

function themeVars(dark) {
  const out = {};
  const put = (name, pal) => SHADES.forEach((s) => { out[`--c-${name}-${s}`] = rgb(pal[s]); });
  PALETTES.forEach((p) => put(p, dark ? Object.fromEntries(SHADES.map((s) => [s, colors[p][MIRROR[s]]])) : colors[p]));
  GREYS.forEach((g) => put(g, dark ? darkGrey : colors.slate));
  put("emerald", dark ? emeraldDark : emeraldLight);
  put("navy", dark ? navyDark : navyLight);
  Object.assign(out, Object.fromEntries(Object.entries(dark ? {
    navy: "#1B2A4A", "sky-soft": "#1C2A4A", surface: "#101827", card: "#1E293B", heading: "#F8FAFC", ink: "#F8FAFC",
    primary: "#5C7CFA", "primary-hover": "#748FFC", "primary-fg": "#FFFFFF",
    shop: "#14B8A6", "shop-hover": "#2DD4BF", "shop-fg": "#042F2E",
    success: "#10B981", "success-hover": "#34D399", "success-fg": "#022C22",
    brand: "#13B8A6", purple: "#A78BFA", orange: "#FFB547", coral: "#F87C5F",
  } : {
    navy: "#243B6B", "sky-soft": "#EAF0FF", surface: "#F1F5F9", card: "#FFFFFF", heading: "#243B6B", ink: "#243B6B",
    primary: "#4263EB", "primary-hover": "#3451D1", "primary-fg": "#FFFFFF",
    // Teal for shopping actions. Filled buttons use a deeper teal so white text stays readable.
    shop: "#0D9488", "shop-hover": "#0F766E", "shop-fg": "#FFFFFF",
    success: "#059669", "success-hover": "#047857", "success-fg": "#FFFFFF",
    brand: "#13B8A6", purple: "#8B5CF6", orange: "#FFB547", coral: "#F36B4A",
  }).map(([k, hex]) => [`--c-${k}`, rgb(hex)])));
  return out;
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries([...PALETTES, ...GREYS].map((p) => [p, scale(p)])),
        emerald: { DEFAULT: v("emerald-500"), ...scale("emerald") },
        navy: { DEFAULT: v("navy"), ...scale("navy") },
        sky: { ...scale("sky"), soft: v("sky-soft") },
        surface: v("surface"),   // page background
        card: v("card"),         // cards, inputs, menus
        heading: v("heading"),   // headings and strong text
        ink: v("ink"),           // body text
        primary: { DEFAULT: v("primary"), hover: v("primary-hover"), fg: v("primary-fg") },  // brand buttons, active nav
        shop: { DEFAULT: v("shop"), hover: v("shop-hover"), fg: v("shop-fg") },              // add to cart, checkout
        success: { DEFAULT: v("success"), hover: v("success-hover"), fg: v("success-fg") },  // confirmations
        teal: { ...scale("teal"), brand: v("brand") },
        purple: { ...scale("purple"), brand: v("purple") },
        orange: { ...scale("orange"), brand: v("orange") },
        coral: v("coral"),
      },
      ringOffsetColor: { DEFAULT: v("surface") },
      fontFamily: {
        sans: ['"Inter Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
        display: ['"Plus Jakarta Sans Variable"', '"Inter Variable"', "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgb(36 59 107 / 0.05), 0 2px 6px rgb(36 59 107 / 0.06)",
        lift: "0 4px 8px -2px rgb(36 59 107 / 0.06), 0 16px 32px -8px rgb(36 59 107 / 0.16)",
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      keyframes: {
        "fade-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } },
        "pop-in": { from: { opacity: "0", transform: "translate(-50%, -50%) scale(.92)" }, to: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" } },
        "pop-out": { from: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" }, to: { opacity: "0", transform: "translate(-50%, -50%) scale(.96)" } },
        bump: { "0%,100%": { transform: "scale(1)" }, "40%": { transform: "scale(1.3)" } },
      },
      animation: { "fade-in": "fade-in .25s ease-out", "pop-in": "pop-in .25s ease-out both", "pop-out": "pop-out .35s ease-in both", bump: "bump .45s ease-out" },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ":root": themeVars(false), ".dark": { ...themeVars(true), colorScheme: "dark" } });
    }),
  ],
};
