import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, X } from "lucide-react";

/*
 * Add-to-cart feedback, marketplace style:
 *  1. flyToCart(): a copy of the product photo arcs from where it was clicked into the cart icon;
 *  2. the cart badge "bumps" when it lands (CART_BUMP event);
 *  3. showCartToast(): one centred confirmation that stays 5 seconds, then fades out.
 *     A second add while it is showing replaces the message and restarts the timer, so toasts never pile up.
 */

export const CART_BUMP = "ss:cart-bump";
const TOAST_MS = 5000;
const FADE_MS = 350;

type ToastState = { id: number; message: string; leaving: boolean } | null;
let state: ToastState = null;
let hideTimer: number | undefined;
let removeTimer: number | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showCartToast(message: string) {
  window.clearTimeout(hideTimer);
  window.clearTimeout(removeTimer);
  state = { id: state && !state.leaving ? state.id : Date.now(), message, leaving: false };
  emit();
  hideTimer = window.setTimeout(dismissCartToast, TOAST_MS);
}

export function dismissCartToast() {
  if (!state) return;
  window.clearTimeout(hideTimer);
  state = { ...state, leaving: true };
  emit();
  removeTimer = window.setTimeout(() => { state = null; emit(); }, FADE_MS);
}

const reducedMotion = () =>
  document.documentElement.classList.contains("a11y-reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The cart icon that is actually on screen (header on desktop, bottom tab on phones). */
function visibleCartTarget(): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>("[data-cart-target]"));
  return all.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
}

/** Animate a copy of `from` (a product photo, or the element containing one) into the cart icon. */
export function flyToCart(from?: Element | null) {
  const target = visibleCartTarget();
  const bump = () => window.dispatchEvent(new Event(CART_BUMP));
  const src = from ? (from.matches("img") ? from : from.querySelector("img") ?? from.querySelector("[role=img]") ?? from) : null;
  if (!src || !target || reducedMotion()) { bump(); return; }
  const a = src.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (!a.width || !a.height) { bump(); return; }
  const size = Math.min(96, Math.max(48, Math.min(a.width, a.height)));
  const ghost = document.createElement("div");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed", left: `${a.left + a.width / 2 - size / 2}px`, top: `${a.top + a.height / 2 - size / 2}px`,
    width: `${size}px`, height: `${size}px`, borderRadius: "16px", overflow: "hidden", zIndex: "100", pointerEvents: "none",
    background: "#fff", boxShadow: "0 10px 30px rgb(15 23 42 / .25)", border: "2px solid #fff",
  });
  if (src instanceof HTMLImageElement && src.currentSrc) {
    const img = document.createElement("img");
    img.src = src.currentSrc;
    Object.assign(img.style, { width: "100%", height: "100%", objectFit: "contain" });
    ghost.appendChild(img);
  } else {
    ghost.style.background = "#10B981";
  }
  document.body.appendChild(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const lift = Math.min(160, Math.abs(dy) * 0.35 + 60); // arc upwards before dropping into the cart
  const anim = ghost.animate([
    { transform: "translate(0, 0) scale(1)", opacity: 1 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - lift}px) scale(.6)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.15)`, opacity: 0.4 },
  ], { duration: 750, easing: "cubic-bezier(.45,.05,.35,1)" });
  anim.onfinish = anim.oncancel = () => { ghost.remove(); bump(); };
}

/** Re-runs the bump animation each time something lands in the cart. Returns a key to put on the badge. */
export function useCartBump() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const on = () => setN((x) => x + 1);
    window.addEventListener(CART_BUMP, on);
    return () => window.removeEventListener(CART_BUMP, on);
  }, []);
  return n;
}

/** Mounted once at the app root. */
export function CartToastHost() {
  const t = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
  useEffect(() => {
    if (!t) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dismissCartToast(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [t]);
  return (
    <div aria-live="polite" role="status">
      {t && (
        <div key={t.id} className={`fixed left-1/2 top-1/2 z-[90] w-[min(92vw,380px)] ${t.leaving ? "animate-pop-out" : "animate-pop-in"}`}>
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-navy-900/95 px-6 py-6 text-center text-white shadow-lift backdrop-blur dark:bg-card/95 dark:ring-1 dark:ring-emerald-500/30">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-500 text-white"><CheckCircle2 className="h-7 w-7" /></span>
            <p className="text-sm font-semibold leading-snug sm:text-base dark:text-heading">{t.message}</p>
            <div className="flex gap-2">
              <Link to="/app/cart" onClick={dismissCartToast} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-white/90 dark:bg-emerald-500 dark:text-black">View cart</Link>
              <button type="button" onClick={dismissCartToast} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 dark:text-slate-600">Keep shopping</button>
            </div>
          </div>
          <button type="button" onClick={dismissCartToast} aria-label="Close" className="absolute right-2 top-2 rounded-md p-1 text-white/60 hover:text-white dark:text-slate-500"><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
