import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, ClipboardCheck, Clock, MapPin, Package, PackageCheck, PartyPopper, Phone, Receipt, RotateCcw, ShoppingCart, Star, Store as StoreIcon, Truck, XCircle } from "lucide-react";
import { errorMessage, get, identity, orders, post } from "@/services/api";
import type { Cart, Order, Review, Store } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { flyToCart, showCartToast } from "@/components/CartFeedback";
import { EmptyState, ErrorState, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { ProductImage, illustration } from "@/components/ProductImage";
import { needsReference } from "@/components/PaymentMethods";
import { Stars } from "@/components/shop";
import { CategoryGrid } from "@/components/CategoryTiles";
import { MarketplaceView, ProductDetailView, StoreDetailView } from "@/components/marketplace";
import { StoreDirectoryView } from "@/components/directory/StoreDirectory";
import { cn, formatDate, formatPeso, titleCase } from "@/utils/format";
import { paymentLabel } from "@/utils/format";
import { PaymentHistory } from "@/components/PaymentHistory";

export const CustomerMarketplace = () => <MarketplaceView base="/app/products" />;
export const CustomerSearch = () => <MarketplaceView base="/app/products" title="Search Products" />;
export const CustomerProduct = () => <ProductDetailView base="/app/products" storeBase="/app/stores" listBase="/app/marketplace" homeHref="/app" />;
export const CustomerStores = () => <StoreDirectoryView base="/app/stores" title="Store Directory" productsHref="/app/marketplace" />;
export const CustomerStore = () => <StoreDetailView productBase="/app/products" back="/app/stores" />;

const useMyOrders = () => useQuery({ queryKey: ["orders", "mine"], queryFn: () => get<Order[]>(orders("/orders/mine")) });

export function CustomerCategories() {
  return (
    <div>
      <PageHeader title="Categories" description="Browse products by category across all stores." />
      <CategoryGrid linkBase="/app/marketplace" />
    </div>
  );
}

/* ------------------------------------------------------------------ my orders */

/** Status families and their colours: active blue, processing purple, ready / on the way orange, completed green, closed red. */
const STATUS_FAMILY: Record<string, { color: string; label: string }> = {
  pending: { color: "#2563EB", label: "Active" }, confirmed: { color: "#2563EB", label: "Active" },
  preparing: { color: "#8B5CF6", label: "Processing" },
  ready_for_pickup: { color: "#D97706", label: "Ready" }, out_for_delivery: { color: "#D97706", label: "On the way" },
  completed: { color: "#059669", label: "Completed" },
  cancelled: { color: "#E5484D", label: "Cancelled" }, rejected: { color: "#E5484D", label: "Rejected" },
};
const CANCELLABLE = ["pending", "confirmed"];
type OrderTab = "all" | "active" | "completed" | "closed";
const inTab = (t: OrderTab, o: Order) => t === "all" ? true : t === "completed" ? o.status === "completed" : t === "closed" ? ["cancelled", "rejected"].includes(o.status) : !["completed", "cancelled", "rejected"].includes(o.status);

export function MyOrders() {
  const [tab, setTab] = useState<OrderTab>("all");
  const { data, isLoading, error } = useMyOrders();
  const { data: stores } = useQuery({ queryKey: ["stores", "", "", ""], queryFn: () => get<Store[]>(identity("/stores")), staleTime: 5 * 60_000 });
  const logos = new Map((stores ?? []).map((s) => [s.id, s.logo_url]));
  const rows = data?.filter((o) => inTab(tab, o)) ?? [];
  const count = (t: OrderTab) => data ? data.filter((o) => inTab(t, o)).length : undefined;
  return (
    <div>
      <PageHeader title="My Orders" description="Track your purchases, monitor delivery progress, and manage your orders in one place." />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? (
        <div className="space-y-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}</div>
      ) : !data?.length ? (
        <Card className="overflow-hidden">
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div className="relative mb-2">
              <span className="absolute inset-0 m-auto h-36 w-36 rounded-full bg-gradient-to-br from-emerald-100 to-lime-100 blur-xl" aria-hidden />
              <img src={illustration("empty-orders")} alt="" aria-hidden className="relative h-36 w-36 drop-shadow-xl" />
            </div>
            <h2 className="text-2xl font-bold">No orders yet!</h2>
            <p className="mt-2 max-w-md text-slate-500">Your shopping journey starts here. Explore local stores and discover products you'll love.</p>
            <Button size="lg" variant="accent" className="mt-6" asChild><Link to="/app/marketplace"><ShoppingCart />Start Shopping</Link></Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="mb-5"><Tabs value={tab} onChange={setTab} items={[{ value: "all", label: "All Orders", count: count("all") }, { value: "active", label: "Active", count: count("active") }, { value: "completed", label: "Completed", count: count("completed") }, { value: "closed", label: "Cancelled / Rejected", count: count("closed") }]} /></div>
          {rows.length ? <div className="space-y-4">{rows.map((o) => <OrderCard key={o.id} o={o} logo={logos.get(o.store_id)} />)}</div>
            : <Card><EmptyState icon={Package} title={tab === "active" ? "No active orders right now" : tab === "completed" ? "No completed orders yet" : "Nothing cancelled or rejected"} description="Orders appear here as their status changes." /></Card>}
        </>
      )}
    </div>
  );
}

