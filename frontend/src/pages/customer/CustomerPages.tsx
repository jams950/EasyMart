import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bell, CheckCircle2, Circle, Clock, MapPin, Minus, Package, Plus, Search, ShoppingCart, Store as StoreIcon, Trash2, Truck, XCircle } from "lucide-react";
import { analytics, api, del, errorMessage, get, orders, patch, post } from "@/services/api";
import type { Cart, Notification, Order } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Skeleton, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { ProductImage } from "@/components/ProductImage";
import { CategoryGrid, CategoryRail } from "@/components/CategoryTiles";
import { LivePriceNote, MarketplaceView, ProductDetailView, StoreDetailView, StoreDirectoryView } from "@/components/marketplace";
import { cn, formatDate, formatPeso, timeAgo } from "@/utils/format";
import { paymentLabel } from "@/utils/format";

export const CustomerMarketplace = () => <MarketplaceView base="/app/products" />;
export const CustomerSearch = () => <MarketplaceView base="/app/products" title="Search Products" />;
export const CustomerProduct = () => <ProductDetailView base="/app/products" storeBase="/app/stores" />;
export const CustomerStores = () => <StoreDirectoryView base="/app/stores" title="Store Directory" />;
export const CustomerStore = () => <StoreDetailView productBase="/app/products" back="/app/stores" />;

