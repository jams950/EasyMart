import colors from "tailwindcss/colors";
import plugin from "tailwindcss/plugin";

/*
 * Two themes from one set of class names (design tokens as CSS variables).
 *
 * StockSync palette: deep navy #142B4A branding and navigation · vibrant cyan #16B8D4 primary buttons
 * and highlights · warm amber #FFB547 promotions · fresh green #20A779 success and availability ·
 * red only for errors, destructive actions and cancellations.
 * Light (default): page #F5F7FA, cards #FFFFFF, text #1E293B, secondary #64748B, borders #E2E8F0.
 * Cyan fills carry navy text (white on #16B8D4 is only 2.3:1); cyan text uses a deeper #0B7F94.
 *
 * Every colour below is a CSS variable holding "R G B", so Tailwind opacity modifiers (bg-red-50/40)
 * keep working. The dark values re-map each palette for a dark background: light tints (50-300)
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
const emeraldLight = { ...colors.emerald, 500: "#20A779", 600: "#16835D", 700: "#136F4F" };
const emeraldDark = { 50: "#052E1F", 100: "#063D2A", 200: "#0B5A40", 300: "#047857", 400: "#34D399", 500: "#10B981", 600: "#059669", 700: "#34D399", 800: "#6EE7B7", 900: "#A7F3D0", 950: "#D1FAE5" };
const navyLight = { 50: "#EDF2F8", 100: "#D6E0EE", 200: "#ADC1DC", 300: "#7F9CC4", 400: "#4F73A6", 500: "#2F5487", 600: "#22426F", 700: "#1A355B", 800: "#142B4A", 900: "#0E1F36", 950: "#081323" };
const navyDark = { 50: "#13243C", 100: "#182C48", 200: "#203857", 300: "#2F4D73", 400: "#4F73A6", 500: "#7F9CC4", 600: "#22426F", 700: "#1A355B", 800: "#142B4A", 900: "#0E1F36", 950: "#081323" };

function themeVars(dark) {
  const out = {};
  const put = (name, pal) => SHADES.forEach((s) => { out[`--c-${name}-${s}`] = rgb(pal[s]); });
  PALETTES.forEach((p) => put(p, dark ? Object.fromEntries(SHADES.map((s) => [s, colors[p][MIRROR[s]]])) : colors[p]));
  GREYS.forEach((g) => put(g, dark ? darkGrey : colors.slate));
  put("emerald", dark ? emeraldDark : emeraldLight);
  put("navy", dark ? navyDark : navyLight);
  Object.assign(out, Object.fromEntries(Object.entries(dark ? {
    navy: "#142B4A", "sky-soft": "#13293F", surface: "#0E1A2B", card: "#16263C", heading: "#F8FAFC", ink: "#E2E8F0",
    primary: "#22C3DE", "primary-hover": "#4DD2E8", "primary-fg": "#06222B", "primary-text": "#5ED3E8",
    shop: "#22C3DE", "shop-hover": "#4DD2E8", "shop-fg": "#06222B", "shop-text": "#5ED3E8",
    success: "#2BC28E", "success-hover": "#4FD3A5", "success-fg": "#03251A",
    brand: "#22C3DE", purple: "#A78BFA", orange: "#FFB547", coral: "#F87C5F",
  } : {
    navy: "#142B4A", "sky-soft": "#E6F8FB", surface: "#F5F7FA", card: "#FFFFFF", heading: "#1E293B", ink: "#1E293B",
    // Vibrant cyan for primary buttons and highlights, with navy text for contrast.
    primary: "#16B8D4", "primary-hover": "#12A5BF", "primary-fg": "#142B4A", "primary-text": "#0B7F94",
    shop: "#16B8D4", "shop-hover": "#12A5BF", "shop-fg": "#142B4A", "shop-text": "#0B7F94",
    success: "#16835D", "success-hover": "#136F4F", "success-fg": "#FFFFFF",
    brand: "#16B8D4", purple: "#8B5CF6", orange: "#FFB547", coral: "#F36B4A",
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
      // Text on white needs a deeper cyan than the button fill.
      textColor: {
        primary: { DEFAULT: v("primary-text"), hover: v("primary-text"), fg: v("primary-fg") },
        shop: { DEFAULT: v("shop-text"), hover: v("shop-text"), fg: v("shop-fg") },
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