type OrderItemRow = NonNullable<Order["items"]>[number];

function OrderCard({ o, logo }: { o: Order; logo?: string | null }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [details, setDetails] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const fam = STATUS_FAMILY[o.status] ?? { color: "#64748B", label: o.status_label };
  const items = (o.items ?? []) as OrderItemRow[];
  const cancel = useMutation({
    mutationFn: () => post<Order>(orders(`/orders/${o.id}/cancel`), { reason: "Cancelled by customer" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["orders"] }); setCancelOpen(false); toast.success("Order cancelled. Reserved items were released."); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  // Buy again: put every item of this order back in the cart (each is checked against current stock).
  const again = useMutation({
    mutationFn: async (from: Element | null) => {
      let cart: Cart | undefined; const failed: string[] = [];
      for (const i of items) {
        try { cart = await post<Cart>(orders("/cart/items"), { store_product_id: i.store_product_id, quantity: i.quantity }); }
        catch (e) { failed.push(`${i.product_name}: ${errorMessage(e)}`); }
      }
      return { cart, failed, from };
    },
    onSuccess: ({ cart, failed, from }) => {
      if (cart) { qc.setQueryData(["cart"], cart); flyToCart(from); showCartToast(failed.length ? `${items.length - failed.length} of ${items.length} items added to your cart.` : `Items from ${o.store_name} added to your cart!`); }
      failed.forEach((f) => toast.error(f));
    },
  });
  return (
    <Card data-fly-source className="overflow-hidden transition hover:shadow-lift">
      <div className="h-1" style={{ background: fam.color }} aria-hidden />
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy font-display text-sm font-bold text-white">{logo ? <img src={logo} alt="" className="h-full w-full object-cover" /> : o.store_name[0]}</span>
        <div className="min-w-0 flex-1">
          <Link to={`/app/stores/${o.store_id}`} className="block truncate font-semibold text-heading hover:text-primary">{o.store_name}</Link>
          <p className="text-xs text-slate-500"><span className="font-mono">{o.order_number}</span> · {formatDate(o.created_at, true)} · {o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ color: fam.color, background: `${fam.color}14`, boxShadow: `inset 0 0 0 1px ${fam.color}33` }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: fam.color }} />{o.status_label}
        </span>
      </div>
      <div className="divide-y divide-slate-100 px-4 sm:px-5">
        {items.slice(0, 2).map((i) => (
          <div key={i.id} className="flex items-center gap-3 py-3">
            <div className="aspect-square h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.product_name} compact /></div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-heading">{i.product_name}</p><p className="num text-xs text-slate-500">{i.quantity} × {formatPeso(i.unit_price)}</p></div>
            <p className="num text-sm font-semibold text-heading">{formatPeso(i.line_total)}</p>
          </div>
        ))}
        {items.length > 2 && <button type="button" onClick={() => setDetails(true)} className="w-full py-2 text-left text-xs font-medium text-primary hover:underline">+ {items.length - 2} more item{items.length - 2 === 1 ? "" : "s"}</button>}
      </div>
      <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span>Payment: <b className="font-medium text-slate-700">{paymentLabel(o.payment?.method)}</b> <StatusBadge status={o.payment?.status ?? "unpaid"} className="ml-1" /></span>
          <span className="text-sm">Total <b className="num font-display text-base text-heading">{formatPeso(o.total)}</b></span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setDetails(true)}>View Details</Button>
          {!["completed", "cancelled", "rejected"].includes(o.status) && <Button size="sm" onClick={() => nav(`/app/orders/${o.id}`)}><Truck />Track Order</Button>}
          {CANCELLABLE.includes(o.status) && <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setCancelOpen(true)}>Cancel Order</Button>}
          {["completed", "cancelled", "rejected"].includes(o.status) && items.length > 0 && <Button size="sm" variant="accent" loading={again.isPending} onClick={(e) => again.mutate(e.currentTarget.closest("[data-fly-source]"))}><RotateCcw />Buy Again</Button>}
        </div>
      </div>
      <Dialog open={details} onOpenChange={setDetails} title={`Order ${o.order_number}`} description={`${o.store_name} · ${formatDate(o.created_at, true)}`} size="lg"
        footer={<><Button variant="outline" onClick={() => setDetails(false)}>Close</Button><Button asChild><Link to={`/app/orders/${o.id}`}><Truck />Track order</Link></Button></>}>
        <div className="space-y-4">
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {items.map((i) => (
              <div key={i.id} className="flex items-center gap-3 px-3 py-2.5">
                <div className="aspect-square h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.product_name} compact /></div>
                <p className="min-w-0 flex-1 truncate text-sm text-heading">{i.product_name} <span className="num text-slate-500">× {i.quantity}</span></p>
                <p className="num text-sm font-semibold">{formatPeso(i.line_total)}</p>
              </div>
            ))}
          </div>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(o.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(o.delivery_fee)}</span></div>
            <div className="flex justify-between font-display text-base font-bold text-heading"><span>Total</span><span className="num">{formatPeso(o.total)}</span></div>
          </div>
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{o.fulfillment_type === "delivery" ? "Delivery" : `Pickup at ${o.store_name}`} · Payment: {paymentLabel(o.payment?.method)} ({titleCase(o.payment?.status ?? "unpaid")})</p>
        </div>
      </Dialog>
      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Cancel this order?" description="Reserved items will be released back to the store." confirmLabel="Cancel order" destructive loading={cancel.isPending} onConfirm={() => cancel.mutate()} />
    </Card>
  );
}

