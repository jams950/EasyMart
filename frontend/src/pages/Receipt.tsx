import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { errorMessage, get, orders } from "@/services/api";
import type { Order } from "@/types";
import { Button } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { Logo } from "@/components/ui/logo";
import { formatDate, formatPeso, paymentLabel, titleCase } from "@/utils/format";

/**
 * Printable order receipt, for customers (download / keep) and sellers (print and pack with the order).
 * "Print / Save as PDF" uses the browser's print dialog, where "Save as PDF" is a destination on every
 * modern browser, so no PDF library is needed.
 */
export function OrderReceipt({ back }: { back: string }) {
  const { id } = useParams();
  const { data: o, isLoading, error } = useQuery({ queryKey: ["order", id], queryFn: () => get<Order>(orders(`/orders/${id}`)) });
  if (isLoading) return <Skeleton className="mx-auto h-[600px] max-w-2xl rounded-xl" />;
  if (error || !o) return <ErrorState message={errorMessage(error, "Order not found")} />;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link to={`${back}/${o.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Back to order</Link>
        <Button onClick={() => window.print()}><Printer />Print / Save as PDF</Button>
      </div>
      <article className="print-area rounded-2xl border border-slate-200 bg-white p-6 text-slate-800 shadow-card sm:p-10" aria-label={`Receipt for order ${o.order_number}`}>
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div><Logo /><p className="mt-2 text-xs text-slate-500">Biliran's local marketplace</p></div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Order receipt</p>
            <p className="font-mono text-lg font-bold text-[#142B4A]">{o.order_number}</p>
            <p className="text-xs text-slate-500">{formatDate(o.created_at, true)}</p>
          </div>
        </header>
        <section className="grid gap-4 border-b border-slate-200 py-5 text-sm sm:grid-cols-2">
          <div><p className="text-xs font-semibold uppercase text-slate-500">Sold by</p><p className="font-semibold text-[#142B4A]">{o.store_name}</p></div>
          <div><p className="text-xs font-semibold uppercase text-slate-500">Customer</p><p className="font-semibold text-[#142B4A]">{o.customer_name}</p>{o.customer_phone && <p>{o.customer_phone}</p>}</div>
          <div><p className="text-xs font-semibold uppercase text-slate-500">{o.fulfillment_type === "delivery" ? "Deliver to" : "Fulfilment"}</p><p>{o.fulfillment_type === "delivery" ? o.delivery_address : `Pickup at ${o.store_name}`}</p>{o.notes && <p className="mt-1 text-xs text-slate-500">Instructions: {o.notes}</p>}</div>
          <div><p className="text-xs font-semibold uppercase text-slate-500">Status</p><p>{o.status_label}</p></div>
        </section>
        <table className="mt-5 w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500"><th className="pb-2 font-semibold">Item</th><th className="pb-2 text-right font-semibold">Qty</th><th className="pb-2 text-right font-semibold">Price</th><th className="pb-2 text-right font-semibold">Amount</th></tr></thead>
          <tbody>
            {o.items?.map((i) => (
              <tr key={i.id} className="border-b border-slate-100"><td className="py-2 pr-2">{i.product_name}<span className="block font-mono text-[11px] text-slate-400">{i.sku}</span></td><td className="num py-2 text-right">{i.quantity}</td><td className="num py-2 text-right">{formatPeso(i.unit_price)}</td><td className="num py-2 text-right font-medium">{formatPeso(i.line_total)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto mt-4 w-full max-w-xs space-y-1.5 text-sm">
          <p className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(o.subtotal)}</span></p>
          <p className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(o.delivery_fee)}</span></p>
          <p className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#142B4A]"><span>Total</span><span className="num">{formatPeso(o.total)}</span></p>
        </div>
        <section className="mt-6 rounded-xl bg-slate-50 p-4 text-sm">
          <p><span className="text-slate-500">Payment:</span> <b>{paymentLabel(o.payment?.method)}</b> · {titleCase(o.payment?.status ?? "unpaid")}{o.payment?.reference ? <> · Ref <span className="font-mono">{o.payment.reference}</span></> : null}</p>
        </section>
        <footer className="mt-8 text-center text-xs text-slate-400">Thank you for shopping local with StockSync.</footer>
      </article>
    </div>
  );
}
