import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, CreditCard, Search } from "lucide-react";
import { errorMessage, get, orders } from "@/services/api";
import type { PaymentEvent } from "@/types";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatCard, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { PaymentHistory } from "@/components/PaymentHistory";
import { cn, formatDate, formatPeso, paymentLabel } from "@/utils/format";

/*
 * Payments across the marketplace, for administrators. Read-only on purpose: the money goes straight to
 * each store, so only the store can confirm it arrived. Admins monitor, review references and history.
 */

interface PaymentRow {
  order_id: number; order_number: string; store_name: string; customer_name: string; method: string; amount: number;
  order_total: number; amount_matches: boolean; status: string; verified: boolean; reference: string | null;
  order_status: string; order_status_label: string; created_at: string; updated_at: string;
}
interface PaymentPage { items: PaymentRow[]; total: number; page: number; page_size: number; status_counts: Record<string, number> }

const TABS = {
  review: "pending_verification",
  awaiting: "awaiting_payment,unpaid",
  paid: "paid",
  problems: "payment_rejected,refund_pending",
  closed: "void,expired",
  all: "",
} as const;
type Tab = keyof typeof TABS;

export function AdminPayments() {
  const [tab, setTab] = useState<Tab>("review");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["payments", "admin", tab, q, page], placeholderData: keepPreviousData,
    queryFn: () => get<PaymentPage>(orders("/manage/payments"), { status: TABS[tab] || undefined, q: q || undefined, page, page_size: 25 }),
  });
  const sc = data?.status_counts;
  const n = (t: Tab) => (sc ? (t === "all" ? Object.values(sc).reduce((a, b) => a + b, 0) : TABS[t].split(",").reduce((a, s) => a + (sc[s] ?? 0), 0)) : undefined);
  return (
    <div>
      <PageHeader title="Payments" description="Every order's payment, as recorded by the server. Stores confirm GCash, Maya and bank payments against their own accounts and record cash when they collect it; this page is for monitoring." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Waiting for store check" value={n("review") ?? "…"} hint="reference sent by customer" />
        <StatCard label="Not paid yet" value={n("awaiting") ?? "…"} hint="awaiting payment or cash due" />
        <StatCard label="Confirmed paid" value={sc?.paid ?? "…"} hint="verified by the store" />
        <StatCard label="Needs attention" value={n("problems") ?? "…"} hint="not found or refund due" />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); setOpen(null); }} items={[
          { value: "review", label: "Checking", count: n("review") }, { value: "awaiting", label: "Not paid yet", count: n("awaiting") },
          { value: "paid", label: "Paid", count: n("paid") }, { value: "problems", label: "Not found / refunds", count: n("problems") },
          { value: "closed", label: "Cancelled / expired", count: n("closed") }, { value: "all", label: "All", count: n("all") }]} />
        <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Order #, store, customer or reference" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search payments" /></div>
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton cols={7} /> : data?.items.length ? (
          <>
            <Table head={["Order", "Store", "Method", "Amount", "Reference", "Payment", "Updated", ""]}>
              {data.items.map((p) => (
                <Fragment key={p.order_id}>
                  <tr className={cn("transition hover:bg-slate-50/60", open === p.order_id && "bg-emerald-50/40")}>
                    <Td><Link to={`/admin/orders/${p.order_id}`} className="font-mono text-xs font-semibold text-primary hover:underline">{p.order_number}</Link><p className="text-xs text-slate-500">{p.customer_name} · {p.order_status_label}</p></Td>
                    <Td className="text-sm">{p.store_name}</Td>
                    <Td className="text-sm">{paymentLabel(p.method)}</Td>
                    <Td className="num">{formatPeso(p.amount)}{!p.amount_matches && <span className="ml-1 inline-flex items-center gap-0.5 text-xs font-semibold text-red-600" title={`Order total ${formatPeso(p.order_total)}`}><AlertTriangle className="h-3 w-3" />mismatch</span>}</Td>
                    <Td className="font-mono text-xs">{p.reference ?? <span className="font-sans text-slate-400">—</span>}</Td>
                    <Td><StatusBadge status={p.status} /></Td>
                    <Td className="whitespace-nowrap text-xs text-slate-500">{formatDate(p.updated_at, true)}</Td>
                    <Td><button type="button" onClick={() => setOpen(open === p.order_id ? null : p.order_id)} aria-expanded={open === p.order_id} aria-label={`Payment history for ${p.order_number}`}
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-heading"><ChevronDown className={cn("h-4 w-4 transition-transform", open === p.order_id && "rotate-180")} /></button></Td>
                  </tr>
                  {open === p.order_id && <tr><td colSpan={8} className="bg-slate-50/60 px-5 py-4"><HistoryFor orderId={p.order_id} /></td></tr>}
                </Fragment>
              ))}
            </Table>
            <Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} />
          </>
        ) : <EmptyState icon={CreditCard} title="No payments in this view" />}
      </Card>
    </div>
  );
}

function HistoryFor({ orderId }: { orderId: number }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["payments", "history", orderId], queryFn: () => get<PaymentEvent[]>(orders(`/manage/payments/${orderId}/history`)) });
  if (isLoading) return <Skeleton className="h-16 w-full" />;
  if (error) return <ErrorState message={errorMessage(error)} />;
  if (!data?.length) return <p className="text-xs text-slate-500">No recorded changes yet. Payment history is kept for changes made from now on; older orders show only their current status.</p>;
  return <PaymentHistory events={data} compact />;
}
