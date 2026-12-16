import { useSyncExternalStore } from "react";

/** Display & accessibility preferences, saved on this device and applied to the
 * whole site (every page and dashboard) through classes on <html>. */
export interface A11yPrefs { textSize: "normal" | "large" | "xlarge"; highContrast: boolean; reduceMotion: boolean; biggerTargets: boolean; darkMode: boolean }

const KEY = "ss.a11y";
const DEFAULTS: A11yPrefs = { textSize: "normal", highContrast: false, reduceMotion: false, biggerTargets: false, darkMode: false };
const listeners = new Set<() => void>();

function load(): A11yPrefs {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULTS; }
}

let prefs = load();

export function applyA11y(p: A11yPrefs = prefs) {
  const el = document.documentElement;
  el.style.fontSize = { normal: "16px", large: "18px", xlarge: "20px" }[p.textSize];
  el.classList.toggle("a11y-contrast", p.highContrast);
  el.classList.toggle("a11y-reduce-motion", p.reduceMotion);
  el.classList.toggle("a11y-big-targets", p.biggerTargets);
  el.classList.toggle("dark", p.darkMode);
}

export function setA11y(patch: Partial<A11yPrefs>) {
  if (patch.darkMode !== undefined && patch.darkMode !== prefs.darkMode && !prefs.reduceMotion) {
    const el = document.documentElement;
    el.classList.add("theme-switching");
    window.setTimeout(() => el.classList.remove("theme-switching"), 350);
  }
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: apply for this visit only */ }
  applyA11y(prefs);
  listeners.forEach((l) => l());
}

export function resetA11y() { setA11y(DEFAULTS); }

export function useA11y(): A11yPrefs {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => prefs);
}
