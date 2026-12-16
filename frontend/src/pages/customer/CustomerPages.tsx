import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bell, CheckCircle2, ClipboardCheck, Clock, MapPin, Minus, Package, PartyPopper, Plus, RotateCcw, Search, ShoppingCart, Store as StoreIcon, Trash2, Truck, XCircle } from "lucide-react";
import { analytics, api, del, errorMessage, get, identity, orders, patch, post } from "@/services/api";
import type { Cart, Notification, Order, Store } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { flyToCart, showCartToast } from "@/components/CartFeedback";
import { EmptyState, ErrorState, PageHeader, Skeleton, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { ProductImage, illustration } from "@/components/ProductImage";
import { PaymentOptions } from "@/components/PaymentMethods";
import { CategoryGrid, CategoryRail } from "@/components/CategoryTiles";
import { LivePriceNote, MarketplaceView, ProductDetailView, StoreDetailView, StoreDirectoryView, useCities } from "@/components/marketplace";
import { cn, formatDate, formatPeso, timeAgo, titleCase } from "@/utils/format";
import { paymentLabel } from "@/utils/format";

export const CustomerMarketplace = () => <MarketplaceView base="/app/products" />;
export const CustomerSearch = () => <MarketplaceView base="/app/products" title="Search Products" />;
export const CustomerProduct = () => <ProductDetailView base="/app/products" storeBase="/app/stores" listBase="/app/marketplace" homeHref="/app" />;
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
  const { data: cities } = useCities();
  const { data: notes } = useQuery({ queryKey: ["notifications", "overview"], queryFn: () => get<{ unread: number; items: Notification[] }>(analytics("/notifications"), { limit: 5 }) });
  const active = list?.filter((o) => !["completed", "cancelled", "rejected"].includes(o.status)) ?? [];
  const recentStores = [...new Map((list ?? []).filter((o) => o.status === "completed").map((o) => [o.store_id, o.store_name])).entries()].slice(0, 4);
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-[#2F4C99] to-primary px-5 py-8 text-white shadow-lift sm:px-10 sm:py-11 dark:from-navy dark:via-[#22386E] dark:to-[#3047B8]">
        <div className="grid-bg pointer-events-none absolute inset-0 opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent)]" aria-hidden />
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-teal-brand/30 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-primary/40 blur-3xl" aria-hidden />
        <img src={illustration("delivery")} alt="" aria-hidden className="pointer-events-none absolute -bottom-3 right-6 hidden h-36 w-36 drop-shadow-2xl lg:block" />
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-sm font-medium text-white/80">{greeting()}, <span className="font-semibold text-white">{me!.user.full_name.split(" ")[0]}</span>.</p>
            {/* Small, quiet status pills: the search is the main thing here. */}
            <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
              <Link to="/app/cart" className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-white/85 ring-1 ring-inset ring-white/15 transition hover:bg-white/20 hover:text-white"><ShoppingCart className="h-3 w-3" /><span className="num">{cart?.item_count ?? 0}</span> in cart</Link>
              <Link to="/app/orders" className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-white/85 ring-1 ring-inset ring-white/15 transition hover:bg-white/20 hover:text-white"><Package className="h-3 w-3" /><span className="num">{active.length}</span> active order{active.length === 1 ? "" : "s"}</Link>
              {!!notes?.unread && <Link to="/app/notifications" className="inline-flex items-center gap-1 rounded-full bg-orange-brand px-2.5 py-1 font-semibold text-navy-900 transition hover:brightness-105"><Bell className="h-3 w-3" /><span className="num">{notes.unread}</span> new</Link>}
            </div>
          </div>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">What do you need today?</h1>
          <p className="mt-2 max-w-xl text-white/80">Discover products, compare prices, and shop from local stores in your municipality, all in one place.</p>
          <form role="search" className="mt-6 flex max-w-3xl flex-col gap-2 rounded-2xl bg-card p-2 shadow-lift ring-4 ring-white/10 transition focus-within:ring-white/30 sm:flex-row"
            onSubmit={(e) => { e.preventDefault(); nav(`/app/marketplace${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`); }}>
            <div className="relative flex-1"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products or stores, e.g. rice, Coca-Cola, Naval" className="h-12 w-full rounded-xl bg-transparent pl-11 pr-3 text-base text-ink placeholder:text-slate-400 focus:outline-none" aria-label="Search products or stores" /></div>
            <Button type="submit" size="lg" className="h-12 px-7">Search</Button>
          </form>
          {!!cities?.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-white/70">Stores in:</span>
              {cities.slice(0, 8).map((c) => <Link key={c} to={`/app/stores?city=${encodeURIComponent(c)}`} className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 font-medium text-white/90 ring-1 ring-inset ring-white/15 transition hover:bg-white/20"><MapPin className="h-3 w-3" />{c}</Link>)}
            </div>
          )}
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
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sky-soft text-heading">{o.fulfillment_type === "delivery" ? <Truck className="h-5 w-5" /> : <StoreIcon className="h-5 w-5" />}</span>
                <div className="min-w-0 flex-1"><p className="font-medium text-heading">{o.store_name}</p><p className="truncate text-sm text-slate-500">{o.order_number} · {o.item_count} item(s) · <span className="num">{formatPeso(o.total)}</span></p></div>
                <StatusBadge status={o.status} />
              </Link>))}</div>
          ) : <EmptyState icon={Package} title="No active orders" description="When you place an order, you can track it here." action={<Button asChild><Link to="/app/marketplace">Start shopping</Link></Button>} />}
        </Card>
        <div className="space-y-6">
          {recentStores.length > 0 && <Card>
            <CardHeader><CardTitle>Order again from</CardTitle></CardHeader>
            <div className="divide-y divide-slate-100">{recentStores.map(([id, name]) => (
              <Link key={id} to={`/app/stores/${id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-navy text-sm font-bold text-white">{name[0]}</span><span className="text-sm font-medium text-heading">{name}</span>
              </Link>))}</div>
          </Card>}
          <Card>
            <CardHeader><CardTitle>Recent notifications</CardTitle><Button variant="link" size="sm" asChild><Link to="/app/notifications">All</Link></Button></CardHeader>
            {notes?.items.length ? <div className="divide-y divide-slate-100">{notes.items.slice(0, 4).map((n) => (
              <div key={n.id} className="px-5 py-3"><p className="text-sm font-medium text-heading">{n.title}</p><p className="line-clamp-2 text-xs text-slate-500">{n.body}</p><p className="mt-1 text-[11px] text-slate-400">{timeAgo(n.created_at)}</p></div>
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-card px-5 py-3 shadow-card">
            <p className="text-sm text-slate-600"><b className="num text-heading">{data.item_count}</b> item{data.item_count === 1 ? "" : "s"} from <b className="num text-heading">{data.groups.length}</b> store{data.groups.length === 1 ? "" : "s"}</p>
            <p className="text-sm text-slate-600">Cart total <span className="num ml-1 font-display text-lg font-bold text-heading">{formatPeso(grandTotal)}</span></p>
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
                      <div className="aspect-square h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-card sm:h-14 sm:w-14"><ProductImage src={it.image_url} name={it.name} compact /></div>
                      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium leading-snug text-heading">{it.name}</p>
                          <p className="num text-sm text-slate-500">{formatPeso(it.unit_price)} each<LivePriceNote listingId={it.store_product_id} current={it.unit_price} /></p>
                          {!it.purchasable && <p className="mt-0.5 text-xs font-medium text-red-600">No longer available</p>}
                          {it.purchasable && it.available_quantity < it.quantity && <p className="mt-0.5 text-xs font-medium text-amber-700">Only {it.available_quantity} in stock</p>}
                        </div>
                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <div className="flex items-center rounded-lg border border-slate-200" role="group" aria-label={`Quantity of ${it.name}`}>
                            <button className="grid h-9 w-9 place-items-center text-slate-500 hover:text-heading disabled:opacity-40" disabled={busy || it.quantity <= 1} onClick={() => update.mutate({ id: it.id, q: it.quantity - 1 })} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
                            <span className="num w-8 text-center text-sm font-semibold" aria-live="polite">{it.quantity}</span>
                            <button className="grid h-9 w-9 place-items-center text-slate-500 hover:text-heading disabled:opacity-40" disabled={busy || !it.purchasable || atMax} title={atMax ? "No more in stock" : undefined} onClick={() => update.mutate({ id: it.id, q: it.quantity + 1 })} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
                          </div>
                          <p className="num w-24 text-right font-semibold text-heading">{formatPeso(it.line_total)}</p>
                          <Button size="icon" variant="ghost" className="text-slate-400 hover:bg-red-50 hover:text-red-600" disabled={busy} onClick={() => remove.mutate(it.id)} aria-label={`Remove ${it.name}`}><Trash2 /></Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                <p className="text-sm text-slate-600">Subtotal <span className="num ml-2 font-display text-lg font-bold text-heading">{formatPeso(g.subtotal)}</span></p>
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
      <Link to="/app/cart" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Back to cart</Link>
      <PageHeader title="Checkout" description={<>Ordering from <b className="text-heading">{group.store_name}</b> · {items.reduce((n, i) => n + i.quantity, 0)} item(s)</>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <CheckoutStep n={1} title="How do you want it?">
            <div className="grid grid-cols-2 gap-3">
              {([["pickup", StoreIcon, "Pickup", "Free", group.offers_pickup], ["delivery", Truck, "Delivery", "₱49.00 · by the store", group.offers_delivery]] as const).map(([v, I, t, d, ok]) => (
                <label key={v} className={cn("flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition", !ok && "cursor-not-allowed opacity-50", f.fulfillment_type === v ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300")}>
                  <input type="radio" name="fulfillment" className="sr-only" disabled={!ok} checked={f.fulfillment_type === v} onChange={() => setF({ ...f, fulfillment_type: v })} />
                  <I className="h-6 w-6 text-heading" /><span className="font-semibold text-heading">{t}</span><span className="text-xs text-slate-500">{ok ? d : "Not offered"}</span>
                </label>
              ))}
            </div>
          </CheckoutStep>
          <CheckoutStep n={2} title={f.fulfillment_type === "delivery" ? "Where should we deliver?" : "Pickup details"}>
            <div className="space-y-4">
              {f.fulfillment_type === "delivery"
                ? <Field label="Delivery address" htmlFor="addr" error={missingAddress ? "Required for delivery" : undefined}><Textarea id="addr" rows={2} required value={f.delivery_address} onChange={(e) => setF({ ...f, delivery_address: e.target.value })} placeholder="House no., street, barangay, city" /></Field>
                : <p className="flex gap-2 rounded-xl bg-sky-soft p-3 text-sm text-slate-700"><StoreIcon className="mt-0.5 h-4 w-4 shrink-0 text-heading" /><span>Pick up at <b className="text-heading">{group.store_name}</b>. We'll notify you when it's ready.</span></p>}
              <Field label="Contact number" htmlFor="ph"><Input id="ph" inputMode="tel" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} placeholder="09XX XXX XXXX" /></Field>
              <Field label="Notes for the store (optional)" htmlFor="nt"><Textarea id="nt" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Please call when ready" /></Field>
            </div>
          </CheckoutStep>
          <CheckoutStep n={3} title="Payment">
            <PaymentOptions value={f.payment_method} onChange={(v) => setF({ ...f, payment_method: v })} />
          </CheckoutStep>
        </div>
        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader><CardTitle>Order summary</CardTitle><span className="text-xs text-slate-500">{group.store_name}</span></CardHeader>
          <CardContent className="space-y-3">
            {items.map((i) => (
              <div key={i.id} className="flex items-center gap-3 text-sm">
                <div className="aspect-square h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-card"><ProductImage src={i.image_url} name={i.name} compact /></div>
                <span className="min-w-0 flex-1 text-slate-700"><span className="num font-semibold text-heading">{i.quantity}×</span> {i.name}</span>
                <span className="num font-medium">{formatPeso(i.line_total)}</span>
              </div>
            ))}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(group.subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(fee)}</span></div>
              <div className="flex justify-between font-display text-lg font-bold text-heading"><span>Total</span><span className="num">{formatPeso(total)}</span></div>
            </div>
            {failure && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert"><b>Order not placed.</b> {failure}</div>}
            <Button className="hidden w-full lg:inline-flex" size="lg" variant="accent" disabled={missingAddress || methodUnavailable || items.length === 0} loading={m.isPending} onClick={place}>Place order · <span className="num">{formatPeso(total)}</span></Button>
            <p className="flex gap-2 text-xs text-slate-500"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />Your items are reserved the moment you place the order.</p>
          </CardContent>
        </Card>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-card/95 p-3 backdrop-blur lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}>
        <Button className="w-full" size="lg" variant="accent" disabled={missingAddress || methodUnavailable || items.length === 0} loading={m.isPending} onClick={place}>Place order · <span className="num">{formatPeso(total)}</span></Button>
      </div>
    </div>
  );
}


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
              <span className="absolute inset-0 m-auto h-36 w-36 rounded-full bg-gradient-to-br from-blue-100 to-teal-100 blur-xl" aria-hidden />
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

const STEPS = { pickup: ["pending", "confirmed", "preparing", "ready_for_pickup", "completed"], delivery: ["pending", "confirmed", "preparing", "out_for_delivery", "completed"] };
const STEP_LABEL: Record<string, string> = { pending: "Order placed", confirmed: "Order confirmed", preparing: "Preparing order", ready_for_pickup: "Ready for pickup", out_for_delivery: "Out for delivery", completed: "Completed" };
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
              <p className={cn("text-sm font-semibold", done ? "text-heading" : "text-slate-400")}>{STEP_LABEL[s]}{current && <span className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase" style={{ color, background: `${color}1A` }}>Now</span>}</p>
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
      <Link to="/app/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />My orders</Link>
      <PageHeader title={`Order ${o.order_number}`} description={<>Placed {formatDate(o.created_at, true)} at <b>{o.store_name}</b></>}
        actions={<><StatusBadge status={o.status} />{["pending", "confirmed"].includes(o.status) && <Button variant="outline" onClick={() => setCancelOpen(true)}>Cancel order</Button>}</>} />
      <StatusHero order={o} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader><CardTitle>Items</CardTitle><Badge tone={o.reservation_status === "reserved" ? "blue" : "gray"}>Stock {o.reservation_status}</Badge></CardHeader>
          <Table head={["Product", "Price", "Qty", "Total"]}>
            {o.items?.map((i) => <tr key={i.id}><Td className="font-medium text-heading">{i.product_name}</Td><Td className="num">{formatPeso(i.unit_price)}</Td><Td className="num">{i.quantity}</Td><Td className="num font-semibold">{formatPeso(i.line_total)}</Td></tr>)}
          </Table>
          <div className="space-y-1.5 border-t border-slate-100 px-5 py-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="num">{formatPeso(o.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Delivery fee</span><span className="num">{formatPeso(o.delivery_fee)}</span></div>
            <div className="flex justify-between font-display text-lg font-bold text-heading"><span>Total</span><span className="num">{formatPeso(o.total)}</span></div>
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