const useMyOrders = () => useQuery({ queryKey: ["orders", "mine"], queryFn: () => get<Order[]>(orders("/orders/mine")) });

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function CustomerOverview() {
  const { me } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const { data: list, isLoading } = useMyOrders();
  const { data: cart } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const { data: notes } = useQuery({ queryKey: ["notifications", "overview"], queryFn: () => get<{ unread: number; items: Notification[] }>(analytics("/notifications"), { limit: 5 }) });
  const active = list?.filter((o) => !["completed", "cancelled", "rejected"].includes(o.status)) ?? [];
  const recentStores = [...new Map((list ?? []).filter((o) => o.status === "completed").map((o) => [o.store_id, o.store_name])).entries()].slice(0, 4);
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-navy px-5 py-6 text-white sm:px-8 sm:py-8">
        <div className="grid-bg absolute inset-0 opacity-20" aria-hidden />
        <div className="relative">
          <p className="text-sm text-emerald-300">{greeting()}, {me!.user.full_name.split(" ")[0]}</p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">What do you need today?</h1>
          <form className="mt-5 flex max-w-2xl gap-2" onSubmit={(e) => { e.preventDefault(); nav(`/app/marketplace${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`); }}>
            <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every store near you" className="h-12 border-0 pl-9 text-ink" aria-label="Search products" /></div>
            <Button type="submit" variant="accent" size="lg" className="h-12">Search</Button>
          </form>
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            <Link to="/app/cart" className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 hover:bg-white/20"><ShoppingCart className="h-3.5 w-3.5" /><span className="num">{cart?.item_count ?? 0}</span> in cart</Link>
            <Link to="/app/orders" className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 hover:bg-white/20"><Package className="h-3.5 w-3.5" /><span className="num">{active.length}</span> active order{active.length === 1 ? "" : "s"}</Link>
            {!!notes?.unread && <Link to="/app/notifications" className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/90 px-3 py-1.5 font-semibold hover:bg-emerald-500"><Bell className="h-3.5 w-3.5" /><span className="num">{notes.unread}</span> new</Link>}
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between"><h2 className="text-lg font-bold">Shop by category</h2><Button variant="link" size="sm" asChild><Link to="/app/categories">See all</Link></Button></div>
        <CategoryRail linkBase="/app/marketplace" />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Active orders</CardTitle><Button variant="link" size="sm" asChild><Link to="/app/orders">View all</Link></Button></CardHeader>
          {isLoading ? <TableSkeleton rows={3} /> : active.length ? (
            <div className="divide-y divide-slate-100">{active.slice(0, 5).map((o) => (
              <Link key={o.id} to={`/app/orders/${o.id}`} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sky-soft text-navy">{o.fulfillment_type === "delivery" ? <Truck className="h-5 w-5" /> : <StoreIcon className="h-5 w-5" />}</span>
                <div className="min-w-0 flex-1"><p className="font-medium text-navy">{o.store_name}</p><p className="truncate text-sm text-slate-500">{o.order_number} · {o.item_count} item(s) · <span className="num">{formatPeso(o.total)}</span></p></div>
                <StatusBadge status={o.status} />
              </Link>))}</div>
          ) : <EmptyState icon={Package} title="No active orders" description="When you place an order, you can track it here." action={<Button asChild><Link to="/app/marketplace">Start shopping</Link></Button>} />}
        </Card>
        <div className="space-y-6">
          {recentStores.length > 0 && <Card>
            <CardHeader><CardTitle>Order again from</CardTitle></CardHeader>
            <div className="divide-y divide-slate-100">{recentStores.map(([id, name]) => (
              <Link key={id} to={`/app/stores/${id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-navy text-sm font-bold text-white">{name[0]}</span><span className="text-sm font-medium text-navy">{name}</span>
              </Link>))}</div>
          </Card>}
          <Card>
            <CardHeader><CardTitle>Recent notifications</CardTitle><Button variant="link" size="sm" asChild><Link to="/app/notifications">All</Link></Button></CardHeader>
            {notes?.items.length ? <div className="divide-y divide-slate-100">{notes.items.slice(0, 4).map((n) => (
              <div key={n.id} className="px-5 py-3"><p className="text-sm font-medium text-navy">{n.title}</p><p className="line-clamp-2 text-xs text-slate-500">{n.body}</p><p className="mt-1 text-[11px] text-slate-400">{timeAgo(n.created_at)}</p></div>
            ))}</div> : <EmptyState icon={Bell} title="Nothing yet" />}
          </Card>
        </div>
      </div>
    </div>
  );
}

export function CustomerCategories() {
  return (
    <div>
      <PageHeader title="Categories" description="Browse products by category across all stores." />
      <CategoryGrid linkBase="/app/marketplace" />
    </div>
  );
}

export function CartPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data, isLoading, error } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const update = useMutation({ mutationFn: ({ id, q }: { id: number; q: number }) => patch<Cart>(orders(`/cart/items/${id}`), { quantity: q }), onSuccess: (c) => qc.setQueryData(["cart"], c), onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (id: number) => del<Cart>(orders(`/cart/items/${id}`)), onSuccess: (c) => { qc.setQueryData(["cart"], c); toast.success("Removed from cart"); } });
  if (error) return <ErrorState message={errorMessage(error)} />;
  // The item currently being changed, so its buttons can't be clicked again mid-request.
  const busyId = update.isPending ? update.variables?.id : remove.isPending ? remove.variables : undefined;
  const grandTotal = data?.groups.reduce((n, g) => n + g.subtotal, 0) ?? 0;
  return (
    <div>
      <PageHeader title="Shopping Cart" description="Items are grouped by store. Each store is checked out separately so every business fulfills its own order." />
      {isLoading ? <div className="space-y-4"><Skeleton className="h-16 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div> : !data?.groups.length ? (
        <Card><EmptyState icon={ShoppingCart} title="Your cart is empty" description="Search products across local stores and add them here." action={<Button asChild><Link to="/app/marketplace">Browse products</Link></Button>} /></Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-3 shadow-card">
            <p className="text-sm text-slate-600"><b className="num text-navy">{data.item_count}</b> item{data.item_count === 1 ? "" : "s"} from <b className="num text-navy">{data.groups.length}</b> store{data.groups.length === 1 ? "" : "s"}</p>
            <p className="text-sm text-slate-600">Cart total <span className="num ml-1 font-display text-lg font-bold text-navy">{formatPeso(grandTotal)}</span></p>
          </div>
          {data.groups.map((g) => (
            <Card key={g.store_id}>
              <CardHeader>
                <Link to={`/app/stores/${g.store_id}`} className="group flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-lg bg-navy text-sm font-bold text-white">{g.store_name[0]}</span>
                  <div><CardTitle className="group-hover:text-emerald-700">{g.store_name}</CardTitle><p className="text-xs text-slate-500">{[g.offers_pickup && "Pickup", g.offers_delivery && "Delivery"].filter(Boolean).join(" · ")}</p></div></Link>
                <span className="num text-xs text-slate-500">{g.items.length} product{g.items.length === 1 ? "" : "s"}</span>
              </CardHeader>
              <div className="divide-y divide-slate-100">
                {g.items.map((it) => {
                  const busy = busyId === it.id;
                  const atMax = it.purchasable && it.quantity >= it.available_quantity;
                  return (
                    <div key={it.id} className={cn("flex gap-3 px-4 py-4 sm:items-center sm:gap-4 sm:px-5", !it.purchasable && "opacity-60", busy && "opacity-70")}>
                      <div className="aspect-square h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white sm:h-14 sm:w-14"><ProductImage src={it.image_url} name={it.name} compact /></div>
                      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium leading-snug text-navy">{it.name}</p>
                          <p className="num text-sm text-slate-500">{formatPeso(it.unit_price)} each<LivePriceNote listingId={it.store_product_id} current={it.unit_price} /></p>
                          {!it.purchasable && <p className="mt-0.5 text-xs font-medium text-red-600">No longer available</p>}
                          {it.purchasable && it.available_quantity < it.quantity && <p className="mt-0.5 text-xs font-medium text-amber-700">Only {it.available_quantity} in stock</p>}
                        </div>
                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <div className="flex items-center rounded-lg border border-slate-200" role="group" aria-label={`Quantity of ${it.name}`}>
                            <button className="grid h-9 w-9 place-items-center text-slate-500 hover:text-navy disabled:opacity-40" disabled={busy || it.quantity <= 1} onClick={() => update.mutate({ id: it.id, q: it.quantity - 1 })} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
                            <span className="num w-8 text-center text-sm font-semibold" aria-live="polite">{it.quantity}</span>
                            <button className="grid h-9 w-9 place-items-center text-slate-500 hover:text-navy disabled:opacity-40" disabled={busy || !it.purchasable || atMax} title={atMax ? "No more in stock" : undefined} onClick={() => update.mutate({ id: it.id, q: it.quantity + 1 })} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
                          </div>
                          <p className="num w-24 text-right font-semibold text-navy">{formatPeso(it.line_total)}</p>
                          <Button size="icon" variant="ghost" className="text-slate-400 hover:bg-red-50 hover:text-red-600" disabled={busy} onClick={() => remove.mutate(it.id)} aria-label={`Remove ${it.name}`}><Trash2 /></Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                <p className="text-sm text-slate-600">Subtotal <span className="num ml-2 font-display text-lg font-bold text-navy">{formatPeso(g.subtotal)}</span></p>
                <Button variant="accent" disabled={!g.items.some((i) => i.purchasable)} onClick={() => nav(`/app/checkout?store=${g.store_id}`)}>Checkout this store</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function CheckoutPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { me } = useAuth();
  const storeId = Number(sp.get("store"));
  const { data: cart, isLoading } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const group = cart?.groups.find((g) => g.store_id === storeId);
  const [f, setF] = useState({ fulfillment_type: "pickup", delivery_address: me?.customer?.default_address ?? "", contact_phone: me?.user.phone ?? "", notes: "", payment_method: "cash" });
  const [failure, setFailure] = useState<string | null>(null);
  // Start on a method this store actually offers: a delivery-only store must not open on (disabled) Pickup.
  useEffect(() => {
    if (!group) return;
    setF((x) => x.fulfillment_type === "pickup" && !group.offers_pickup && group.offers_delivery ? { ...x, fulfillment_type: "delivery" }
      : x.fulfillment_type === "delivery" && !group.offers_delivery && group.offers_pickup ? { ...x, fulfillment_type: "pickup" } : x);
  }, [group?.store_id, group?.offers_pickup, group?.offers_delivery]); // eslint-disable-line react-hooks/exhaustive-deps
  // One idempotency key per checkout attempt. A resubmit (double click, retry after a
  // timeout) reuses it, so the server returns the first order instead of a second one.
  // A definitive rejection (4xx) starts a fresh attempt with a new key.
  const attemptKey = useRef(crypto.randomUUID());
  const m = useMutation({
    mutationFn: async () => (await api.post<Order>(orders("/checkout"), { store_id: storeId, ...f, delivery_address: f.fulfillment_type === "delivery" ? f.delivery_address : null },
      { headers: { "Idempotency-Key": attemptKey.current } })).data,
    onSuccess: (o) => { qc.invalidateQueries({ queryKey: ["cart"] }); qc.invalidateQueries({ queryKey: ["orders"] }); toast.success(`Order ${o.order_number} placed. Your items are reserved.`); nav(`/app/orders/${o.id}`); },
    onError: (e) => {
      setFailure(errorMessage(e));
      const status = (e as { response?: { status: number } }).response?.status;
      if (status && status >= 400 && status < 500) attemptKey.current = crypto.randomUUID();
      qc.invalidateQueries({ queryKey: ["cart"] });
    },
  });
  if (isLoading) return <Skeleton className="h-80 rounded-xl" />;
  if (!group) return <Card><EmptyState icon={ShoppingCart} title="Nothing to check out" description="Your cart has no items from this store." action={<Button asChild><Link to="/app/cart">Back to cart</Link></Button>} /></Card>;
  const items = group.items.filter((i) => i.purchasable);
  const fee = f.fulfillment_type === "delivery" ? 49 : 0;
  const total = group.subtotal + fee;
  const missingAddress = f.fulfillment_type === "delivery" && !f.delivery_address.trim();
  const methodUnavailable = f.fulfillment_type === "pickup" ? !group.offers_pickup : !group.offers_delivery;
  const place = () => { setFailure(null); m.mutate(); };
  return (
    <div className="pb-24 lg:pb-0">
      <Link to="/app/cart" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy"><ArrowLeft className="h-4 w-4" />Back to cart</Link>
      <PageHeader title="Checkout" description={<>Ordering from <b className="text-navy">{group.store_name}</b> · {items.reduce((n, i) => n + i.quantity, 0)} item(s)</>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <CheckoutStep n={1} title="How do you want it?">
            <div className="grid grid-cols-2 gap-3">
              {([["pickup", StoreIcon, "Pickup", "Free", group.offers_pickup], ["delivery", Truck, "Delivery", "₱49.00 · by the store", group.offers_delivery]] as const).map(([v, I, t, d, ok]) => (
                <label key={v} className={cn("flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition", !ok && "cursor-not-allowed opacity-50", f.fulfillment_type === v ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300")}>
                  <input type="radio" name="fulfillment" className="sr-only" disabled={!ok} checked={f.fulfillment_type === v} onChange={() => setF({ ...f, fulfillment_type: v })} />
                  <I className="h-6 w-6 text-navy" /><span className="font-semibold text-navy">{t}</span><span className="text-xs text-slate-500">{ok ? d : "Not offered"}</span>
                </label>
              ))}
            </div>
          </CheckoutStep>
          <CheckoutStep n={2} title={f.fulfillment_type === "delivery" ? "Where should we deliver?" : "Pickup details"}>
            <div className="space-y-4">
              {f.fulfillment_type === "delivery"
                ? <Field label="Delivery address" htmlFor="addr" error={missingAddress ? "Required for delivery" : undefined}><Textarea id="addr" rows={2} required value={f.delivery_address} onChange={(e) => setF({ ...f, delivery_address: e.target.value })} placeholder="House no., street, barangay, city" /></Field>
                : <p className="flex gap-2 rounded-xl bg-sky-soft p-3 text-sm text-slate-700"><StoreIcon className="mt-0.5 h-4 w-4 shrink-0 text-navy" /><span>Pick up at <b className="text-navy">{group.store_name}</b>. We'll notify you when it's ready.</span></p>}
              <Field label="Contact number" htmlFor="ph"><Input id="ph" inputMode="tel" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} placeholder="09XX XXX XXXX" /></Field>
              <Field label="Notes for the store (optional)" htmlFor="nt"><Textarea id="nt" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Please call when ready" /></Field>
            </div>
          </CheckoutStep>
          <CheckoutStep n={3} title="Payment">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Payment method">
              {PAY_METHODS.map((pm) => (
                <button key={pm.value} type="button" role="radio" aria-checked={f.payment_method === pm.value} onClick={() => setF({ ...f, payment_method: pm.value })}
                  className={cn("flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition", f.payment_method === pm.value ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300")}>
                  <span className={cn("grid h-9 w-9 place-items-center rounded-lg text-xs font-bold", pm.tone)}>{pm.badge}</span>
                  <span><span className="block text-sm font-semibold text-navy">{pm.label}</span><span className="block text-[11px] text-slate-500">{pm.note}</span></span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">Demo version: payments are simulated and no money is charged.</p>
          </CheckoutStep>
        </div>
        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader><CardTitle>Order summary</CardTitle><span className="text-xs text-slate-500">{group.store_name}</span></CardHeader>
          <CardContent className="space-y-3">
            {items.map((i) => (
              <div key={i.id} className="flex items-center gap-3 text-sm">
                <div className="aspect-square h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.name} compact /></div>
                <span className="min-w-0 flex-1 text-slate-700"><span className="num font-semibold text-navy">{i.quantity}×</span> {i.name}</span>
                <span className="num font-medium">{formatPeso(i.line_total)}</span>
              </div>
            ))}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(group.subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(fee)}</span></div>
              <div className="flex justify-between font-display text-lg font-bold text-navy"><span>Total</span><span className="num">{formatPeso(total)}</span></div>
            </div>
            {failure && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert"><b>Order not placed.</b> {failure}</div>}
            <Button className="hidden w-full lg:inline-flex" size="lg" variant="accent" disabled={missingAddress || methodUnavailable || items.length === 0} loading={m.isPending} onClick={place}>Place order · <span className="num">{formatPeso(total)}</span></Button>
            <p className="flex gap-2 text-xs text-slate-500"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />Your items are reserved the moment you place the order.</p>
          </CardContent>
        </Card>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}>
        <Button className="w-full" size="lg" variant="accent" disabled={missingAddress || methodUnavailable || items.length === 0} loading={m.isPending} onClick={place}>Place order · <span className="num">{formatPeso(total)}</span></Button>
      </div>
    </div>
  );
}

const PAY_METHODS = [
  { value: "cash", label: "Cash", note: "Pay on pickup or delivery", badge: "₱", tone: "bg-emerald-100 text-emerald-800" },
  { value: "simulated_gcash", label: "GCash", note: "Simulated", badge: "G", tone: "bg-blue-100 text-blue-800" },
  { value: "simulated_maya", label: "Maya", note: "Simulated", badge: "M", tone: "bg-teal-100 text-teal-800" },
  { value: "simulated_card", label: "Card", note: "Simulated", badge: "▭", tone: "bg-slate-100 text-slate-700" },
];

function CheckoutStep({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="num grid h-7 w-7 place-items-center rounded-full bg-navy text-xs font-bold text-white">{n}</span>
        <h2 className="text-[15px] font-semibold">{title}</h2>
      </div>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function MyOrders() {
  const [tab, setTab] = useState<"active" | "completed" | "closed" | "all">("active");
  const { data, isLoading, error } = useMyOrders();
  const inTab = (t: typeof tab, o: Order) => t === "all" ? true : t === "completed" ? o.status === "completed" : t === "closed" ? ["cancelled", "rejected"].includes(o.status) : !["completed", "cancelled", "rejected"].includes(o.status);
  const rows = data?.filter((o) => inTab(tab, o)) ?? [];
  const count = (t: typeof tab) => data ? data.filter((o) => inTab(t, o)).length : undefined;
  return (
    <div>
      <PageHeader title="My Orders" description="Order history and tracking." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} items={[{ value: "active", label: "Active", count: count("active") }, { value: "completed", label: "Completed", count: count("completed") }, { value: "closed", label: "Cancelled / Rejected", count: count("closed") }, { value: "all", label: "All", count: count("all") }]} /></div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton /> : rows.length ? (<>
          {/* phones: one tappable card per order */}
          <div className="divide-y divide-slate-100 sm:hidden">
            {rows.map((o) => (
              <Link key={o.id} to={`/app/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sky-soft text-navy">{o.fulfillment_type === "delivery" ? <Truck className="h-5 w-5" /> : <StoreIcon className="h-5 w-5" />}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2"><span className="truncate font-medium text-navy">{o.store_name}</span><span className="num shrink-0 font-semibold">{formatPeso(o.total)}</span></div>
                  <div className="mt-1 flex items-center justify-between gap-2"><span className="truncate text-xs text-slate-500">{o.order_number} · {formatDate(o.created_at)}</span><StatusBadge status={o.status} /></div>
                </div>
              </Link>
            ))}
          </div>
          <div className="hidden sm:block">
          <Table head={["Order", "Store", "Date", "Type", "Status", "Total", ""]}>
            {rows.map((o) => (
              <tr key={o.id} className="hover:bg-slate-50/60">
                <Td className="font-medium text-navy">{o.order_number}</Td><Td>{o.store_name}</Td>
                <Td className="whitespace-nowrap text-slate-500">{formatDate(o.created_at, true)}</Td>
                <Td><Badge>{o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}</Badge></Td>
                <Td><StatusBadge status={o.status} /></Td><Td className="num font-semibold">{formatPeso(o.total)}</Td>
                <Td><Button size="sm" variant="outline" asChild><Link to={`/app/orders/${o.id}`}>Track</Link></Button></Td>
              </tr>
            ))}
          </Table>
          </div>
        </>) : <EmptyState icon={Package} title={tab === "active" ? "No active orders" : "No orders here"} description={tab === "active" ? "Orders you place will show up here so you can track them." : undefined}
              action={tab === "active" ? <Button asChild><Link to="/app/marketplace">Start shopping</Link></Button> : undefined} />}
      </Card>
    </div>
  );
}

