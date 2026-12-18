import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bell, CheckCircle2, Clock, Flame, Heart, History, Home, MapPin, Minus, Package, Pencil, PlayCircle, Plus, Sparkles, Star, Store as StoreIcon, Trash2, TrendingUp, Truck, Trophy, Users, Zap, ShoppingCart, MessageSquareText } from "lucide-react";
import { analytics, api, catalog, del, errorMessage, get, identity, orders, patch, post, put } from "@/services/api";
import type { Address, Cart, HomeSections, Listing, Notification, Order, Review, StoreCardData } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/misc";
import { ProductImage, illustration } from "@/components/ProductImage";
import { PaymentOptions, needsReference } from "@/components/PaymentMethods";
import { CategoryRail } from "@/components/CategoryTiles";
import { LivePriceNote, ProductCard } from "@/components/marketplace";
import { BannerCarousel, LocationPicker, ProductVideo, ReviewItem, Shelf, SmartSearch, StoreTile, useLocations, useRecentlyViewed, useShopCity } from "@/components/shop";
import { cn, formatPeso } from "@/utils/format";

const DELIVERY_FEE = 49;
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

function useTrending(city: string) {
  return useQuery({
    queryKey: ["trending", city],
    queryFn: async () => {
      const rows = await get<{ store_product_id: number; quantity: number }[]>(orders("/trending"), { days: 14, limit: 40 });
      if (!rows.length) return [] as Listing[];
      const items = await post<Listing[]>(catalog("/listings/batch"), { listing_ids: rows.map((r) => r.store_product_id) });
      return items.filter((l) => l.stock_status !== "out_of_stock" && (!city || l.city === city)).slice(0, 12);
    },
    staleTime: 5 * 60_000,
  });
}

/* ================================================================== homepage */

/** The shopping homepage: search, promotions, categories and shelves of real products. Used for
 *  signed-in customers (/app) and guests (/shop); every shelf hides itself when it has nothing real. */
