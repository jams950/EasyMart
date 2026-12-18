import colors from "tailwindcss/colors";
import plugin from "tailwindcss/plugin";

/*
 * Two themes from one set of class names (design tokens as CSS variables).
 *
 * EasyMart palette: emerald #059669 primary buttons and highlights (hover #047857) · secondary green
 * #10B981 · dark green #064E3B for brand panels and price labels (the "navy" token name is kept so
 * existing class names keep working) · light green #D1FAE5 · soft background #F0FDF4 · warm amber/orange
 * only for discounts and promotions · red only for errors, destructive actions and cancellations.
 * Light (default): page #F0FDF4, cards #FFFFFF, text #1F2937, secondary #64748B, borders #E5E7EB.
 * Emerald text on white uses the deeper #047857 (5.5:1); #059669 is kept for fills.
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
const emeraldLight = { ...colors.emerald };  // 500 #10B981 · 600 #059669 · 700 #047857 · 900 #064E3B
const emeraldDark = { 50: "#052E1F", 100: "#063D2A", 200: "#0B5A40", 300: "#047857", 400: "#34D399", 500: "#10B981", 600: "#059669", 700: "#34D399", 800: "#6EE7B7", 900: "#A7F3D0", 950: "#D1FAE5" };
// Dark-green brand scale (token name "navy" kept for compatibility).
const navyLight = { 50: "#EEF7F2", 100: "#D5EBDF", 200: "#A9D5BE", 300: "#74B898", 400: "#3F9671", 500: "#1F7A55", 600: "#0F6446", 700: "#0A563C", 800: "#064E3B", 900: "#053D2F", 950: "#032A20" };
const navyDark = { 50: "#0E2A20", 100: "#123327", 200: "#184031", 300: "#22553F", 400: "#3F9671", 500: "#74B898", 600: "#0F6446", 700: "#0A563C", 800: "#064E3B", 900: "#053D2F", 950: "#032A20" };
const slateLight = { ...colors.slate, 200: "#E5E7EB" };

function themeVars(dark) {
  const out = {};
  const put = (name, pal) => SHADES.forEach((s) => { out[`--c-${name}-${s}`] = rgb(pal[s]); });
  PALETTES.forEach((p) => put(p, dark ? Object.fromEntries(SHADES.map((s) => [s, colors[p][MIRROR[s]]])) : colors[p]));
  GREYS.forEach((g) => put(g, dark ? darkGrey : slateLight));
  put("emerald", dark ? emeraldDark : emeraldLight);
  put("navy", dark ? navyDark : navyLight);
  Object.assign(out, Object.fromEntries(Object.entries(dark ? {
    navy: "#064E3B", "sky-soft": "#0F2E22", surface: "#0B1712", card: "#12221B", heading: "#F8FAFC", ink: "#E2E8F0",
    primary: "#10B981", "primary-hover": "#34D399", "primary-fg": "#022C22", "primary-text": "#34D399",
    shop: "#10B981", "shop-hover": "#34D399", "shop-fg": "#022C22", "shop-text": "#34D399",
    success: "#10B981", "success-hover": "#34D399", "success-fg": "#022C22",
    brand: "#10B981", purple: "#A78BFA", orange: "#FB923C", coral: "#F87C5F",
  } : {
    navy: "#064E3B", "sky-soft": "#ECFDF5", surface: "#F0FDF4", card: "#FFFFFF", heading: "#1F2937", ink: "#1F2937",
    // Emerald buttons with white text; slightly darker on hover.
    primary: "#059669", "primary-hover": "#047857", "primary-fg": "#FFFFFF", "primary-text": "#047857",
    shop: "#059669", "shop-hover": "#047857", "shop-fg": "#FFFFFF", "shop-text": "#047857",
    success: "#047857", "success-hover": "#065F46", "success-fg": "#FFFFFF",
    brand: "#059669", purple: "#8B5CF6", orange: "#F97316", coral: "#F36B4A",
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
        card: "0 1px 2px rgb(6 46 36 / 0.05), 0 2px 8px rgb(6 46 36 / 0.06)",
        lift: "0 4px 8px -2px rgb(6 46 36 / 0.06), 0 16px 32px -8px rgb(6 46 36 / 0.16)",
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      keyframes: {
        "fade-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } },
        "pop-in": { from: { opacity: "0", transform: "translate(-50%, -50%) scale(.92)" }, to: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" } },
        "pop-out": { from: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" }, to: { opacity: "0", transform: "translate(-50%, -50%) scale(.96)" } },
        bump: { "0%,100%": { transform: "scale(1)" }, "40%": { transform: "scale(1.3)" } },
        // Cards rising into place on a dashboard. "backwards" fill only: after it ends, hover transforms still work.
        rise: { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "slide-in-left": { from: { transform: "translateX(-100%)" }, to: { transform: "none" } },
        "overlay-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        breathe: { "0%,100%": { transform: "scale(1)", opacity: "1" }, "50%": { transform: "scale(.92)", opacity: ".75" } },
      },
      animation: {
        "fade-in": "fade-in .25s ease-out", "pop-in": "pop-in .25s ease-out both", "pop-out": "pop-out .35s ease-in both", bump: "bump .45s ease-out",
        "page-in": "fade-in .3s cubic-bezier(.2,.7,.2,1) backwards", rise: "rise .4s cubic-bezier(.2,.7,.2,1) backwards",
        "slide-in-left": "slide-in-left .25s cubic-bezier(.2,.7,.2,1)", "overlay-in": "overlay-in .2s ease-out", breathe: "breathe 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ":root": themeVars(false), ".dark": { ...themeVars(true), colorScheme: "dark" } });
    }),
  ],
};
