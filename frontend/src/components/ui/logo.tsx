import { cn } from "@/utils/format";

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight", light ? "text-white" : "text-heading", className)}>
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
        <rect width="32" height="32" rx="8" className={light ? "fill-white" : "fill-navy"} />
        <path d="M9 12.5c0-2 1.8-3.5 4.4-3.5h6.1M23 19.5c0 2-1.8 3.5-4.4 3.5h-6.1" stroke="#10B981" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        <circle cx="21.5" cy="9" r="2" fill="#10B981" /><circle cx="10.5" cy="23" r="2" fill="#10B981" />
      </svg>
      <span>Stock<span className="text-emerald-500">Sync</span></span>
    </span>
  );
}