export function ShopHome({ productBase, storeBase, listBase, storesHref, categoriesHref }: { productBase: string; storeBase: string; listBase: string; storesHref: string; categoriesHref: string }) {
  const { me } = useAuth();
  const customer = me?.user.role === "customer";
  const [city] = useShopCity();
  const home = useQuery({ queryKey: ["home", city], queryFn: () => get<HomeSections>(catalog("/home"), { city: city || undefined }), staleTime: 2 * 60_000 });
  const recent = useRecentlyViewed();
  const recommended = useQuery({
    queryKey: ["recommended", city, recent.categories.join(","), customer],
    queryFn: () => get<Listing[]>(catalog("/recommended"), { category_ids: recent.categories.join(","), exclude: recent.ids.slice(0, 20).join(","), city: city || undefined }),
    staleTime: 2 * 60_000,
  });
  const trending = useTrending(city);
  const feed = useQuery({ queryKey: ["follows", "feed"], enabled: customer, queryFn: () => get<Listing[]>(catalog("/follows/feed"), { limit: 12 }) });
  const myOrders = useQuery({ queryKey: ["orders", "mine"], enabled: customer, queryFn: () => get<Order[]>(orders("/orders/mine")) });
  const notes = useQuery({ queryKey: ["notifications", "overview"], enabled: customer, queryFn: () => get<{ unread: number; items: Notification[] }>(analytics("/notifications"), { limit: 5 }) });
  const active = myOrders.data?.filter((o) => !["completed", "cancelled", "rejected"].includes(o.status)) ?? [];
  const card = (h: Listing) => <ProductCard hit={h} base={productBase} />;
  const h = home.data;
  const where = city ? ` in ${city}` : "";

  const welcome = (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-[#065F46] to-[#059669] px-6 py-8 text-white shadow-lift sm:px-10 sm:py-10">
      <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[#34D399]/25 blur-3xl" aria-hidden />
      <img src={illustration("delivery")} alt="" aria-hidden className="pointer-events-none absolute -bottom-2 right-6 hidden h-36 w-36 drop-shadow-2xl md:block" />
      <div className="relative max-w-xl">
        <p className="text-sm font-medium text-white/80">{me ? <>{greeting()}, <b className="text-white">{me.user.full_name.split(" ")[0]}</b></> : "Welcome to EasyMart"}</p>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">Shop local. Shop Biliran.</h1>
        <p className="mt-2 text-white/80">Groceries, household needs and more from independent stores near you, in one cart.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button asChild size="lg" variant="accent"><Link to={listBase}><ShoppingCart />Start shopping</Link></Button>
          <Button asChild size="lg" variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"><Link to={storesHref}><StoreIcon />Explore stores</Link></Button>
        </div>
      </div>
    </section>
  );

  return (
    <div>
      <div className="mb-5 grid gap-3 sm:grid-cols-[240px_1fr]">
        <LocationPicker />
        <SmartSearch productsBase={listBase} storesBase={storeBase} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <BannerCarousel fallback={welcome} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          {customer ? <>
            <QuickTile to="/app/orders" icon={Package} tone="bg-blue-50 text-blue-700" title={`${active.length} active order${active.length === 1 ? "" : "s"}`} text={active[0] ? `${active[0].store_name}: ${active[0].status_label}` : "Track deliveries here"} />
            <QuickTile to="/app/notifications" icon={Bell} tone="bg-amber-50 text-amber-700" title={`${notes.data?.unread ?? 0} new notification${notes.data?.unread === 1 ? "" : "s"}`} text={notes.data?.items[0]?.title ?? "Order and payment updates"} />
            <QuickTile to="/app/wishlist" icon={Heart} tone="bg-rose-50 text-rose-600" title="My wishlist" text="Products you saved" />
            <QuickTile to="/app/discover" icon={PlayCircle} tone="bg-sky-soft text-primary" title="Discover" text="Videos and trending finds" />
          </> : <>
            <QuickTile to="/register/customer" icon={Users} tone="bg-sky-soft text-primary" title="Create an account" text="Save favourites and track orders" />
            <QuickTile to="/register/business" icon={StoreIcon} tone="bg-emerald-50 text-emerald-700" title="Sell on EasyMart" text="Open your store online" />
          </>}
        </div>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between"><h2 className="text-xl font-bold">Shop by category</h2><Link to={categoriesHref} className="text-sm font-semibold text-primary hover:underline">See all</Link></div>
        <CategoryRail linkBase={listBase} />
      </section>

      <Shelf title="Flash Deals" subtitle={`Discounts set by local stores${where}`} icon={Zap} accent="text-amber-500" items={h?.flash_deals} loading={home.isLoading} seeAll={`${listBase}?on_sale=true&sort=discount`} render={card} />
      <Shelf title="Recommended for you" subtitle={recent.ids.length || customer ? "Based on what you've viewed, saved and followed" : "Popular picks to get you started"} icon={Sparkles} items={recommended.data} loading={recommended.isLoading} render={card} />
      <Shelf title="Trending this week" subtitle="Most ordered in the last 14 days" icon={TrendingUp} accent="text-coral" items={trending.data} loading={trending.isLoading} render={card} />
      <Shelf title="Best sellers" subtitle={`Most sold all-time${where}`} icon={Trophy} accent="text-amber-500" items={h?.best_sellers} loading={home.isLoading} seeAll={`${listBase}?sort=best_selling`} render={card} />
      {customer && <Shelf title="From stores you follow" subtitle="Their newest products" icon={Users} items={feed.data} render={card} />}

      {!!h?.videos.length && (
        <section className="mt-10" aria-label="Product videos">
          <div className="mb-4 flex items-end justify-between"><h2 className="flex items-center gap-2 text-xl font-bold"><PlayCircle className="h-5 w-5 text-primary" />Watch & shop</h2><Link to={customer ? "/app/discover" : `${listBase}?has_video=true`} className="text-sm font-semibold text-primary hover:underline">See all</Link></div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{h.videos.slice(0, 3).map((l) => <VideoCard key={l.listing_id} l={l} base={productBase} />)}</div>
        </section>
      )}

      {!!h?.featured_stores.length && (
        <section className="mt-10" aria-label="Featured local stores">
          <div className="mb-4 flex items-end justify-between"><div><h2 className="flex items-center gap-2 text-xl font-bold"><StoreIcon className="h-5 w-5 text-primary" />Featured local stores</h2><p className="mt-0.5 text-sm text-slate-500">Independent businesses{where || " across Biliran"}</p></div><Link to={storesHref} className="text-sm font-semibold text-primary hover:underline">All stores</Link></div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">{h.featured_stores.map((s) => <StoreTile key={s.store_id} s={s} to={`${storeBase}/${s.store_id}`} />)}</div>
        </section>
      )}

      <Shelf title="New arrivals" subtitle="Just added by local stores" icon={Clock} items={h?.new_arrivals} loading={home.isLoading} seeAll={`${listBase}?sort=newest`} render={card} />
      <Shelf title="Top rated" subtitle="Loved by verified buyers" icon={Star} accent="text-amber-500" items={h?.top_rated} render={card} seeAll={`${listBase}?sort=top_rated`} />
      <Shelf title="Popular right now" subtitle="Most saved, bought and rated" icon={Flame} accent="text-coral" items={h?.popular} loading={home.isLoading} render={card} />
      <Shelf title="Recently viewed" icon={History} items={recent.items} render={card} seeAll={customer ? "/app/recent" : undefined} />

      {h && !h.featured_stores.length && !h.new_arrivals.length && (
        <Card className="mt-10"><EmptyState icon={MapPin}
          title={city ? `No verified stores in ${city} yet` : "No verified Biliran stores yet"}
          description={city ? "Choose another municipality above, or browse all of Biliran."
            : "EasyMart only lists real local businesses after checking their location and photos of the actual store. Own a store in Biliran? Register it to be listed."}
          action={!city ? <Button variant="outline" asChild><Link to="/register/business">Register your store</Link></Button> : undefined} /></Card>
      )}
    </div>
  );
}

function QuickTile({ to, icon: Icon, tone, title, text }: { to: string; icon: typeof Bell; tone: string; title: string; text: string }) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-card p-3 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", tone)}><Icon className="h-5 w-5" /></span>
      <span className="min-w-0"><span className="block truncate text-sm font-semibold text-heading group-hover:text-primary">{title}</span><span className="block truncate text-xs text-slate-500">{text}</span></span>
    </Link>
  );
}