const STEPS = { pickup: ["pending", "confirmed", "preparing", "ready_for_pickup", "completed"], delivery: ["pending", "confirmed", "preparing", "out_for_delivery", "completed"] };
const STEP_LABEL: Record<string, string> = { pending: "Order placed", confirmed: "Confirmed by store", preparing: "Preparing", ready_for_pickup: "Ready for pickup", out_for_delivery: "Out for delivery", completed: "Completed" };

export function OrderTimeline({ order }: { order: Order }) {
  const steps = STEPS[order.fulfillment_type];
  const failed = ["cancelled", "rejected"].includes(order.status);
  const at = (s: string) => order.history?.find((h) => h.status === s)?.created_at;
  const idx = steps.indexOf(order.status);
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => {
        const done = !failed && i <= idx;
        const reached = !!at(s);
        return (
          <li key={s} className="relative flex gap-4 pb-6 last:pb-0">
            {i < steps.length - 1 && <span className={cn("absolute left-[11px] top-6 h-full w-0.5", done && i < idx ? "bg-emerald-500" : "bg-slate-200")} />}
            {done || reached ? <CheckCircle2 className="relative z-10 h-6 w-6 shrink-0 bg-white text-emerald-500" /> : <Circle className="relative z-10 h-6 w-6 shrink-0 bg-white text-slate-300" />}
            <div><p className={cn("text-sm font-medium", done || reached ? "text-navy" : "text-slate-400")}>{STEP_LABEL[s]}</p>{at(s) && <p className="text-xs text-slate-500">{formatDate(at(s), true)}</p>}</div>
          </li>
        );
      })}
      {failed && <li className="mt-4 flex gap-4"><XCircle className="h-6 w-6 shrink-0 text-red-500" /><div><p className="text-sm font-medium text-red-700">{order.status_label}</p><p className="text-xs text-slate-500">{order.status_reason}</p></div></li>}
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
    ready_for_pickup: { icon: StoreIcon, title: "Ready for pickup", text: `Your order is waiting at ${o.store_name}.`, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
    out_for_delivery: { icon: Truck, title: "Out for delivery", text: `On its way to ${o.delivery_address ?? "you"}.`, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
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
  const { data: o, isLoading, error } = useQuery({ queryKey: ["order", id], queryFn: () => get<Order>(orders(`/orders/${id}`)), refetchInterval: 30_000 });
  const cancel = useMutation({ mutationFn: () => post<Order>(orders(`/orders/${id}/cancel`), { reason: "Cancelled by customer" }), onSuccess: (r) => { qc.setQueryData(["order", id], r); qc.invalidateQueries({ queryKey: ["orders"] }); setCancelOpen(false); toast.success("Order cancelled. Reserved items were released."); }, onError: (e) => toast.error(errorMessage(e)) });
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (error || !o) return <ErrorState message={errorMessage(error, "Order not found")} />;
  return (
    <div>
      <Link to="/app/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy"><ArrowLeft className="h-4 w-4" />My orders</Link>
      <PageHeader title={`Order ${o.order_number}`} description={<>Placed {formatDate(o.created_at, true)} at <b>{o.store_name}</b></>}
        actions={<><StatusBadge status={o.status} />{["pending", "confirmed"].includes(o.status) && <Button variant="outline" onClick={() => setCancelOpen(true)}>Cancel order</Button>}</>} />
      <StatusHero order={o} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader><CardTitle>Items</CardTitle><Badge tone={o.reservation_status === "reserved" ? "blue" : "gray"}>Stock {o.reservation_status}</Badge></CardHeader>
          <Table head={["Product", "Price", "Qty", "Total"]}>
            {o.items?.map((i) => <tr key={i.id}><Td className="font-medium text-navy">{i.product_name}</Td><Td className="num">{formatPeso(i.unit_price)}</Td><Td className="num">{i.quantity}</Td><Td className="num font-semibold">{formatPeso(i.line_total)}</Td></tr>)}
          </Table>
          <div className="space-y-1.5 border-t border-slate-100 px-5 py-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(o.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(o.delivery_fee)}</span></div>
            <div className="flex justify-between font-display text-lg font-bold text-navy"><span>Total</span><span className="num">{formatPeso(o.total)}</span></div>
            <p className="pt-2 text-xs text-slate-500">Payment: {paymentLabel(o.payment?.method)} · <StatusBadge status={o.payment?.status ?? "unpaid"} /></p>
          </div>
        </Card>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Tracking</CardTitle><span className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" />live</span></CardHeader><CardContent><OrderTimeline order={o} /></CardContent></Card>
          <Card><CardHeader><CardTitle>{o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              {o.fulfillment_type === "delivery" ? <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-slate-400" />{o.delivery_address}</p> : <p className="flex gap-2"><StoreIcon className="h-4 w-4 shrink-0 text-slate-400" />Pick up at {o.store_name}</p>}
              {o.notes && <p className="rounded-lg bg-slate-50 p-2 text-xs">Note: {o.notes}</p>}
            </CardContent></Card>
        </div>
      </div>
      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Cancel this order?" description="Reserved items will be released back to the store." confirmLabel="Cancel order" destructive loading={cancel.isPending} onConfirm={() => cancel.mutate()} />
    </div>
  );
}
