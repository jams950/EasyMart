import { Banknote, CheckCircle2, Landmark, ShieldCheck } from "lucide-react";
import { cn } from "@/utils/format";

/*
 * Payment options with the real service logos (from Wikimedia Commons; see /payment-logos/SOURCES.txt).
 * Logos only identify the option. StockSync does not move money: an e-wallet or bank payment is sent by the
 * customer to the store's own account, and the store verifies the reference number before the order completes.
 * Each option has its brand colour for the selected border and check mark, and a light tile behind the logo.
 */
type Option = { value: string; label: string; note: string; color: string; bg: string; logos: { src: string; alt: string }[] };

export const PAYMENT_OPTIONS: Option[] = [
  { value: "cash", label: "Cash on Delivery", note: "Pay in cash on delivery or at pickup", color: "#E58A24", bg: "#FFF4E5", logos: [] },
  { value: "simulated_gcash", label: "GCash", note: "Send to the store, then enter the reference", color: "#007DFE", bg: "#EAF4FF", logos: [{ src: "/payment-logos/gcash.svg", alt: "GCash" }] },
  { value: "simulated_maya", label: "Maya", note: "Send to the store, then enter the reference", color: "#00A86B", bg: "#E7F8F0", logos: [{ src: "/payment-logos/maya.svg", alt: "Maya" }] },
  { value: "bank_transfer", label: "Bank Transfer", note: "Transfer to the store, then enter the reference", color: "#142B4A", bg: "#EDF2F8", logos: [] },
];

/** E-wallet and bank payments need a reference number that the store checks. */
export const needsReference = (method?: string | null) => !!method && method !== "cash";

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
                {o.logos.length === 0 ? (o.value === "bank_transfer" ? <Landmark className="h-7 w-7" style={{ color: o.color }} aria-hidden /> : <Banknote className="h-7 w-7" style={{ color: o.color }} aria-hidden />)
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
        <span>StockSync never takes your money. For GCash, Maya or bank transfer, pay the store directly and enter your reference number. The store checks it before your order is completed, and you're notified when it's verified.</span>
      </p>
    </div>
  );
}