function VideoCard({ l, base }: { l: Listing; base: string }) {
  return (
    <Card className="overflow-hidden">
      <ProductVideo url={l.video_url!} title={l.name} />
      <Link to={`${base}/${l.listing_id}`} className="flex items-center gap-3 p-3 hover:bg-slate-50">
        <div className="aspect-square h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={l.image_url} name={l.name} compact /></div>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-heading">{l.name}</p><p className="truncate text-xs text-slate-500">{l.store_name}</p></div>
        <p className="num font-display font-bold text-heading">{formatPeso(l.price)}</p>
      </Link>
    </Card>
  );
}

/* ================================================================== discover feed */

export function DiscoverPage() {
  const [city] = useShopCity();
  const home = useQuery({ queryKey: ["home", city], queryFn: () => get<HomeSections>(catalog("/home"), { city: city || undefined }) });
  const trending = useTrending(city);
  const feed = useQuery({ queryKey: ["follows", "feed"], queryFn: () => get<Listing[]>(catalog("/follows/feed"), { limit: 24 }) });
  const card = (h: Listing) => <ProductCard hit={h} base="/app/products" />;
  const videos = home.data?.videos ?? [];
  return (
    <div>
      <PageHeader title="Discover" description="Product videos, what's trending, and new arrivals from stores you follow." actions={<LocationPicker className="w-60" />} />
      <section aria-label="Product videos">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><PlayCircle className="h-5 w-5 text-primary" />Watch & shop</h2>
        {home.isLoading ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-video rounded-2xl" />)}</div>
          : videos.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{videos.map((l) => <VideoCard key={l.listing_id} l={l} base="/app/products" />)}</div>
            : <Card><EmptyState icon={PlayCircle} title="No product videos yet" description="When stores add videos to their products, they appear here first." /></Card>}
      </section>
      <Shelf title="Trending this week" subtitle="Most ordered in the last 14 days" icon={TrendingUp} accent="text-coral" items={trending.data} loading={trending.isLoading} render={card} />
      {feed.data && (feed.data.length ? <Shelf title="From stores you follow" icon={Users} items={feed.data} render={card} /> : (
        <Card className="mt-10"><EmptyState icon={Users} title="Follow stores to fill your feed" description="Tap Follow on any store page to see its new products here." action={<Button asChild variant="outline"><Link to="/app/stores">Browse stores</Link></Button>} /></Card>
      ))}
      <Shelf title="Popular right now" icon={Flame} accent="text-coral" items={home.data?.popular} render={card} />
    </div>
  );
}

/* ================================================================== account: wishlist, follows, recent, reviews */

export function WishlistPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["wishlist"], queryFn: () => get<Listing[]>(catalog("/wishlist")) });
  return (
    <div>
      <PageHeader title="My Wishlist" description="Products you saved for later. Prices and stock are live." />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <ProductGridSkeleton /> : data?.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">{data.map((l) => <ProductCard key={l.listing_id} hit={l} base="/app/products" />)}</div>
      ) : <Card><EmptyState icon={Heart} title="Your wishlist is empty" description="Tap the heart on any product to save it here." action={<Button asChild><Link to="/app/marketplace">Browse products</Link></Button>} /></Card>}
    </div>
  );
}

export function FollowingPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["follows"], queryFn: () => get<StoreCardData[]>(catalog("/follows")) });
  return (
    <div>
      <PageHeader title="Followed Stores" description="Stores you follow. Their new products show up in Discover and on your homepage." />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48 rounded-xl" />)}</div> : data?.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">{data.map((s) => <StoreTile key={s.store_id} s={s} to={`/app/stores/${s.store_id}`} />)}</div>
      ) : <Card><EmptyState icon={Users} title="You're not following any stores yet" description="Open a store and tap Follow." action={<Button asChild><Link to="/app/stores">Explore stores</Link></Button>} /></Card>}
    </div>
  );
}

export function RecentlyViewedPage() {
  const r = useRecentlyViewed();
  return (
    <div>
      <PageHeader title="Recently Viewed" description="Products you looked at on this device." actions={r.ids.length ? <Button variant="outline" onClick={r.clear}><Trash2 />Clear history</Button> : undefined} />
      {r.isLoading ? <ProductGridSkeleton /> : r.items?.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">{r.items.map((l) => <ProductCard key={l.listing_id} hit={l} base="/app/products" />)}</div>
      ) : <Card><EmptyState icon={History} title="Nothing here yet" description="Products you open will be listed here." /></Card>}
    </div>
  );
}

