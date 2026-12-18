import { StatusBadge } from "@/components/ui/badge";
import type { PaymentEvent } from "@/types";
import { formatDate, formatPeso } from "@/utils/format";

const BY: Record<PaymentEvent["actor_role"], string> = { customer: "Customer", owner: "Store owner", employee: "Store staff", system: "EasyMart" };

/** Recorded payment status changes, oldest first: what changed, who did it, when, and the reference at the time. */
export function PaymentHistory({ events, compact }: { events?: PaymentEvent[]; compact?: boolean }) {
  if (!events?.length) return null;
  return (
    <div className={compact ? "" : "border-t border-slate-100 pt-3"}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Payment history</p>
      <ol className="space-y-2.5">
        {events.map((e, i) => (
          <li key={i} className="flex gap-2.5 text-xs">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5"><StatusBadge status={e.to_status} /><span className="text-slate-500">by {BY[e.actor_role] ?? e.actor_role}</span></div>
              <p className="mt-0.5 text-slate-500">{formatDate(e.created_at, true)} · <span className="num">{formatPeso(e.amount)}</span>{e.reference && <> · ref <span className="font-mono text-slate-700">{e.reference}</span></>}</p>
              {e.note && <p className="mt-0.5 text-slate-600">{e.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
