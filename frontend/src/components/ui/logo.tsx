import { cn } from "@/utils/format";

/*
 * EasyMart brand. The symbol is a rounded shopping bag carrying a white "E", with a leaf growing from
 * the handle. The same drawing is saved as files in public/brand/ (horizontal, icon, compact, light)
 * and as the favicon; keep them in step if the symbol changes.
 */

/** Icon-only logo. `light` swaps the dark-green handle for white, for dark backgrounds. */
export function LogoMark({ className, light }: { className?: string; light?: boolean }) {
  const handle = light ? "#FFFFFF" : "#064E3B";
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9 shrink-0", className)} aria-hidden focusable="false">
      <path d="M17.5 16.5V13.8C17.5 9.6 20.4 7 24 7s6.5 2.6 6.5 6.8v2.7" fill="none" stroke={handle} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M29.6 10.2C30.4 5.6 34.6 3 40.6 3.4c.2 5.6-3.4 9.4-9.6 8.8z" fill="#10B981" />
      <path d="M31.2 11.2c2.4-2.6 5-4.6 7.8-6" fill="none" stroke={light ? "#064E3B" : handle} strokeWidth="1.1" strokeLinecap="round" opacity=".55" />
      <path d="M11.9 16h24.2c1.3 0 2.3 1.1 2.2 2.4l-1.5 21.3a3.6 3.6 0 0 1-3.6 3.3H14.8a3.6 3.6 0 0 1-3.6-3.3L9.7 18.4c-.1-1.3.9-2.4 2.2-2.4z" fill="#059669" />
      <path d="M29.6 24.2H19.6v12.4h10M19.6 30.4h7.6" fill="none" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The word "EasyMart": "Easy" in dark green, "Mart" in emerald (white and mint on dark backgrounds). */
export function Wordmark({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={cn("font-display font-extrabold tracking-tight", light ? "text-white" : "text-navy dark:text-white", className)}>
      Easy<span className={light ? "text-emerald-300" : "text-emerald-600 dark:text-emerald-400"}>Mart</span>
    </span>
  );
}

/**
 * Logo for headers and dashboards.
 *  - default: horizontal (symbol + wordmark), for the website header
 *  - `stacked`: symbol above the wordmark, for loading screens and narrow spaces
 *  - `iconOnly`: the symbol alone, e.g. mobile navigation
 */
export function Logo({ className, light, stacked, iconOnly, size = "md" }: { className?: string; light?: boolean; stacked?: boolean; iconOnly?: boolean; size?: "sm" | "md" | "lg" }) {
  const mark = { sm: "h-7 w-7", md: "h-9 w-9", lg: "h-14 w-14" }[size];
  const text = { sm: "text-lg", md: "text-[22px]", lg: "text-3xl" }[size];
  if (iconOnly) return <span className={cn("inline-flex", className)} role="img" aria-label="EasyMart"><LogoMark className={mark} light={light} /></span>;
  return (
    <span className={cn("inline-flex items-center", stacked ? "flex-col gap-1.5" : "gap-2", className)}>
      <LogoMark className={mark} light={light} />
      <Wordmark className={cn(text, "leading-none")} light={light} />
    </span>
  );
}

/** Full-area loading state: the EasyMart symbol gently breathing, with an accessible label. */
export function BrandLoader({ label = "Loading EasyMart", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("grid place-items-center", className)} role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3">
        <span className="relative grid place-items-center">
          <span className="absolute h-16 w-16 animate-ping rounded-full bg-emerald-400/20 [animation-duration:1.6s]" aria-hidden />
          <LogoMark className="relative h-12 w-12 animate-breathe" />
        </span>
        <span className="sr-only">{label}</span>
      </div>
    </div>
  );
}