export function MyReviewsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["my-reviews"], queryFn: () => get<Review[]>(orders("/reviews/mine")) });
  const toRate = useQuery({ queryKey: ["orders", "mine"], queryFn: () => get<Order[]>(orders("/orders/mine")) });
  const reviewed = new Set(data?.map((r) => r.order_item_id));
  const pending = (toRate.data ?? []).filter((o) => o.status === "completed").flatMap((o) => (o.items ?? []).filter((i) => !reviewed.has(i.id)).map((i) => ({ o, i }))).slice(0, 6);
  return (
    <div>
      <PageHeader title="My Reviews" description="Your ratings of products you've received. Only completed orders can be reviewed." />
      {pending.length > 0 && (
        <Card className="mb-6">
          <CardHeader><CardTitle>Waiting for your review</CardTitle></CardHeader>
          <div className="divide-y divide-slate-100">{pending.map(({ o, i }) => (
            <div key={i.id} className="flex items-center gap-3 px-5 py-3">
              <div className="aspect-square h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.product_name} compact /></div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-heading">{i.product_name}</p><p className="text-xs text-slate-500">{o.store_name} · {o.order_number}</p></div>
              <Button size="sm" variant="outline" asChild><Link to={`/app/orders/${o.id}`}><Star />Rate</Link></Button>
            </div>))}</div>
        </Card>
      )}
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-40 rounded-xl" /> : data?.length ? (
        <Card className="px-5"><ul className="divide-y divide-slate-100">{data.map((r) => <ReviewItem key={r.id} r={r} showProduct />)}</ul></Card>
      ) : <Card><EmptyState icon={MessageSquareText} title="No reviews yet" description="After an order is completed, rate its items from the order page." /></Card>}
    </div>
  );
}

const ProductGridSkeleton = () => <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-xl" />)}</div>;

/* ================================================================== addresses */

const useAddresses = (enabled = true) => useQuery({ queryKey: ["addresses"], enabled, queryFn: () => get<Address[]>(identity("/me/addresses")) });
export const formatAddress = (a: Address) => `${a.street}, Brgy. ${a.barangay}, ${a.municipality}, Biliran${a.landmark ? ` (near ${a.landmark})` : ""}`;
const PH_MOBILE = /^(\+?63|0)9\d{9}$/;