const STEPS = { pickup: ["pending", "confirmed", "preparing", "ready_for_pickup", "completed"], delivery: ["pending", "confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "completed"] };
const STEP_LABEL: Record<string, string> = { pending: "Order placed", confirmed: "Order confirmed", preparing: "Preparing order", ready_for_pickup: "Ready for pickup", out_for_delivery: "Out for delivery", completed: "Completed" };
const DELIVERY_STEP_LABEL: Record<string, string> = { ...STEP_LABEL, ready_for_pickup: "Ready for delivery", completed: "Delivered" };
const STEP_ICON: Record<string, typeof Clock> = { pending: ClipboardCheck, confirmed: CheckCircle2, preparing: Package, ready_for_pickup: StoreIcon, out_for_delivery: Truck, completed: PartyPopper };

/** Connected progress timeline. Only steps the order really reached are coloured; times come from its history. */
export function OrderTimeline({ order }: { order: Order }) {
  const steps = STEPS[order.fulfillment_type];
  const failed = ["cancelled", "rejected"].includes(order.status);
  const at = (s: string) => order.history?.find((h) => h.status === s)?.created_at;
  const reachedIdx = failed ? Math.max(-1, ...steps.map((s, i) => (at(s) ? i : -1))) : steps.indexOf(order.status);
  return (
    <ol>
      {steps.map((s, i) => {
        const done = i <= reachedIdx;
        const current = !failed && i === reachedIdx && order.status !== "completed";
        const color = (STATUS_FAMILY[s] ?? STATUS_FAMILY.pending).color;
        const Icon = STEP_ICON[s];
        const last = i === steps.length - 1 && !failed;
        if (failed && i > reachedIdx) return null;
        return (
          <li key={s} className="relative flex gap-3.5 pb-6 last:pb-0">
            {!last && <span className="absolute left-[17px] top-9 h-[calc(100%-2.25rem)] w-0.5 rounded-full" style={{ background: done && (i < reachedIdx || failed) ? color : "rgb(var(--c-slate-200))" }} aria-hidden />}
            <span className={cn("relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full ring-4 ring-card transition", current && "animate-pulse")}
              style={done ? { background: color, color: "#fff" } : { background: "rgb(var(--c-slate-100))", color: "rgb(var(--c-slate-400))" }}>
              <Icon className="h-4 w-4" />
            </span>
            <div className="pt-1.5">
              <p className={cn("text-sm font-semibold", done ? "text-heading" : "text-slate-400")}>{(order.fulfillment_type === "delivery" ? DELIVERY_STEP_LABEL : STEP_LABEL)[s]}{current && <span className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase" style={{ color, background: `${color}1A` }}>Now</span>}</p>
              {at(s) ? <p className="num text-xs text-slate-500">{formatDate(at(s), true)}</p> : !done && <p className="text-xs text-slate-400">Waiting</p>}
            </div>
          </li>
        );
      })}
      {failed && (
        <li className="relative flex gap-3.5">
          <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full text-white ring-4 ring-card" style={{ background: "#E5484D" }}><XCircle className="h-4 w-4" /></span>
          <div className="pt-1.5"><p className="text-sm font-semibold text-red-700">{order.status_label}</p>{order.status_reason && <p className="text-xs text-slate-500">{order.status_reason}</p>}{at(order.status) && <p className="num text-xs text-slate-500">{formatDate(at(order.status), true)}</p>}</div>
        </li>
      )}
    </ol>
  );
}

/** One plain sentence at the top of the tracking page: what is happening now. */
function StatusHero({ order: o }: { order: Order }) {
  const pickup = o.fulfillment_type === "pickup";
  const map: Record<string, { icon: typeof Clock; title: string; text: string; tone: string }> = {
    pending: { icon: Clock, title: "Waiting for the store", text: `${o.store_name} will confirm your order soon.`, tone: "border-amber-200 bg-amber-50 text-amber-900" },
    confirmed: { icon: CheckCircle2, title: "Order confirmed", text: `${o.store_name} accepted your order and will start preparing it.`, tone: "border-sky-200 bg-sky-50 text-sky-900" },
    preparing: { icon: Package, title: "Being prepared", text: `${o.store_name} is packing your items.`, tone: "border-sky-200 bg-sky-50 text-sky-900" },
    ready_for_pickup: pickup ? { icon: StoreIcon, title: "Ready for pickup", text: `Your order is waiting at ${o.store_name}. Tap "Order received" once you have it.`, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" }
      : { icon: Package, title: "Ready for delivery", text: `${o.store_name} has packed your order and will send it out soon.`, tone: "border-sky-200 bg-sky-50 text-sky-900" },
    out_for_delivery: { icon: Truck, title: "Out for delivery", text: `On its way to ${o.delivery_address ?? "you"}. Tap "Order received" when it arrives.`, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
    completed: { icon: CheckCircle2, title: pickup ? "Picked up" : "Delivered", text: "This order is complete. Thank you for shopping local!", tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
    cancelled: { icon: XCircle, title: "Order cancelled", text: o.status_reason ?? "Reserved items were released back to the store.", tone: "border-slate-200 bg-slate-50 text-slate-700" },
    rejected: { icon: XCircle, title: "Order declined by the store", text: o.status_reason ?? "The store could not fulfil this order.", tone: "border-red-200 bg-red-50 text-red-900" },
  };
  const s = map[o.status];
  if (!s) return null;
  const Icon = s.icon;
  return (
    <div className={cn("mb-6 flex items-start gap-3 rounded-xl border px-4 py-3.5", s.tone)} role="status">
      <Icon className="mt-0.5 h-5 w-5 shrink-0" />
      <div><p className="font-semibold">{s.title}</p><p className="text-sm opacity-90">{s.text}</p></div>
    </div>
  );
}

export function OrderTracking() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [receivedOpen, setReceivedOpen] = useState(false);
  const [rate, setRate] = useState<{ itemId: number; name: string } | null>(null);
  const { data: o, isLoading, error } = useQuery({ queryKey: ["order", id], queryFn: () => get<Order>(orders(`/orders/${id}`)), refetchInterval: 30_000 });
  const reviews = useQuery({ queryKey: ["order-reviews", id], enabled: o?.status === "completed", queryFn: () => get<Record<string, Review>>(orders(`/orders/${id}/reviews`)) });
  const done = (r: Order, msg: string) => { qc.setQueryData(["order", id], r); qc.invalidateQueries({ queryKey: ["orders"] }); toast.success(msg); };
  const cancel = useMutation({ mutationFn: () => post<Order>(orders(`/orders/${id}/cancel`), { reason: "Cancelled by customer" }), onSuccess: (r) => { setCancelOpen(false); done(r, "Order cancelled. Reserved items were released."); }, onError: (e) => toast.error(errorMessage(e)) });
  const received = useMutation({ mutationFn: () => post<Order>(orders(`/orders/${id}/received`)), onSuccess: (r) => { setReceivedOpen(false); done(r, "Thanks! Your order is marked as received."); }, onError: (e) => toast.error(errorMessage(e)) });
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (error || !o) return <ErrorState message={errorMessage(error, "Order not found")} />;
  return (
    <div>
      <Link to="/app/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />My orders</Link>
      <PageHeader title={`Order ${o.order_number}`} description={<>Placed {formatDate(o.created_at, true)} at <b>{o.store_name}</b></>}
        actions={<>
          <StatusBadge status={o.status} />
          {o.can_confirm_received && <Button variant="accent" onClick={() => setReceivedOpen(true)}><PackageCheck />Order received</Button>}
          <Button variant="outline" asChild><Link to={`/app/orders/${o.id}/receipt`}><Receipt />Receipt</Link></Button>
          {o.can_cancel && <Button variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setCancelOpen(true)}>Cancel order</Button>}
        </>} />
      <StatusHero order={o} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Items</CardTitle><Badge tone={o.reservation_status === "reserved" ? "blue" : "gray"}>Stock {o.reservation_status}</Badge></CardHeader>
            <div className="divide-y divide-slate-100">
              {o.items?.map((i) => {
                const r = reviews.data?.[String(i.id)];
                return (
                  <div key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="aspect-square h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.product_name} compact /></div>
                    <div className="min-w-0 flex-1">
                      <Link to={`/app/products/${i.store_product_id}`} className="font-medium text-heading hover:text-primary">{i.product_name}</Link>
                      <p className="num text-xs text-slate-500">{i.quantity} × {formatPeso(i.unit_price)}</p>
                      {r && <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500"><Stars value={r.rating} />You rated this</p>}
                    </div>
                    <p className="num font-semibold text-heading">{formatPeso(i.line_total)}</p>
                    {o.status === "completed" && <Button size="sm" variant={r ? "ghost" : "outline"} onClick={() => setRate({ itemId: i.id, name: i.product_name })}><Star />{r ? "Edit review" : "Rate"}</Button>}
                  </div>
                );
              })}
            </div>
            <div className="space-y-1.5 border-t border-slate-100 px-5 py-4 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(o.subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(o.delivery_fee)}</span></div>
              <div className="flex justify-between font-display text-lg font-bold text-heading"><span>Total</span><span className="num">{formatPeso(o.total)}</span></div>
            </div>
          </Card>
          <PaymentCard o={o} onUpdated={(r) => done(r, "Reference sent. The store will check your payment.")} />
        </div>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Tracking</CardTitle><span className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" />live</span></CardHeader><CardContent><OrderTimeline order={o} /></CardContent></Card>
          <Card><CardHeader><CardTitle>{o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              {o.fulfillment_type === "delivery" ? <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-slate-400" />{o.delivery_address}</p> : <p className="flex gap-2"><StoreIcon className="h-4 w-4 shrink-0 text-slate-400" />Pick up at {o.store_name}</p>}
              {o.customer_phone && <p className="flex gap-2"><Phone className="h-4 w-4 shrink-0 text-slate-400" />{o.customer_phone}</p>}
              {o.notes && <p className="rounded-lg bg-slate-50 p-2 text-xs">Instructions: {o.notes}</p>}
            </CardContent></Card>
        </div>
      </div>
      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Cancel this order?" description="Reserved items will be released back to the store." confirmLabel="Cancel order" destructive loading={cancel.isPending} onConfirm={() => cancel.mutate()} />
      <ConfirmDialog open={receivedOpen} onOpenChange={setReceivedOpen} title="Did you receive this order?" description="Confirm only once you have all the items. The order will be marked as completed." confirmLabel="Yes, I received it" loading={received.isPending} onConfirm={() => received.mutate()} />
      {rate && <ReviewDialog orderId={o.id} itemId={rate.itemId} name={rate.name} existing={reviews.data?.[String(rate.itemId)]} onClose={() => setRate(null)} />}
    </div>
  );
}

/** Payment method, status and (for GCash / Maya / bank) the reference number the store checks. */
function PaymentCard({ o, onUpdated }: { o: Order; onUpdated: (r: Order) => void }) {
  const p = o.payment;
  const [ref, setRef] = useState(p?.reference ?? "");
  const submit = useMutation({ mutationFn: () => post<Order>(orders(`/orders/${o.id}/payment-reference`), { reference: ref.trim() }), onSuccess: onUpdated, onError: (e) => toast.error(errorMessage(e)) });
  if (!p) return null;
  const editable = needsReference(p.method) && ["awaiting_payment", "pending_verification", "payment_rejected"].includes(p.status) && !["cancelled", "rejected"].includes(o.status);
  return (
    <Card>
      <CardHeader><CardTitle>Payment</CardTitle><StatusBadge status={p.status} /></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="flex justify-between"><span className="text-slate-500">Method</span><b className="text-heading">{paymentLabel(p.method)}</b></p>
        {p.reference && <p className="flex justify-between"><span className="text-slate-500">Reference</span><span className="font-mono text-heading">{p.reference}</span></p>}
        {p.method === "cash" && p.status === "unpaid" && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Pay <b className="num">{formatPeso(o.total)}</b> in cash {o.fulfillment_type === "delivery" ? "when your order arrives" : "when you pick it up"}. The store records it as paid when they receive the cash.</p>}
        {p.status === "paid" && <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{p.method === "cash" ? "The store recorded your cash payment." : "The store confirmed your payment in its account."}</p>}
        {p.status === "refund_pending" && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">This order was cancelled after your payment was confirmed. The store owes you a refund; contact them if you haven't received it.</p>}
        {p.status === "expired" && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">The store did not confirm this order in time, so it was cancelled. If you already sent money, contact the store for a refund.</p>}
        {p.status === "payment_rejected" && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700" role="alert">The store couldn't find this payment. Check the reference number and send it again, or contact the store.</p>}
        {editable && (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (ref.trim().length >= 4) submit.mutate(); }}>
            <Field label={p.status === "awaiting_payment" ? "Enter your payment reference number" : "Update reference number"} htmlFor="payref" hint={`Send ${formatPeso(o.total)} to ${o.store_name}, then type the reference from your ${paymentLabel(p.method)} receipt.`}>
              <div className="flex gap-2"><Input id="payref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. 1234 567 890" maxLength={64} /><Button type="submit" loading={submit.isPending} disabled={ref.trim().length < 4}>Send</Button></div>
            </Field>
          </form>
        )}
        {p.status === "pending_verification" && <p className="text-xs text-slate-500">The store is checking your payment. Sending a reference does not mark the order paid: it shows as paid only after the store finds the money in its account.</p>}
        <PaymentHistory events={o.payment_history} />
      </CardContent>
    </Card>
  );
}

function ReviewDialog({ orderId, itemId, name, existing, onClose }: { orderId: number; itemId: number; name: string; existing?: Review; onClose: () => void }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [comment, setComment] = useState(existing?.comment ?? "");
  const m = useMutation({
    mutationFn: () => post(orders(`/orders/${orderId}/reviews`), { order_item_id: itemId, rating, comment: comment.trim() || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["order-reviews"] }); qc.invalidateQueries({ queryKey: ["reviews"] }); qc.invalidateQueries({ queryKey: ["my-reviews"] }); toast.success("Thanks for your review!"); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={existing ? "Edit your review" : "Rate this item"} description={name}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!rating} loading={m.isPending} onClick={() => m.mutate()}>Submit review</Button></>}>
      <div className="space-y-4">
        <div className="flex justify-center gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="p-1 transition hover:scale-110">
              <Star className={cn("h-9 w-9", n <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300")} />
            </button>
          ))}
        </div>
        <p className="text-center text-sm font-medium text-slate-600">{["Tap a star to rate", "Poor", "Fair", "Good", "Very good", "Excellent"][rating]}</p>
        <Field label="Your review (optional)" htmlFor="rv"><Textarea id="rv" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What did you like? How was the quality and freshness?" /></Field>
        <p className="text-xs text-slate-500">Your first name and last initial are shown with your review.</p>
      </div>
    </Dialog>
  );
}
