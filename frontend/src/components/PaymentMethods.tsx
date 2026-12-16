import { Banknote, CheckCircle2, ShieldCheck } from "lucide-react";
import { cn } from "@/utils/format";

/*
 * Payment options with the real service logos (from Wikimedia Commons; see /payment-logos/SOURCES.txt).
 * Logos only identify the option: StockSync's payments are simulated and no money is charged.
 * Each option has its brand colour for the selected border and check mark, and a light tile behind the logo.
 */
type Option = { value: string; label: string; note: string; color: string; bg: string; logos: { src: string; alt: string }[] };

export const PAYMENT_OPTIONS: Option[] = [
  { value: "cash", label: "Cash on Delivery", note: "Pay in cash on pickup or delivery", color: "#E58A24", bg: "#FFF4E5", logos: [] },
  { value: "simulated_gcash", label: "GCash", note: "E-wallet · simulated", color: "#007DFE", bg: "#EAF4FF", logos: [{ src: "/payment-logos/gcash.svg", alt: "GCash" }] },
  { value: "simulated_maya", label: "Maya", note: "E-wallet · simulated", color: "#00A86B", bg: "#E7F8F0", logos: [{ src: "/payment-logos/maya.svg", alt: "Maya" }] },
  { value: "simulated_card", label: "Credit / Debit Card", note: "Visa or Mastercard · simulated", color: "#1A1F71", bg: "#EEF0FF", logos: [{ src: "/payment-logos/visa.svg", alt: "Visa" }, { src: "/payment-logos/mastercard.svg", alt: "Mastercard" }] },
];

export function PaymentOptions({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Payment method">
        {PAYMENT_OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
              style={on ? { borderColor: o.color, boxShadow: `0 0 0 3px ${o.color}26, 0 8px 20px -10px ${o.color}80` } : undefined}
              className={cn("group relative flex items-center gap-3 rounded-2xl border-2 bg-card p-3 text-left shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift",
                on ? "scale-[1.01]" : "border-slate-200 hover:border-slate-300")}>
              <span className="grid h-12 w-[4.5rem] shrink-0 place-items-center gap-1 rounded-xl px-2" style={{ background: o.bg }}>
                {o.logos.length === 0 ? <Banknote className="h-7 w-7" style={{ color: o.color }} aria-hidden />
                  : <span className="flex items-center justify-center gap-1.5">{o.logos.map((l) => <img key={l.src} src={l.src} alt={l.alt} className={cn("object-contain", o.logos.length > 1 ? "h-4 max-w-[1.9rem]" : "h-6 max-w-[3.6rem]")} />)}</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-heading">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.note}</span>
              </span>
              <CheckCircle2 aria-hidden className={cn("h-5 w-5 shrink-0 transition duration-200", on ? "scale-100 opacity-100" : "scale-50 opacity-0")} style={{ color: o.color }} />
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
        <ShieldCheck className="mt-px h-4 w-4 shrink-0" />
        <span><b>Demo checkout:</b> GCash, Maya and card payments are simulated. No real payment is processed and no money is charged.</span>
      </p>
    </div>
  );
}