function AddressForm({ initial, onSaved, onCancel }: { initial?: Address; onSaved: (a: Address) => void; onCancel?: () => void }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const { data: loc } = useLocations();
  const [f, setF] = useState({ label: initial?.label ?? "Home", recipient_name: initial?.recipient_name ?? me?.user.full_name ?? "", phone: initial?.phone ?? me?.user.phone ?? "", municipality: initial?.municipality ?? "", barangay: initial?.barangay ?? "", street: initial?.street ?? "", landmark: initial?.landmark ?? "", is_default: initial?.is_default ?? false });
  const [tried, setTried] = useState(false);
  const phone = f.phone.replace(/[\s-]/g, "");
  const errs = {
    recipient_name: f.recipient_name.trim().length < 2 ? "Enter the recipient's name" : undefined,
    phone: !PH_MOBILE.test(phone) ? "Enter a mobile number like 09171234567" : undefined,
    municipality: !f.municipality ? "Choose a municipality" : undefined,
    barangay: f.barangay.trim().length < 2 ? "Enter the barangay" : undefined,
    street: f.street.trim().length < 2 ? "Enter the purok, street or house number" : undefined,
  };
  const ok = !Object.values(errs).some(Boolean);
  const m = useMutation({
    mutationFn: () => { const body = { ...f, phone, landmark: f.landmark.trim() || null }; return initial ? put<Address>(identity(`/me/addresses/${initial.id}`), body) : post<Address>(identity("/me/addresses"), body); },
    onSuccess: (a) => { qc.invalidateQueries({ queryKey: ["addresses"] }); toast.success("Address saved"); onSaved(a); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const e = (k: keyof typeof errs) => (tried ? errs[k] : undefined);
  return (
    <form noValidate onSubmit={(ev) => { ev.preventDefault(); setTried(true); if (ok) m.mutate(); }} className="grid gap-3 sm:grid-cols-2">
      <Field label="Label" htmlFor="a-label"><Select id="a-label" value={f.label} onChange={(ev) => setF({ ...f, label: ev.target.value })}>{["Home", "Work", "Other"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
      <Field label="Recipient name" htmlFor="a-name" error={e("recipient_name")}><Input id="a-name" value={f.recipient_name} onChange={(ev) => setF({ ...f, recipient_name: ev.target.value })} autoComplete="name" /></Field>
      <Field label="Mobile number" htmlFor="a-phone" error={e("phone")}><Input id="a-phone" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(ev) => setF({ ...f, phone: ev.target.value })} placeholder="09XX XXX XXXX" /></Field>
      <Field label="Municipality" htmlFor="a-mun" error={e("municipality")}><Select id="a-mun" value={f.municipality} onChange={(ev) => setF({ ...f, municipality: ev.target.value })}><option value="">Choose…</option>{loc?.municipalities.map((x) => <option key={x.name}>{x.name}</option>)}</Select></Field>
      <Field label="Barangay" htmlFor="a-brgy" error={e("barangay")}><Input id="a-brgy" value={f.barangay} onChange={(ev) => setF({ ...f, barangay: ev.target.value })} placeholder="e.g. Caraycaray" /></Field>
      <Field label="Purok / street / house no." htmlFor="a-street" error={e("street")}><Input id="a-street" value={f.street} onChange={(ev) => setF({ ...f, street: ev.target.value })} placeholder="e.g. Purok 3, Rizal St." autoComplete="street-address" /></Field>
      <Field label="Landmark (optional)" htmlFor="a-land" className="sm:col-span-2"><Input id="a-land" value={f.landmark} onChange={(ev) => setF({ ...f, landmark: ev.target.value })} placeholder="e.g. beside the chapel" /></Field>
      <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={f.is_default} onChange={(ev) => setF({ ...f, is_default: ev.target.checked })} />Use as my default address</label>
      <div className="flex justify-end gap-2 sm:col-span-2">{onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}<Button type="submit" loading={m.isPending}>Save address</Button></div>
    </form>
  );
}

export function AddressesPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useAddresses();
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const [removing, setRemoving] = useState<Address | null>(null);
  const remove = useMutation({ mutationFn: (id: number) => del(identity(`/me/addresses/${id}`)), onSuccess: () => { qc.invalidateQueries({ queryKey: ["addresses"] }); setRemoving(null); toast.success("Address removed"); }, onError: (e) => toast.error(errorMessage(e)) });
  const makeDefault = useMutation({ mutationFn: (a: Address) => put(identity(`/me/addresses/${a.id}`), { ...a, is_default: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["addresses"] }); toast.success("Default address updated"); } });
  return (
    <div>
      <PageHeader title="My Addresses" description="Saved delivery addresses for faster checkout." actions={<Button onClick={() => setEditing("new")}><Plus />Add address</Button>} />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-32 rounded-xl" /> : data?.length ? (
        <div className="grid gap-4 md:grid-cols-2">{data.map((a) => (
          <Card key={a.id} className={cn("p-5", a.is_default && "ring-2 ring-primary/40")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-semibold text-heading"><Home className="h-4 w-4 text-primary" />{a.label}{a.is_default && <Badge tone="blue">Default</Badge>}</p>
                <p className="mt-1 text-sm text-heading">{a.recipient_name} · <span className="num">{a.phone}</span></p>
                <p className="mt-1 text-sm text-slate-600">{formatAddress(a)}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="icon" variant="ghost" onClick={() => setEditing(a)} aria-label={`Edit ${a.label} address`}><Pencil /></Button>
                <Button size="icon" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setRemoving(a)} aria-label={`Delete ${a.label} address`}><Trash2 /></Button>
              </div>
            </div>
            {!a.is_default && <Button size="sm" variant="link" className="mt-2 h-auto px-0" onClick={() => makeDefault.mutate(a)}>Set as default</Button>}
          </Card>))}</div>
      ) : <Card><EmptyState icon={MapPin} title="No saved addresses" description="Add one now, or save it during checkout." action={<Button onClick={() => setEditing("new")}><Plus />Add address</Button>} /></Card>}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing === "new" ? "Add address" : "Edit address"} size="lg">
        {editing && <AddressForm initial={editing === "new" ? undefined : editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />}
      </Dialog>
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Delete this address?" description={removing ? formatAddress(removing) : ""} confirmLabel="Delete" destructive loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
    </div>
  );
}

/* ================================================================== cart (select items across stores) */

export function CartPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data, isLoading, error } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const [selected, setSelected] = useState<Set<number> | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const all = useMemo(() => data?.groups.flatMap((g) => g.items) ?? [], [data]);
  const buyable = all.filter((i) => i.purchasable);
  // First load: "Buy now" selects just that product; otherwise everything that can be bought.
  useEffect(() => {
    if (!data || selected) return;
    const buy = Number(sp.get("buy"));
    setSelected(new Set(buyable.filter((i) => !buy || i.store_product_id === buy).map((i) => i.id)));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  // Drop selections for lines that left the cart.
  const sel = new Set([...(selected ?? [])].filter((id) => buyable.some((i) => i.id === id)));
  const toggle = (ids: number[], on: boolean) => setSelected(() => { const n = new Set(sel); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const update = useMutation({ mutationFn: ({ id, q }: { id: number; q: number }) => patch<Cart>(orders(`/cart/items/${id}`), { quantity: q }), onSuccess: (c) => qc.setQueryData(["cart"], c), onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({
    mutationFn: async (ids: number[]) => { let c: Cart | undefined; for (const id of ids) c = await del<Cart>(orders(`/cart/items/${id}`)); return c!; },
    onSuccess: (c, ids) => { qc.setQueryData(["cart"], c); setConfirmRemove(false); toast.success(ids.length > 1 ? `${ids.length} items removed` : "Removed from cart"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (error) return <ErrorState message={errorMessage(error)} />;
  const busyId = update.isPending ? update.variables?.id : undefined;
  const chosen = buyable.filter((i) => sel.has(i.id));
  const subtotal = chosen.reduce((n, i) => n + i.line_total, 0);
  const stores = new Set(data?.groups.filter((g) => g.items.some((i) => sel.has(i.id))).map((g) => g.store_id));
  const allOn = buyable.length > 0 && buyable.every((i) => sel.has(i.id));
  return (
    <div className="pb-28">
      <PageHeader title="Shopping Cart" description="Select what to buy now. Items from different stores check out together and become one order per store." />
      {isLoading ? <div className="space-y-4"><Skeleton className="h-16 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div> : !data?.groups.length ? (
        <Card><EmptyState icon={ShoppingCart} title="Your cart is empty" description="Search products across local stores and add them here." action={<Button asChild><Link to="/app/marketplace">Browse products</Link></Button>} /></Card>
      ) : (
        <div className="space-y-5">
          <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-heading"><Check on={allOn} onChange={(on) => toggle(buyable.map((i) => i.id), on)} label="Select all items" />Select all ({buyable.length})</label>
            <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" disabled={!sel.size} onClick={() => setConfirmRemove(true)}><Trash2 />Delete selected</Button>
          </Card>
          {data.groups.map((g) => {
            const ids = g.items.filter((i) => i.purchasable).map((i) => i.id);
            const groupOn = ids.length > 0 && ids.every((id) => sel.has(id));
            return (
              <Card key={g.store_id}>
                <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
                  <Check on={groupOn} onChange={(on) => toggle(ids, on)} label={`Select all from ${g.store_name}`} disabled={!ids.length} />
                  <Link to={`/app/stores/${g.store_id}`} className="group flex min-w-0 items-center gap-2"><StoreIcon className="h-4 w-4 text-primary" /><span className="truncate font-semibold text-heading group-hover:text-primary">{g.store_name}</span></Link>
                  <span className="ml-auto text-xs text-slate-500">{[g.offers_pickup && "Pickup", g.offers_delivery && "Delivery"].filter(Boolean).join(" · ")}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {g.items.map((it) => {
                    const busy = busyId === it.id;
                    const atMax = it.purchasable && it.quantity >= it.available_quantity;
                    return (
                      <div key={it.id} className={cn("flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5", !it.purchasable && "opacity-60", busy && "opacity-70")}>
                        <Check on={sel.has(it.id)} onChange={(on) => toggle([it.id], on)} label={`Select ${it.name}`} disabled={!it.purchasable} />
                        <Link to={`/app/products/${it.store_product_id}`} className="aspect-square h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white" tabIndex={-1} aria-hidden><ProductImage src={it.image_url} name={it.name} compact /></Link>
                        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                          <div className="min-w-0 flex-1">
                            <Link to={`/app/products/${it.store_product_id}`} className="font-medium leading-snug text-heading hover:text-primary">{it.name}</Link>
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
                            <Button size="icon" variant="ghost" className="text-slate-400 hover:bg-red-50 hover:text-red-600" disabled={remove.isPending} onClick={() => remove.mutate([it.id])} aria-label={`Remove ${it.name}`}><Trash2 /></Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {!!data?.groups.length && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-slate-200 bg-card/95 shadow-lift backdrop-blur lg:bottom-0 lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="text-sm text-slate-600">
              <p><b className="num text-heading">{chosen.reduce((n, i) => n + i.quantity, 0)}</b> item(s) from <b className="num text-heading">{stores.size}</b> store(s) selected</p>
              <p>Subtotal <span className="num ml-1 font-display text-xl font-bold text-heading">{formatPeso(subtotal)}</span> <span className="text-xs text-slate-400">+ delivery fees at checkout</span></p>
            </div>
            <Button size="lg" variant="accent" disabled={!chosen.length} onClick={() => nav(`/app/checkout?items=${chosen.map((i) => i.id).join(",")}`)}>Check out ({chosen.length})</Button>
          </div>
        </div>
      )}
      <ConfirmDialog open={confirmRemove} onOpenChange={setConfirmRemove} title={`Remove ${sel.size} item(s)?`} description="They'll be taken out of your cart." confirmLabel="Remove" destructive loading={remove.isPending} onConfirm={() => remove.mutate([...sel])} />
    </div>
  );
}

function Check({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-40" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />;
}

/* ================================================================== checkout (one place, one order per store) */

type Fulfil = "pickup" | "delivery";

export function CheckoutPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { me } = useAuth();
  const ids = useMemo(() => new Set((sp.get("items") ?? "").split(",").map(Number).filter(Boolean)), [sp]);
  const { data: cart, isLoading } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const addresses = useAddresses();
  const groups = (cart?.groups ?? []).map((g) => ({ ...g, items: g.items.filter((i) => i.purchasable && (!ids.size || ids.has(i.id))) })).filter((g) => g.items.length);
  const [mode, setMode] = useState<Record<number, Fulfil>>({});
  const [addrId, setAddrId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState(me?.user.phone ?? "");
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const [results, setResults] = useState<Record<number, { ok: boolean; text: string; orderId?: number }>>({});
  const keys = useRef<Record<number, string>>({});
  const fulfil = (g: (typeof groups)[number]): Fulfil => mode[g.store_id] ?? (g.offers_delivery ? "delivery" : "pickup");
  useEffect(() => { if (!addrId && addresses.data?.length) setAddrId((addresses.data.find((a) => a.is_default) ?? addresses.data[0]).id); }, [addresses.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const address = addresses.data?.find((a) => a.id === addrId);
  const anyDelivery = groups.some((g) => fulfil(g) === "delivery");
  const pending = groups.filter((g) => !results[g.store_id]?.ok);
  const fee = (g: (typeof groups)[number]) => (fulfil(g) === "delivery" ? DELIVERY_FEE : 0);
  const subtotal = (g: (typeof groups)[number]) => g.items.reduce((n, i) => n + i.line_total, 0);
  const total = groups.reduce((n, g) => n + subtotal(g) + fee(g), 0);
  const cleanPhone = phone.replace(/[\s-]/g, "");
  const errors = {
    phone: !PH_MOBILE.test(cleanPhone) ? "Enter a mobile number like 09171234567" : undefined,
    address: anyDelivery && !address ? "Choose or add a delivery address" : undefined,
    reference: reference.trim() && reference.trim().length < 4 ? "Reference numbers are at least 4 characters" : undefined,
  };
  const valid = !Object.values(errors).some(Boolean);
  const place = useMutation({
    mutationFn: async () => {
      const out: typeof results = { ...results };
      for (const g of pending) {
        keys.current[g.store_id] ??= crypto.randomUUID();
        const f = fulfil(g);
        try {
          const o = (await api.post<Order>(orders("/checkout"), {
            store_id: g.store_id, fulfillment_type: f, item_ids: g.items.map((i) => i.id),
            delivery_address: f === "delivery" && address ? formatAddress(address) : null,
            contact_phone: cleanPhone, notes: notes.trim() || null, payment_method: method,
            payment_reference: needsReference(method) && reference.trim() ? reference.trim() : null,
          }, { headers: { "Idempotency-Key": keys.current[g.store_id] } })).data;
          out[g.store_id] = { ok: true, text: o.order_number, orderId: o.id };
        } catch (e) {
          const status = (e as { response?: { status: number } }).response?.status;
          if (status && status >= 400 && status < 500) delete keys.current[g.store_id]; // a definite "no": next try is a new attempt
          out[g.store_id] = { ok: false, text: errorMessage(e) };
        }
      }
      return out;
    },
    onSuccess: (out) => {
      setResults(out);
      qc.invalidateQueries({ queryKey: ["cart"] }); qc.invalidateQueries({ queryKey: ["orders"] });
      const okN = Object.values(out).filter((r) => r.ok).length;
      const failed = groups.filter((g) => !out[g.store_id]?.ok);
      if (!failed.length) {
        toast.success(okN > 1 ? `${okN} orders placed, one for each store. Your items are reserved.` : "Order placed. Your items are reserved.");
        const only = Object.values(out).find((r) => r.ok && r.orderId);
        nav(okN === 1 && only ? `/app/orders/${only.orderId}` : "/app/orders");
      } else toast.error(`${failed.length} store order(s) could not be placed. See the details below.`);
    },
  });
  if (isLoading) return <Skeleton className="h-80 rounded-xl" />;
  if (!groups.length) return <Card><EmptyState icon={ShoppingCart} title="Nothing to check out" description="Select items in your cart first." action={<Button asChild><Link to="/app/cart">Back to cart</Link></Button>} /></Card>;
  const submit = () => { setTried(true); if (valid) place.mutate(); else toast.error("Please complete the highlighted details."); };
  const err = (k: keyof typeof errors) => (tried ? errors[k] : undefined);
  return (
    <div className="pb-24 lg:pb-0">
      <Link to="/app/cart" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Back to cart</Link>
      <PageHeader title="Checkout" description={groups.length > 1 ? `${groups.length} stores · each store receives its own order` : `Ordering from ${groups[0].store_name}`} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Step n={1} title="Your details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer name" htmlFor="c-name"><Input id="c-name" value={me?.user.full_name ?? ""} readOnly className="bg-slate-50" /></Field>
              <Field label="Contact number" htmlFor="c-phone" error={err("phone")}><Input id="c-phone" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09XX XXX XXXX" /></Field>
            </div>
          </Step>
          <Step n={2} title="Delivery or pickup">
            <div className="space-y-3">
              {groups.map((g) => (
                <div key={g.store_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <p className="flex min-w-0 items-center gap-2 font-semibold text-heading"><StoreIcon className="h-4 w-4 shrink-0 text-primary" /><span className="truncate">{g.store_name}</span></p>
                  <div className="flex gap-2" role="radiogroup" aria-label={`How to get your order from ${g.store_name}`}>
                    {([["delivery", Truck, `Delivery · ${formatPeso(DELIVERY_FEE)}`, g.offers_delivery], ["pickup", StoreIcon, "Pickup · Free", g.offers_pickup]] as const).map(([v, I, t, ok]) => (
                      <button key={v} type="button" role="radio" aria-checked={fulfil(g) === v} disabled={!ok} onClick={() => setMode({ ...mode, [g.store_id]: v })}
                        className={cn("inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40", fulfil(g) === v ? "border-primary bg-sky-soft text-heading ring-1 ring-primary" : "border-slate-200 text-slate-600 hover:border-slate-300")}>
                        <I className="h-4 w-4" />{ok ? t : `${v === "pickup" ? "Pickup" : "Delivery"} not offered`}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Step>
          {anyDelivery && (
            <Step n={3} title="Delivery address">
              {addresses.isLoading ? <Skeleton className="h-20" /> : (
                <div className="space-y-3">
                  {addresses.data?.map((a) => (
                    <label key={a.id} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition", addrId === a.id ? "border-primary bg-sky-soft/60 ring-1 ring-primary" : "border-slate-200 hover:border-slate-300")}>
                      <input type="radio" name="addr" className="mt-1 h-4 w-4 accent-emerald-600" checked={addrId === a.id} onChange={() => setAddrId(a.id)} />
                      <span className="text-sm"><b className="text-heading">{a.label}</b>{a.is_default && <Badge tone="blue" className="ml-2">Default</Badge>}<span className="block text-heading">{a.recipient_name} · <span className="num">{a.phone}</span></span><span className="block text-slate-600">{formatAddress(a)}</span></span>
                    </label>
                  ))}
                  {adding || !addresses.data?.length
                    ? <div className="rounded-xl border border-dashed border-slate-300 p-4"><p className="mb-3 text-sm font-semibold text-heading">New address</p><AddressForm onSaved={(a) => { setAddrId(a.id); setAdding(false); if (!phone) setPhone(a.phone); }} onCancel={addresses.data?.length ? () => setAdding(false) : undefined} /></div>
                    : <Button variant="outline" onClick={() => setAdding(true)}><Plus />Add a new address</Button>}
                  {err("address") && <p className="text-sm font-medium text-red-600" role="alert">{err("address")}</p>}
                </div>
              )}
            </Step>
          )}
          <Step n={anyDelivery ? 4 : 3} title="Instructions (optional)">
            <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Call when you arrive · leave with the guard · ripe bananas please" aria-label="Delivery or pickup instructions" />
          </Step>
          <Step n={anyDelivery ? 5 : 4} title="Payment method">
            <PaymentOptions value={method} onChange={setMethod} />
            {needsReference(method) && (
              <div className="mt-4"><Field label="Reference number (you can add it later)" htmlFor="c-ref" error={err("reference")} hint="If you've already paid the store, enter the reference from your receipt. Otherwise, add it from the order page after paying.">
                <Input id="c-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={64} placeholder="e.g. 1234 567 890" /></Field></div>
            )}
          </Step>
        </div>
        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader><CardTitle>Order summary</CardTitle><span className="text-xs text-slate-500">{groups.length} store{groups.length > 1 ? "s" : ""}</span></CardHeader>
          <CardContent className="space-y-4">
            {groups.map((g) => {
              const r = results[g.store_id];
              return (
                <div key={g.store_id} className={cn("space-y-2 rounded-xl border p-3", r?.ok ? "border-emerald-200 bg-emerald-50/50" : r ? "border-red-200 bg-red-50/50" : "border-slate-200")}>
                  <p className="flex items-center justify-between gap-2 text-sm font-semibold text-heading"><span className="truncate">{g.store_name}</span>{r?.ok ? <Badge tone="green"><CheckCircle2 className="h-3 w-3" />{r.text}</Badge> : <span className="text-xs font-normal text-slate-500">{fulfil(g) === "delivery" ? "Delivery" : "Pickup"}</span>}</p>
                  {g.items.map((i) => (
                    <div key={i.id} className="flex items-center gap-2 text-sm">
                      <div className="aspect-square h-9 w-9 shrink-0 overflow-hidden rounded-md border border-slate-100 bg-white"><ProductImage src={i.image_url} name={i.name} compact /></div>
                      <span className="min-w-0 flex-1 truncate text-slate-700"><span className="num font-semibold text-heading">{i.quantity}×</span> {i.name}</span>
                      <span className="num">{formatPeso(i.line_total)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-100 pt-2 text-xs text-slate-500"><span>Subtotal + {fulfil(g) === "delivery" ? "delivery" : "pickup"}</span><span className="num font-semibold text-heading">{formatPeso(subtotal(g) + fee(g))}</span></div>
                  {r && !r.ok && <p className="text-xs text-red-700" role="alert">{r.text}</p>}
                </div>
              );
            })}
            <div className="flex justify-between font-display text-lg font-bold text-heading"><span>Total</span><span className="num">{formatPeso(total)}</span></div>
            <Button className="hidden w-full lg:inline-flex" size="lg" variant="accent" loading={place.isPending} onClick={submit}>Place order{pending.length > 1 ? `s (${pending.length})` : ""} · <span className="num">{formatPeso(total)}</span></Button>
            <p className="flex gap-2 text-xs text-slate-500"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />Stock is reserved the moment each store's order is placed.</p>
          </CardContent>
        </Card>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-card/95 p-3 backdrop-blur lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}>
        <Button className="w-full" size="lg" variant="accent" loading={place.isPending} onClick={submit}>Place order · <span className="num">{formatPeso(total)}</span></Button>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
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

