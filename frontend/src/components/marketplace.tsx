import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ChevronLeft, ExternalLink, Map as MapIcon, ChevronRight, Clock, Cpu, Eye, ImageOff, Info, ShieldCheck, MapPin, Minus, Package, Phone, PlayCircle, Plus, Search, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles, Star, Store as StoreIcon, Tag, Truck, Users, X } from "lucide-react";
import { catalog, errorMessage, get, identity, orders, post } from "@/services/api";
import type { Cart, Category, Listing, SearchHit, SearchResponse, Store } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatPeso, timeAgo } from "@/utils/format";
import { productTitle } from "@/utils/format";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { Badge, StatusBadge } from "./ui/badge";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { EmptyState, ErrorState, Skeleton } from "./ui/misc";
import { ProductImage, categoryIcon } from "./ProductImage";
import { usePriceChange } from "@/hooks/livePrices";
import { CategoryRail } from "./CategoryTiles";
import { LogoBadge, categoryIcon as directoryIcon, directionsUrl, type DirectoryListing } from "./directory/parts";
import { flyToCart, showCartToast } from "./CartFeedback";
import { FollowButton, PhotoNotice, useLocations, PriceTag, ReportPhotoButton, SellerPhotoBadge, StorePhoto, photoSource, ProductVideo, RatingSold, ReviewsPanel, ShareButton, Shelf, WishlistButton, rememberViewed, useStoreSocial } from "./shop";

/** What a product card needs: a search hit, or a plain listing (home shelves, wishlist, recently viewed). */
export type CardHit = Omit<SearchHit, "score" | "offer_count" | "lowest_price"> & Partial<Pick<SearchHit, "offer_count" | "lowest_price">>;

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => get<Category[]>(catalog("/categories")), staleTime: 10 * 60_000 });
export const useCities = () => useQuery({ queryKey: ["cities"], queryFn: () => get<string[]>(identity("/stores/cities")), staleTime: 10 * 60_000 });
/** Active products (and how many are in stock) per store id, for store cards. */
export const useStoreCounts = () => useQuery({ queryKey: ["store-counts"], queryFn: () => get<Record<string, { products: number; in_stock: number }>>(catalog("/stores/product-counts")), staleTime: 60_000 });

/*
 * Navigation memory. Links into a product or store page carry `state.from` (the full URL of the list
 * the shopper came from, filters and all) so "Back" returns there instead of a fixed page.
 */
export type NavFrom = { from?: string; fromLabel?: string };
function useHere(): NavFrom {
  const loc = useLocation();
  return { from: loc.pathname + loc.search };
}
const useCameFrom = () => (useLocation().state ?? {}) as NavFrom;

/** The element whose product photo should fly to the cart: the nearest [data-fly-source] around the clicked button. */
export const flySource = (e: ReactMouseEvent<Element>) => e.currentTarget.closest("[data-fly-source]");

export function useAddToCart() {
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const busy = useRef(new Set<number>()); // ignore double-clicks while the same product is being added
  const m = useMutation({
    mutationFn: (v: { id: number; qty: number; name?: string; from?: Element | null }) =>
      post<Cart>(orders("/cart/items"), { store_product_id: v.id, quantity: v.qty }),
    onSuccess: (cart, v) => {
      qc.setQueryData(["cart"], cart); // badge and totals update straight away: no refetch, no page reload
      flyToCart(v.from);
      showCartToast(v.name ? `${v.qty > 1 ? `${v.qty} × ` : ""}${v.name} successfully added to your cart!` : "Product successfully added to your cart!");
    },
    onError: (e) => toast.error(errorMessage(e), { id: "cart-error" }),
    onSettled: (_d, _e, v) => { busy.current.delete(v.id); },
  });
  return (id: number, qty = 1, opts: { name?: string; from?: Element | null } = {}) => {
    if (!me) { nav(`/login?next=${encodeURIComponent(location.pathname)}`); toast("Log in as a customer to add items to your cart."); return; }
    if (me.user.role !== "customer") { toast.error("Only customer accounts can place orders.", { id: "cart-role" }); return; }
    if (busy.current.has(id)) return;
    busy.current.add(id);
    m.mutate({ id, qty, ...opts });
  };
}

/** "was ₱X" badge for a price that changed while the page was open. */
export function LivePriceNote({ listingId, current }: { listingId: number; current: number }) {
  const change = usePriceChange(listingId);
  if (!change || Number(change.new_price) !== current) return null;
  const down = Number(change.new_price) < Number(change.old_price);
  return (
    <span className={cn("ml-2 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 align-middle font-sans text-[11px] font-semibold leading-none", down ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")} title={`Changed ${timeAgo(change.changed_at)}`}>
      <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" /></span>
      was <s className="font-normal">{formatPeso(change.old_price)}</s>
    </span>
  );
}

/* ------------------------------------------------------------------ shared product bits */

/** Stock in one line, by purpose: red = out, orange = low, blue = quantity information. */
function StockLine({ status, qty, updated, className }: { status: string; qty: number; updated: string | null; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm", className)}>
      <StatusBadge status={status} />
      {status !== "out_of_stock" && status !== "unavailable" && <span className="num inline-flex items-center gap-1 font-medium text-primary"><Package className="h-3.5 w-3.5" />{qty} available</span>}
      {updated && <span className="inline-flex items-center gap-1 text-slate-500"><Clock className="h-3.5 w-3.5" />Updated {timeAgo(updated)}</span>}
    </div>
  );
}

/** Price comparison hint (orange = price highlight), only when other stores really sell the same product. */
function PriceHint({ lowest, count, cheaper }: { lowest: boolean; count: number; cheaper?: ReactNode }) {
  if (count < 2) return null;
  return lowest
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"><Tag className="h-3.5 w-3.5" />Lowest price of {count} stores</span>
    : <>{cheaper}</>;
}

function QtyStepper({ qty, setQty, max, disabled }: { qty: number; setQty: (n: number) => void; max: number; disabled?: boolean }) {
  return (
    <div className="flex h-12 items-center rounded-lg border border-slate-200 bg-card" role="group" aria-label="Quantity">
      <button type="button" className="grid h-full w-11 place-items-center text-slate-500 hover:text-heading disabled:opacity-40" disabled={disabled || qty <= 1} onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
      <span className="num w-10 text-center font-semibold text-heading" aria-live="polite">{qty}</span>
      <button type="button" className="grid h-full w-11 place-items-center text-slate-500 hover:text-heading disabled:opacity-40" disabled={disabled || qty >= max} onClick={() => setQty(Math.min(max, qty + 1))} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

/* ------------------------------------------------------------------ product card + quick view */

export function ProductCard({ hit, base }: { hit: CardHit; base: string }) {
  const add = useAddToCart();
  const here = useHere();
  const [quick, setQuick] = useState(false);
  const offers = hit.offer_count ?? 1;
  const cheapest = offers > 1 && hit.price === hit.lowest_price;
  const soldOut = hit.stock_status === "out_of_stock" || hit.stock_status === "unavailable";
  const title = productTitle(hit.name, hit.brand) + ("variant" in hit && hit.variant ? ` ${hit.variant}` : "");
  return (
    <Card data-fly-source className="group flex flex-col overflow-hidden rounded-2xl transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lift">
      <div className="relative">
        <Link to={`${base}/${hit.listing_id}`} state={here} className="relative block aspect-square overflow-hidden border-b border-slate-100 bg-white" tabIndex={-1} aria-hidden>
          <ProductImage src={hit.image_url} name={title} className={cn("transition-transform duration-500 ease-out group-hover:scale-105", soldOut && "opacity-60 grayscale")} />
          {soldOut ? <span className={cn("absolute inset-x-0 bottom-0 py-1 text-center text-[11px] font-semibold uppercase tracking-wide text-white", hit.stock_status === "unavailable" ? "bg-slate-600/90" : "bg-red-600/90")}>{hit.stock_status === "unavailable" ? "Temporarily unavailable" : "Out of stock"}</span>
            : <PhotoNotice url={hit.image_url} className="absolute bottom-2 left-2" />}
        </Link>
        <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5">
          {hit.discount_pct ? <span className="num rounded-md bg-orange-700 px-1.5 py-0.5 text-xs font-extrabold text-white shadow-sm">-{hit.discount_pct}%</span> : null}
          {cheapest && <Badge tone="amber" className="shadow-sm">Lowest price</Badge>}
          {offers > 1 && !cheapest && <Badge className="shadow-sm">{offers} stores</Badge>}
          {hit.video_url && <Badge tone="navy" className="shadow-sm"><PlayCircle className="h-3 w-3" />Video</Badge>}
        </div>
        <div className="absolute right-2.5 top-2.5 flex flex-col gap-1.5">
          <WishlistButton id={hit.listing_id} name={title} />
          <button type="button" onClick={() => setQuick(true)} aria-label={`Quick view: ${title}`}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-slate-700 shadow-card ring-1 ring-black/5 transition hover:text-primary sm:opacity-0 sm:focus-visible:opacity-100 sm:group-hover:opacity-100 dark:text-neutral-900">
            <Eye className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="hidden text-[11px] font-semibold uppercase tracking-wide text-slate-400 sm:block">{hit.category}</p>
        <Link to={`${base}/${hit.listing_id}`} state={here} className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-heading hover:text-primary sm:text-base">
          {title}{hit.unit ? <span className="font-normal text-slate-500"> · {hit.unit}</span> : null}
        </Link>
        <RatingSold avg={hit.rating_avg} count={hit.rating_count} sold={hit.sold_count} className="mt-1.5" />
        <p className="mt-2 flex min-w-0 items-center gap-1 text-xs text-slate-500"><StoreIcon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{hit.store_name}</span><span className="hidden text-slate-300 sm:inline">·</span><MapPin className="hidden h-3.5 w-3.5 shrink-0 sm:inline" /><span className="hidden sm:inline">{hit.city}</span></p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-3 sm:pt-4">
          <div className="min-w-0">
            <PriceTag price={hit.price} was={hit.compare_at_price} pct={hit.discount_pct} size="sm" after={<LivePriceNote listingId={hit.listing_id} current={hit.price} />} />
            <div className="mt-1 flex items-center gap-2"><StatusBadge status={hit.stock_status} />{hit.stock_status === "low_stock" && <span className="num text-[11px] font-medium text-amber-700">{hit.available_quantity} left</span>}</div>
          </div>
          <Button size="icon" variant="accent" aria-label={`Add ${title} to cart`} disabled={soldOut} onClick={(e) => add(hit.listing_id, 1, { name: title, from: flySource(e) })}><ShoppingCart /></Button>
        </div>
      </div>
      <QuickView hit={hit} base={base} open={quick} onOpenChange={setQuick} />
    </Card>
  );
}

/** Quick product preview in a modal: enough to decide and add to cart without leaving the list. */
function QuickView({ hit, base, open, onOpenChange }: { hit: CardHit; base: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const add = useAddToCart();
  const here = useHere();
  const [qty, setQty] = useState(1);
  useEffect(() => { if (open) setQty(1); }, [open]);
  const title = productTitle(hit.name, hit.brand);
  const soldOut = hit.stock_status === "out_of_stock";
  const max = Math.max(1, Math.min(99, hit.available_quantity));
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={[hit.category, hit.unit].filter(Boolean).join(" · ")} size="xl">
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:gap-6">
        <div data-fly-source className="aspect-square max-h-[40dvh] overflow-hidden rounded-xl border border-slate-200 bg-white sm:max-h-none"><ProductImage src={hit.image_url} name={title} className="p-4" /></div>
        <div className="flex min-w-0 flex-col">
          <PriceTag price={hit.price} was={hit.compare_at_price} pct={hit.discount_pct} size="lg" />
          <RatingSold avg={hit.rating_avg} count={hit.rating_count} sold={hit.sold_count} className="mt-2 text-sm" />
          <div className="mt-2"><PriceHint lowest={hit.price === hit.lowest_price} count={hit.offer_count ?? 1}
            cheaper={<span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">From <span className="num">{formatPeso(hit.lowest_price ?? hit.price)}</span> at another store</span>} /></div>
          <StockLine className="mt-4" status={hit.stock_status} qty={hit.available_quantity} updated={hit.inventory_updated_at} />
          <div className="mt-4 flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm">
            <StoreIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <div className="min-w-0"><p className="font-semibold text-heading">{hit.store_name}</p><p className="text-slate-500">{hit.address}</p></div>
          </div>
          {hit.description && <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-slate-600">{hit.description}</p>}
          <div className="mt-5 flex items-center gap-3 sm:mt-auto sm:pt-5">
            <QtyStepper qty={qty} setQty={setQty} max={max} disabled={soldOut} />
            <Button size="lg" variant="accent" className="h-12 flex-1" disabled={soldOut}
              onClick={(e) => { add(hit.listing_id, Math.min(qty, max), { name: title, from: e.currentTarget.closest("[role=dialog]")?.querySelector("[data-fly-source]") }); onOpenChange(false); }}>
              <ShoppingCart />{soldOut ? "Out of stock" : "Add to cart"}
            </Button>
            <WishlistButton id={hit.listing_id} name={title} className="h-12 w-12" />
          </div>
          <Link to={`${base}/${hit.listing_id}`} state={here} className="mt-3 text-center text-sm font-medium text-primary hover:underline">View full details, reviews and other stores</Link>
        </div>
      </div>
    </Dialog>
  );
}

/** Loading placeholder with the same shape as ProductCard, so the grid doesn't jump when results arrive. */
export function ProductCardSkeleton() {
  return (
    <Card className="flex flex-col overflow-hidden">
      <Skeleton className="aspect-square rounded-none" />
      <div className="space-y-2 p-3 sm:p-4">
        <Skeleton className="hidden h-3 w-16 sm:block" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <div className="flex items-end justify-between pt-3">
          <div className="space-y-2"><Skeleton className="h-5 w-16" /><Skeleton className="h-4 w-20 rounded-full" /></div>
          <Skeleton className="h-9 w-9 rounded-lg" />
        </div>
      </div>
    </Card>
  );
}

/** Numbered pagination: first, last, and a window around the current page, with ellipses between. */
function PageNav({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const items: (number | "gap")[] = [];
  nums.forEach((p, i) => { if (i && p - nums[i - 1] > 1) items.push("gap"); items.push(p); });
  return (
    <nav className="mt-8 flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
      <Button variant="outline" size="sm" className="h-9" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft />Prev</Button>
      {items.map((it, i) => it === "gap"
        ? <span key={`g${i}`} className="px-1 text-sm text-slate-400">…</span>
        : <button key={it} type="button" onClick={() => onPage(it)} aria-current={it === page ? "page" : undefined}
            className={cn("num h-9 min-w-9 rounded-lg px-2 text-sm font-semibold transition", it === page ? "bg-primary text-primary-fg shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-heading")}>{it}</button>)}
      <Button variant="outline" size="sm" className="h-9" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next<ChevronRight /></Button>
    </nav>
  );
}

export function SearchMetaBar({ meta, total }: { meta?: SearchResponse["search"]; total?: number }) {
  if (!meta) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
      <span><b className="num text-heading">{total}</b> products from <b className="num text-heading">{meta.stores_searched}</b> stores</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5" title={`Worker processes: ${meta.worker_pids.join(", ")}`}>
        <Cpu className="h-3 w-3" />{meta.mode === "parallel" ? `parallel · ${meta.workers} workers` : "sequential"} · <span className="num">{meta.elapsed_ms.toFixed(0)} ms</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ marketplace */

/** Stores whose name, town or address match the search: "Naval" lists every store in Naval. */
function MatchingStores({ q, storeBase }: { q: string; storeBase: string }) {
  const here = useHere();
  const { data: cities } = useCities();
  const { data: counts } = useStoreCounts();
  const { data, isLoading } = useQuery({ queryKey: ["stores", q, "", ""], queryFn: () => get<Store[]>(identity("/stores"), { q }), placeholderData: keepPreviousData });
  if (isLoading || !data?.length) return null;
  const town = cities?.find((c) => c.toLowerCase() === q.trim().toLowerCase());
  const shown = data.slice(0, 6);
  return (
    <section className="mb-8" aria-label="Matching stores">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold"><StoreIcon className="h-5 w-5 text-slate-400" />{town ? `Stores in ${town}` : `Stores matching “${q}”`} <span className="num text-sm font-medium text-slate-500">({data.length})</span></h2>
        {data.length > shown.length && <Link to={`${storeBase}?q=${encodeURIComponent(q)}`} state={here} className="text-sm font-medium text-primary hover:underline">See all {data.length} stores</Link>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((s) => <StoreCard key={s.id} s={s} to={`${storeBase}/${s.id}`} counts={counts?.[String(s.id)]} compact />)}</div>
    </section>
  );
}

export function MarketplaceView({ base, storeBase = base.replace(/products$/, "stores"), title = "Product Marketplace" }: { base: string; storeBase?: string; title?: string }) {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [showFilters, setShowFilters] = useState(false);
  const { data: cats } = useCategories();
  const { data: cities } = useCities();
  const params = useMemo(() => Object.fromEntries([...sp.entries()].filter(([, v]) => v !== "")), [sp]);
  const page = Number(sp.get("page") ?? 1);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["search", params], queryFn: () => get<SearchResponse>(catalog("/search"), { page_size: 24, ...params }), placeholderData: keepPreviousData,
  });
  useEffect(() => setQ(sp.get("q") ?? ""), [sp]);
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== "page") n.delete("page"); setSp(n); };
  const active = ["category_id", "city", "min_price", "max_price", "in_stock", "on_sale"].filter((k) => sp.get(k));
  const clearFilters = () => { const n = new URLSearchParams(); if (sp.get("q")) n.set("q", sp.get("q")!); if (sp.get("sort")) n.set("sort", sp.get("sort")!); setSp(n); };
  const clearAll = () => { const n = new URLSearchParams(); if (sp.get("sort")) n.set("sort", sp.get("sort")!); setSp(n); };
  const goToPage = (p: number) => { set("page", p > 1 ? String(p) : null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const catName = cats?.find((c) => String(c.id) === sp.get("category_id"))?.name;
  const qParam = sp.get("q")?.trim() ?? "";
  // Removable chips for everything that narrows the results.
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (qParam) chips.push({ key: "q", label: `“${qParam}”`, clear: () => set("q", null) });
  if (sp.get("category_id")) chips.push({ key: "category_id", label: catName ?? "Category", clear: () => set("category_id", null) });
  if (sp.get("city")) chips.push({ key: "city", label: sp.get("city")!, clear: () => set("city", null) });
  if (sp.get("min_price") || sp.get("max_price")) {
    const lo = sp.get("min_price"), hi = sp.get("max_price");
    chips.push({ key: "price", label: lo && hi ? `₱${lo} – ₱${hi}` : lo ? `From ₱${lo}` : `Up to ₱${hi}`, clear: () => { const n = new URLSearchParams(sp); n.delete("min_price"); n.delete("max_price"); n.delete("page"); setSp(n); } });
  }
  if (sp.get("in_stock") === "true") chips.push({ key: "in_stock", label: "In stock only", clear: () => set("in_stock", null) });
  if (sp.get("on_sale") === "true") chips.push({ key: "on_sale", label: "On sale", clear: () => set("on_sale", null) });
  // Remount the uncontrolled price inputs whenever the URL values change (e.g. "Clear filters"), so they never show stale numbers.
  const priceKey = `${sp.get("min_price") ?? ""}-${sp.get("max_price") ?? ""}`;

  const filters = (
    <div className="space-y-5">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Category</p>
        <Select value={sp.get("category_id") ?? ""} onChange={(e) => set("category_id", e.target.value)} aria-label="Category">
          <option value="">All categories</option>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select></div>
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Municipality</p>
        <Select value={sp.get("city") ?? ""} onChange={(e) => set("city", e.target.value)} aria-label="Municipality">
          <option value="">All municipalities</option>{cities?.map((c) => <option key={c}>{c}</option>)}
        </Select></div>
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Price (₱)</p>
        <div key={priceKey} className="flex items-center gap-2">
          <Input type="number" min={0} placeholder="Min" defaultValue={sp.get("min_price") ?? ""} onBlur={(e) => { if (e.target.value !== (sp.get("min_price") ?? "")) set("min_price", e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} aria-label="Minimum price" />
          <span className="text-slate-400">–</span>
          <Input type="number" min={0} placeholder="Max" defaultValue={sp.get("max_price") ?? ""} onBlur={(e) => { if (e.target.value !== (sp.get("max_price") ?? "")) set("max_price", e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} aria-label="Maximum price" />
        </div></div>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-emerald-600" checked={sp.get("in_stock") === "true"} onChange={(e) => set("in_stock", e.target.checked ? "true" : null)} />
        In stock only
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-amber-500" checked={sp.get("on_sale") === "true"} onChange={(e) => set("on_sale", e.target.checked ? "true" : null)} />
        <Tag className="h-3.5 w-3.5 text-amber-600" />On sale
      </label>
      {active.length > 0 && <Button variant="ghost" size="sm" onClick={clearFilters}><X />Clear filters</Button>}
    </div>
  );

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-[26px]">{catName && !qParam ? catName : title}</h1>
          <p className="mt-1 text-sm text-slate-500">{catName && !qParam ? `${catName} from every participating store. Sort by price to find the cheapest.` : "Search products and local stores at once, and compare prices."}</p>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); set("q", q.trim() || null); }}>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products or stores, e.g. rice, coca cola, Naval…" className="h-11 pl-9" aria-label="Search products or stores" />
          </div>
          <Button type="submit" size="lg" className="h-11">Search</Button>
          <Button type="button" variant="outline" size="lg" className="relative h-11 lg:hidden" onClick={() => setShowFilters(!showFilters)} aria-label={`Filters${active.length ? ` (${active.length} active)` : ""}`} aria-expanded={showFilters}>
            <SlidersHorizontal />
            {active.length > 0 && <span className="num absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-fg">{active.length}</span>}
          </Button>
        </form>
        <CategoryRail active={sp.get("category_id") ? Number(sp.get("category_id")) : null} onPick={(id) => set("category_id", id ? String(id) : null)} />
      </div>
      {qParam && <MatchingStores q={qParam} storeBase={storeBase} />}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <aside className={cn("lg:block", showFilters ? "block" : "hidden")}><Card className="p-4 lg:sticky lg:top-24">{filters}</Card></aside>
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <SearchMetaBar meta={data?.search} total={data?.total} />
            <Select className="h-9 w-auto" value={sp.get("sort") ?? "relevance"} onChange={(e) => set("sort", e.target.value === "relevance" ? null : e.target.value)} aria-label="Sort">
              <option value="relevance">Best match</option><option value="best_selling">Best selling</option><option value="top_rated">Top rated</option>
              <option value="discount">Biggest discount</option><option value="newest">Newest</option><option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option><option value="availability">Most available</option>
            </Select>
          </div>
          {chips.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <button key={c.key} type="button" onClick={c.clear} className="group inline-flex items-center gap-1 rounded-full border border-navy-100 bg-navy-50 py-1 pl-3 pr-2 text-xs font-medium text-heading transition hover:border-navy-200 dark:border-emerald-200 dark:bg-emerald-50 dark:text-emerald-800" aria-label={`Remove filter: ${c.label}`}>
                  {c.label}<X className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" />
                </button>
              ))}
              {chips.length > 1 && <button type="button" onClick={clearAll} className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-heading hover:underline">Clear all</button>}
            </div>
          )}
          {error ? <ErrorState message={errorMessage(error)} onRetry={refetch} /> : isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <ProductCardSkeleton key={i} />)}</div>
          ) : data?.items.length ? (
            <>
              <div className={cn("grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 transition-opacity", isFetching && "opacity-60")} aria-busy={isFetching}>{data.items.map((h) => <ProductCard key={h.listing_id} hit={h} base={base} />)}</div>
              <PageNav page={page} pages={Math.ceil(data.total / data.page_size)} onPage={goToPage} />
            </>
          ) : (
            <Card><EmptyState icon={Search} title={qParam ? `No products named “${qParam}”` : "No products found"}
              description={chips.length ? "Nothing matches all of these filters. Try a different spelling, a broader category, or remove a filter." : "Try a different spelling or a broader search."}
              action={chips.length ? <Button variant="outline" onClick={clearAll}><X />Clear search and filters</Button> : undefined} /></Card>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ product details */

/** Add to cart, then go straight to the cart with only this item selected for checkout. */
function useBuyNow(cartHref: string) {
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: { id: number; qty: number }) => post<Cart>(orders("/cart/items"), { store_product_id: v.id, quantity: v.qty }),
    onSuccess: (cart, v) => { qc.setQueryData(["cart"], cart); nav(`${cartHref}?buy=${v.id}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return {
    pending: m.isPending,
    buy: (id: number, qty: number) => {
      if (!me) { nav(`/login?next=${encodeURIComponent(location.pathname)}`); toast("Log in as a customer to buy."); return; }
      if (me.user.role !== "customer") { toast.error("Only customer accounts can place orders."); return; }
      m.mutate({ id, qty });
    },
  };
}

export function ProductDetailView({ base, storeBase, listBase, homeHref }: { base: string; storeBase: string; listBase: string; homeHref: string }) {
  const { id } = useParams();
  const add = useAddToCart();
  const buyNow = useBuyNow("/app/cart");
  const came = useCameFrom();
  const here = useHere();
  const photo = useRef<HTMLDivElement>(null);
  const [qty, setQty] = useState(1);
  const [shot, setShot] = useState(0);
  const [storeInfo, setStoreInfo] = useState(false);
  const { data, isLoading, error } = useQuery({ queryKey: ["listing", id], queryFn: () => get<{ listing: Listing; other_offers: Listing[]; related: Listing[]; availability_note: string }>(catalog(`/listings/${id}`)) });
  const social = useStoreSocial(data?.listing.store_id);
  useEffect(() => { setQty(1); setShot(0); }, [id]);
  useEffect(() => { if (data) rememberViewed(data.listing.listing_id, data.listing.category_id); }, [data]);
  if (isLoading) return <div className="grid grid-cols-1 gap-8 md:grid-cols-2"><Skeleton className="aspect-square rounded-2xl" /><div className="space-y-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-6 w-1/3" /><Skeleton className="h-32" /></div></div>;
  if (error || !data) return <ErrorState message={errorMessage(error, "Product not found")} />;
  const l = data.listing;
  const all = [l, ...data.other_offers].sort((a, b) => a.price - b.price);
  const cheapest = all[0];
  const maxQty = Math.max(1, Math.min(99, l.available_quantity));
  const unavailable = l.stock_status === "unavailable";
  const soldOut = l.stock_status === "out_of_stock" || unavailable;
  const title = productTitle(l.name, l.brand) + (l.variant ? ` ${l.variant}` : "");
  const categoryHref = `${listBase}?category_id=${l.category_id}`;
  const gallery = [l.image_url, ...(l.images ?? []).map((g) => g.url)].filter(Boolean) as string[];
  const current = gallery[Math.min(shot, Math.max(0, gallery.length - 1))] ?? null;
  // Hopping between offers of the same product keeps the original list as the "Back" target.
  const keep: NavFrom = came.from ? came : here;
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-slate-500">
            <li><Link to={homeHref} className="hover:text-heading">Home</Link></li>
            <li aria-hidden><ChevronRight className="h-3.5 w-3.5 text-slate-300" /></li>
            <li><Link to={listBase} className="hover:text-heading">Marketplace</Link></li>
            <li aria-hidden><ChevronRight className="h-3.5 w-3.5 text-slate-300" /></li>
            <li><Link to={categoryHref} className="hover:text-heading">{l.category}</Link></li>
            <li aria-hidden><ChevronRight className="h-3.5 w-3.5 text-slate-300" /></li>
            <li className="min-w-0 max-w-[16rem] truncate font-medium text-heading" aria-current="page">{title}</li>
          </ol>
        </nav>
        {came.from && <Button variant="outline" size="sm" asChild><Link to={came.from}><ArrowLeft />{came.fromLabel ?? "Back to results"}</Link></Button>}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          <div ref={photo} className="relative aspect-square overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <ProductImage src={current} name={title} className="p-4 sm:p-6" />
            {l.discount_pct ? <span className="num absolute left-4 top-4 rounded-lg bg-orange-700 px-2 py-1 text-sm font-extrabold text-white shadow">-{l.discount_pct}%</span> : null}
          </div>
          {gallery.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Product photos">
              {gallery.map((g, i) => (
                <button key={g} type="button" role="tab" aria-selected={i === shot} aria-label={`Photo ${i + 1} of ${gallery.length}`} onClick={() => setShot(i)}
                  className={cn("aspect-square h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition", i === shot ? "border-primary" : "border-slate-200 hover:border-slate-300")}>
                  <ProductImage src={g} name={title} compact />
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {photoSource(current) === "seller" ? <SellerPhotoBadge />
              : <p className="flex items-start gap-1.5 text-xs text-slate-600"><ImageOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />{photoSource(current) === "library" ? "Reference photo, not the store's own. Check the brand, variant and size below." : "The store hasn't uploaded a photo of this product yet."}</p>}
            <ReportPhotoButton listingId={l.listing_id} />
          </div>
          {l.video_url && <div className="mt-4"><p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-heading"><PlayCircle className="h-4 w-4 text-primary" />Product video</p><ProductVideo url={l.video_url} title={title} /></div>}
        </div>
        <div className="min-w-0">
          <Link to={categoryHref} className="inline-flex items-center rounded-full bg-sky-soft px-2.5 py-1 text-xs font-semibold text-primary hover:bg-navy-50">{l.category}</Link>
          <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{title}</h1>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {[["Brand", l.brand], ["Variant", l.variant], ["Size / weight", l.unit]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex gap-1.5"><dt className="text-slate-500">{k}:</dt><dd className="font-medium text-heading">{v}</dd></div>
            ))}
          </dl>
          <RatingSold avg={l.rating_avg} count={l.rating_count} sold={l.sold_count} className="mt-2 text-sm" />

          <div className="mt-5 rounded-2xl border border-slate-200 bg-card p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              <PriceTag price={l.price} was={l.compare_at_price} pct={l.discount_pct} size="lg" after={<LivePriceNote listingId={l.listing_id} current={l.price} />} />
              <div className="mb-1"><PriceHint lowest={cheapest.listing_id === l.listing_id} count={all.length}
                cheaper={<Link to={`${base}/${cheapest.listing_id}`} state={keep} className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100">
                  <span className="num">{formatPeso(l.price - cheapest.price)}</span> cheaper at {cheapest.store_name}<ChevronRight className="h-3.5 w-3.5" /></Link>} /></div>
            </div>
            <div className="mt-4 rounded-xl bg-emerald-50 p-3 ring-1 ring-inset ring-emerald-100">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-800">Stock availability</p>
              <StockLine status={l.stock_status} qty={l.available_quantity} updated={l.inventory_updated_at} />
            </div>
            <div className="mt-5 flex items-center gap-3">
              <QtyStepper qty={qty} setQty={setQty} max={maxQty} disabled={soldOut} />
              {!soldOut && <span className="num text-xs text-slate-500">Max {maxQty}</span>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Button size="lg" variant="outline" className="h-12 border-primary text-primary hover:bg-sky-soft" disabled={soldOut} onClick={() => add(l.listing_id, Math.min(qty, maxQty), { name: title, from: photo.current })}>
                <ShoppingCart />{unavailable ? "Unavailable" : soldOut ? "Out of stock" : "Add to cart"}
              </Button>
              <Button size="lg" variant="accent" className="h-12" disabled={soldOut} loading={buyNow.pending} onClick={() => buyNow.buy(l.listing_id, Math.min(qty, maxQty))}>
                <ShoppingBag />Buy now · <span className="num">{formatPeso(l.price * Math.min(qty, maxQty))}</span>
              </Button>
            </div>
            <div className="mt-3 flex gap-3">
              <WishlistButton id={l.listing_id} name={title} withLabel className="flex-1" />
              <ShareButton title={title} path={`${base}/${l.listing_id}`} className="flex-1" />
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-slate-200 bg-card p-3">
            <div className="flex items-center gap-3">
              <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl"><StorePhoto url={l.store_photo_url} name={l.store_name} compact /></span>
              <div className="min-w-0 flex-1">
                <Link to={`${storeBase}/${l.store_id}`} state={here} className="block truncate font-semibold text-heading hover:text-primary">{l.store_name}</Link>
                <p className="flex items-start gap-1 text-sm text-slate-500"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />{l.address}</p>
              </div>
              <FollowButton storeId={l.store_id} storeName={l.store_name} size="sm" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
              {social.data && <><span className="num inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{social.data.followers} followers</span><span className="num inline-flex items-center gap-1"><ShoppingBag className="h-3.5 w-3.5" />{social.data.sold_count} sold</span></>}
              <button type="button" onClick={() => setStoreInfo(true)} className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"><Info className="h-3.5 w-3.5" />Hours & contact</button>
            </div>
          </div>

          {l.description && <div className="mt-5"><h2 className="text-sm font-semibold text-heading">Description</h2><p className="mt-1 whitespace-pre-line leading-relaxed text-slate-600">{l.description}</p></div>}
          <p className="mt-4 flex gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><Info className="h-4 w-4 shrink-0 text-emerald-600" />{data.availability_note}</p>
        </div>
      </div>

      {all.length > 1 && (
        <Card className="mt-10">
          <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-lg font-semibold">Compare prices across {all.length} stores</h2></div>
          <div className="divide-y divide-slate-100">
            {all.map((o, i) => {
              const isCurrent = o.listing_id === l.listing_id;
              return (
                <div key={o.listing_id} className={cn("grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-4 sm:grid-cols-[1fr_auto_6rem_7rem]", isCurrent && "bg-sky-soft/60")}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-heading">{o.store_name}{i === 0 && <Badge tone="amber">Lowest</Badge>}{isCurrent && <Badge tone="navy">Viewing</Badge>}</p>
                    <p className="text-sm text-slate-500">{o.city} · updated {timeAgo(o.inventory_updated_at)}</p>
                  </div>
                  <p className="num text-right font-display text-lg font-bold text-heading sm:order-3 sm:text-base">{formatPeso(o.price)}</p>
                  <div className="sm:order-2"><StatusBadge status={o.stock_status} /></div>
                  <div className="text-right sm:order-4">{!isCurrent && <Button variant="outline" size="sm" className="w-full sm:w-28" asChild><Link to={`${base}/${o.listing_id}`} state={keep}>View offer</Link></Button>}</div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <div className="mt-10"><ReviewsPanel listingId={l.listing_id} /></div>
      <Shelf title="You may also like" subtitle={`More ${l.category} from local stores`} icon={Sparkles} items={data.related} seeAll={categoryHref} render={(h) => <ProductCard hit={h} base={base} />} />
      <StoreInfoDialog storeId={l.store_id} open={storeInfo} onOpenChange={setStoreInfo} storeHref={`${storeBase}/${l.store_id}`} />
    </div>
  );
}

/** Store details in a modal, so the shopper can check hours or delivery without leaving the product. */
function StoreInfoDialog({ storeId, open, onOpenChange, storeHref }: { storeId: number; open: boolean; onOpenChange: (o: boolean) => void; storeHref: string }) {
  const here = useHere();
  const { data: s, isLoading } = useQuery({ queryKey: ["store", String(storeId)], enabled: open, queryFn: () => get<Store>(identity(`/stores/${storeId}`)) });
  const { data: counts } = useStoreCounts();
  const c = counts?.[String(storeId)];
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={s?.name ?? "Store"} description={s ? [s.business_category, s.city].filter(Boolean).join(" · ") : undefined}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button><Button asChild><Link to={storeHref} state={here}>Browse all products</Link></Button></>}>
      {isLoading || !s ? <div className="space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-2/3" /></div> : (
        <div className="space-y-3 text-sm text-slate-600">
          {s.business_description && <p>{s.business_description}</p>}
          <p className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{s.address}</p>
          {s.opening_hours && <p className="flex gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{s.opening_hours}</p>}
          {s.phone && <p className="flex gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><a href={`tel:${s.phone}`} className="text-primary hover:underline">{s.phone}</a></p>}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {c && <Badge tone="blue" className="num">{c.products} products</Badge>}
            {s.offers_pickup && <Badge><StoreIcon className="h-3 w-3" />Pickup</Badge>}
            {s.offers_delivery && <Badge><Truck className="h-3 w-3" />Delivery</Badge>}
          </div>
        </div>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ stores */

const BUSINESS_TYPES = ["Grocery", "Convenience", "Hardware", "Clothing", "School & Office Supplies", "General Merchandise"];

export function StoreDirectoryView({ base, title = "Explore Stores", productsHref }: { base: string; title?: string; productsHref?: string }) {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const city = sp.get("city") ?? "";
  const category = sp.get("category") ?? "";
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const update = (patch: Record<string, string>) => { const n = new URLSearchParams(sp); Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); setSp(n, { replace: true }); };
  // Search as you type, a moment after the last keystroke. The URL keeps it, so Back restores the results.
  useEffect(() => { const t = setTimeout(() => { if (text.trim() !== q) update({ q: text.trim() }); }, 300); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: loc } = useLocations();
  const cities = loc?.municipalities.map((m) => m.name);
  const { data: counts } = useStoreCounts();
  const { data, isLoading, error } = useQuery({ queryKey: ["stores", q, city, category], queryFn: () => get<Store[]>(identity("/stores"), { q: q || undefined, city: city || undefined, category: category || undefined }), placeholderData: keepPreviousData });
  const town = city || cities?.find((c) => c.toLowerCase() === q.trim().toLowerCase());
  return (
    <div>
      <div className="mb-6"><h1 className="text-2xl font-bold sm:text-[26px]">{title}</h1><p className="mt-1 text-sm text-slate-500">Local businesses in Biliran Province. Every store is checked by EasyMart: its location, details and photos of the actual store.</p></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px_220px]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="h-11 pl-9" placeholder="Store name or municipality, e.g. Naval" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search stores by name or municipality" /></div>
        <Select className="h-11" value={city} onChange={(e) => update({ city: e.target.value })} aria-label="Municipality"><option value="">All municipalities</option>{cities?.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select className="h-11" value={category} onChange={(e) => update({ category: e.target.value })} aria-label="Business type">
          <option value="">All business types</option>{BUSINESS_TYPES.map((c) => <option key={c}>{c}</option>)}
        </Select>
      </div>
      {!!cities?.length && (
        <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label="Browse by municipality">
          <span className="text-xs font-medium text-slate-500">Municipality:</span>
          {loc!.municipalities.map(({ name: c, store_count: n }) => {
            const on = town === c;
            return <button key={c} type="button" aria-pressed={on} onClick={() => { setText(""); update({ q: "", city: on ? "" : c }); }}
              className={cn("inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition", on ? "border-primary bg-primary text-primary-fg" : "border-slate-200 bg-card text-slate-600 hover:border-slate-300 hover:text-heading")}><MapPin className="h-3 w-3" />{c}<span className="num opacity-70">{n}</span></button>;
          })}
        </div>
      )}
      {data && <p className="num mb-3 flex flex-wrap items-center gap-x-3 text-sm text-slate-500"><span><b className="text-heading">{data.length}</b> {data.length === 1 ? "store" : "stores"}{town ? <> in <b className="text-heading">{town}</b></> : q ? <> matching “{q}”</> : null}</span>
        {q && !town && productsHref && <Link to={`${productsHref}?q=${encodeURIComponent(q)}`} className="font-medium text-primary hover:underline">Search products for “{q}” instead</Link>}</p>}
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-52 rounded-xl" />)}</div> :
        data?.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((s) => <StoreCard key={s.id} s={s} to={`${base}/${s.id}`} counts={counts?.[String(s.id)]} />)}</div> :
          <Card><EmptyState icon={StoreIcon} title={town ? `No verified stores in ${town} yet` : q || category ? "No stores match your search" : "No verified stores yet"}
            description={q || city || category ? "Try another municipality or store name." : "Stores appear here once EasyMart has checked their Biliran location and photos of the actual store."}
            action={q || city || category ? <Button variant="outline" onClick={() => { setText(""); setSp(new URLSearchParams(), { replace: true }); }}><X />Show all stores</Button> : undefined} /></Card>}
      <DirectorySection town={town} q={town ? "" : q} category={category} partnerIds={data?.map((s) => s.id)} mapHref={base.replace(/stores$/, "map")} storeBase={base} />
    </div>
  );
}

/* Store Directory business types -> directory categories. Types with no directory equivalent show none. */
const TYPE_TO_DIRECTORY: Record<string, string> = {
  Grocery: "supermarket,grocery,public_market", Convenience: "grocery", Hardware: "hardware,construction",
  "General Merchandise": "general_merchandise,mall",
};

/** Directory businesses (identity.directory_listings) that are not EasyMart partners, under the partner stores. */
function DirectorySection({ town, q, category, partnerIds, mapHref, storeBase }: { town?: string; q: string; category: string; partnerIds?: number[]; mapHref: string; storeBase: string }) {
  const dirCategory = category ? TYPE_TO_DIRECTORY[category] : undefined;
  const skip = !!category && !dirCategory;
  const { data, isLoading } = useQuery({
    queryKey: ["directory", town ?? "", dirCategory ?? "", q], enabled: !skip, placeholderData: keepPreviousData,
    queryFn: () => get<{ items: DirectoryListing[] }>(identity("/directory"), { municipality: town || undefined, category: dirCategory, q: q || undefined }),
  });
  if (skip) return null;
  // A listing linked to a partner store already appears above as that store.
  const shown = new Set(partnerIds ?? []);
  const items = (data?.items ?? []).filter((x) => !(x.linked_store && shown.has(x.linked_store.id)));
  const mapLink = (extra: Record<string, string>) => `${mapHref}?${new URLSearchParams({ ...(town ? { municipality: town } : {}), ...extra })}`;
  return (
    <section className="mt-10" aria-labelledby="dir-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-8">
        <div>
          <h2 id="dir-heading" className="text-lg font-bold text-heading">Other local businesses{town ? ` in ${town}` : " in Biliran"}</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Not on EasyMart yet, so you can't order from them here. Listed from OpenStreetMap and local research; EasyMart hasn't checked them in person.</p>
        </div>
        <Link to={mapLink(q ? { q } : {})} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"><MapIcon className="h-4 w-4" />See them on the map</Link>
      </div>
      {isLoading ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        : !items.length ? <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">No other businesses listed{town ? ` in ${town}` : ""}{q ? ` matching “${q}”` : ""} yet.</p>
        : <>
          <p className="num mb-3 text-sm text-slate-500"><b className="text-heading">{items.length}</b> {items.length === 1 ? "business" : "businesses"}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((x) => {
              const Icon = directoryIcon(x.category);
              const pinned = x.latitude != null;
              return (
                <Card key={x.id} className="flex flex-col p-4">
                  <div className="flex items-start gap-3">
                    <LogoBadge listing={x} className="h-10 w-10 shrink-0 text-sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-heading">{x.name}</p>
                      <p className="flex items-center gap-1 text-xs text-slate-500"><Icon className="h-3.5 w-3.5" />{x.category_label}</p>
                    </div>
                  </div>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b className="font-semibold text-slate-700">{x.barangay ? `Brgy. ${x.barangay}, ` : ""}{x.municipality}</b> · {x.address}</span></p>
                  <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3 text-xs">
                    <Badge tone="gray">Not on EasyMart yet</Badge>
                    {x.linked_store && <Link to={`${storeBase}/${x.linked_store.id}`} className="font-semibold text-primary hover:underline">View Store</Link>}
                    {pinned ? <>
                      <Link to={mapLink({ q: x.name })} className="font-semibold text-primary hover:underline">View on map</Link>
                      <a href={directionsUrl(x)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-heading hover:text-primary">Directions<ExternalLink className="h-3 w-3" /></a>
                    </> : <span className="text-slate-500">Location not yet confirmed</span>}
                  </div>
                </Card>
              );
            })}
          </div>
        </>}
    </section>
  );
}

export function StoreCard({ s, to, counts, compact }: { s: Store; to: string; counts?: { products: number; in_stock: number }; compact?: boolean }) {
  const here = useHere();
  return (
    <Link to={to} state={here} className="group block">
      <Card className="flex h-full flex-col overflow-hidden transition group-hover:-translate-y-0.5 group-hover:border-slate-300 group-hover:shadow-lift">
        {!compact && <div className="h-32 border-b border-slate-100"><StorePhoto url={s.photo_url} name={s.name} /></div>}
        <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy font-display text-lg font-bold text-white">
            {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : (s.business_name ?? s.name).slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-heading group-hover:text-primary">{s.name}</p>
            <p className="text-xs font-medium text-slate-500">{s.business_category}</p>
          </div>
          {s.status === "active" && <Badge tone="green" className="shrink-0">Open</Badge>}
        </div>
        {!compact && s.business_description && <p className="mt-3 line-clamp-2 text-sm text-slate-500">{s.business_description}</p>}
        <div className="mt-3 space-y-1 text-xs text-slate-500">
          <p className="flex items-start gap-1.5"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b className="font-semibold text-slate-700">{s.barangay ? `Brgy. ${s.barangay}, ` : ""}{s.city}</b> · {s.address}</span></p>
          {!compact && s.opening_hours && <p className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{s.opening_hours}</p>}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
          {counts ? <Badge tone="blue" className="num"><Package className="h-3 w-3" />{counts.products} products{counts.in_stock < counts.products ? ` · ${counts.in_stock} in stock` : ""}</Badge> : <Badge tone="gray">No products yet</Badge>}
          {s.offers_pickup && <Badge>Pickup</Badge>}
          {s.offers_delivery && <Badge><Truck className="h-3 w-3" />Delivery</Badge>}
        </div>
        </div>
      </Card>
    </Link>
  );
}

export function StoreDetailView({ productBase, back }: { productBase: string; back: string }) {
  const { id } = useParams();
  const came = useCameFrom();
  const here = useHere();
  // Category and in-store search live in the URL, so coming back from a product restores them.
  const [sp, setSp] = useSearchParams();
  const cat = sp.get("cat") ? Number(sp.get("cat")) : null;
  const [find, setFindText] = useState(sp.get("find") ?? "");
  const setParam = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true, state: came }); };
  const setCat = (c: number | null) => setParam("cat", c ? String(c) : null);
  const setFind = (v: string) => { setFindText(v); setParam("find", v.trim() || null); };
  const add = useAddToCart();
  const store = useQuery({ queryKey: ["store", id], queryFn: () => get<Store>(identity(`/stores/${id}`)) });
  const listings = useQuery({ queryKey: ["store-listings", id], queryFn: () => get<Listing[]>(catalog(`/stores/${id}/listings`)) });
  const social = useStoreSocial(Number(id));
  const rating = useQuery({ queryKey: ["reviews", `/stores/${id}/reviews`, 1], queryFn: () => get<{ summary: { count: number; average: number | null } }>(orders(`/stores/${id}/reviews`)) });
  const tab = sp.get("tab") === "reviews" ? "reviews" : "products";
  if (store.error) return <ErrorState message={errorMessage(store.error, "Store not found")} />;
  const s = store.data;
  const cats = [...new Map((listings.data ?? []).map((l) => [l.category_id, l.category])).entries()];
  const term = find.trim().toLowerCase();
  const shown = (listings.data ?? []).filter((l) => (!cat || l.category_id === cat) && (!term || productTitle(l.name, l.brand).toLowerCase().includes(term)));
  const inStock = (listings.data ?? []).filter((l) => l.stock_status === "in_stock" || l.stock_status === "low_stock").length;
  const toProduct: NavFrom = { ...here, fromLabel: `Back to ${s?.name ?? "store"}` };
  return (
    <div>
      <Link to={came.from ?? back} className="mb-5 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />{came.from ? "Back" : "All stores"}</Link>
      <Card className="overflow-hidden">
        <div className="relative h-40 sm:h-56">
          <StorePhoto url={s?.cover_url ?? s?.photo_url ?? social.data?.cover_url ?? social.data?.photo_url} name={s?.name ?? "this store"} />
        </div>
        <div className="-mt-10 flex flex-col gap-4 px-6 pb-5 sm:flex-row sm:items-end">
          <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border-4 border-card bg-navy font-display text-3xl font-bold text-white shadow-card">{s?.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : s?.name.slice(0, 1)}</span>
          <div className="min-w-0 flex-1">
            {s ? <>
              <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">{s.name}<Badge tone={s.status === "active" ? "green" : "gray"}>{s.status === "active" ? "Open" : "Temporarily closed"}</Badge></h1>
              <p className="text-sm text-slate-500">{s.business_category} · {s.barangay ? `Brgy. ${s.barangay}, ` : ""}{s.city}, Biliran</p>
            </> : <Skeleton className="h-8 w-60" />}
          </div>
          {s && <FollowButton storeId={s.id} storeName={s.name} className="sm:mb-1" />}
        </div>
        <div className="grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 text-center sm:grid-cols-4">
          {[
            { label: "Products", value: listings.data ? `${listings.data.length}` : "–", hint: listings.data ? `${inStock} in stock` : undefined, icon: Package },
            { label: "Rating", value: rating.data?.summary.count ? (rating.data.summary.average ?? 0).toFixed(1) : "New", hint: rating.data?.summary.count ? `${rating.data.summary.count} reviews` : "No reviews yet", icon: Star },
            { label: "Sold", value: social.data ? String(social.data.sold_count) : "–", hint: "items delivered", icon: ShoppingBag },
            { label: "Followers", value: social.data ? String(social.data.followers) : "–", hint: undefined, icon: Users },
          ].map((m) => (
            <div key={m.label} className="px-3 py-3">
              <p className="num flex items-center justify-center gap-1.5 font-display text-lg font-bold text-heading"><m.icon className="h-4 w-4 text-primary" />{m.value}</p>
              <p className="text-xs text-slate-500">{m.label}{m.hint ? ` · ${m.hint}` : ""}</p>
            </div>
          ))}
        </div>
        {s && <div className="grid gap-4 border-t border-slate-100 px-6 py-4 text-sm text-slate-600 sm:grid-cols-3">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><MapPin className="h-4 w-4 shrink-0 text-slate-400" />{s.address}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.address}`)}`} target="_blank" rel="noreferrer"
              className="font-semibold text-primary hover:underline">View on Map</a></p>
          {s.opening_hours && <p className="flex items-center gap-2"><Clock className="h-4 w-4 shrink-0 text-slate-400" />{s.opening_hours}</p>}
          {s.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0 text-slate-400" /><a href={`tel:${s.phone}`} className="hover:text-primary">{s.phone}</a></p>}
          {s.owner_name && <p className="flex items-center gap-2"><Users className="h-4 w-4 shrink-0 text-slate-400" />Owner: {s.owner_name}</p>}
          {s.business_description && <p className="sm:col-span-3">{s.business_description}</p>}
          {(s.photos?.length ?? 0) > 0 && (
            <div className="sm:col-span-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Store photos checked by EasyMart</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {s.photos!.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200"><img src={p.url} alt={`${s.name}: ${p.kind} photo`} className="h-full w-full object-cover" loading="lazy" /></a>)}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 sm:col-span-3">
            {s.offers_pickup && <Badge><StoreIcon className="h-3 w-3" />Pickup</Badge>}
            {s.offers_delivery && <Badge><Truck className="h-3 w-3" />Delivery</Badge>}
          </div>
        </div>}
      </Card>
      <div className="mt-6 flex gap-1 border-b border-slate-200" role="tablist">
        {(["products", "reviews"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setParam("tab", t === "products" ? null : t)}
            className={cn("-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition", tab === t ? "border-primary text-heading" : "border-transparent text-slate-500 hover:text-heading")}>
            {t === "products" ? "Products" : `Reviews${rating.data?.summary.count ? ` (${rating.data.summary.count})` : ""}`}
          </button>
        ))}
      </div>
      {tab === "reviews" ? <div className="mt-6"><ReviewsPanel storeId={Number(id)} title="What customers say" /></div> : <>
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <Button size="sm" className="shrink-0" variant={cat === null ? "default" : "outline"} onClick={() => setCat(null)}>All <span className="num opacity-70">{listings.data?.length ?? 0}</span></Button>
          {cats.map(([cid, name]) => { const I = categoryIcon(name); return <Button key={cid} size="sm" className="shrink-0" variant={cat === cid ? "default" : "outline"} onClick={() => setCat(cat === cid ? null : cid)} aria-pressed={cat === cid}><I />{name}</Button>; })}
        </div>
        <div className="relative w-full shrink-0 lg:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="h-9 pl-9" placeholder={s ? `Search ${s.name}` : "Search this store"} value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search this store's products" />
        </div>
      </div>
      <Card className="mt-4">
        {listings.isLoading ? <div className="divide-y divide-slate-100">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="flex items-center gap-4 px-5 py-3"><Skeleton className="h-14 w-14 rounded-lg" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/4" /></div><Skeleton className="h-5 w-16" /></div>)}</div> : shown.length ? (
          <div className="divide-y divide-slate-100">
            {shown.map((l) => {
              const title = productTitle(l.name, l.brand) + (l.variant ? ` ${l.variant}` : "");
              const out = l.stock_status === "out_of_stock" || l.stock_status === "unavailable";
              return (
                <div key={l.listing_id} data-fly-source className={cn("flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50/60 sm:gap-4 sm:px-5", out && "opacity-60")}>
                  <Link to={`${productBase}/${l.listing_id}`} state={toProduct} className="aspect-square h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white" tabIndex={-1} aria-hidden><ProductImage src={l.image_url} name={title} compact /></Link>
                  <Link to={`${productBase}/${l.listing_id}`} state={toProduct} className="min-w-0 flex-1">
                    <p className="truncate font-medium text-heading hover:text-primary">{title} <span className="font-normal text-slate-500">{l.unit}</span></p>
                    <p className="text-xs text-slate-500">{l.category}{!out && <span className="num text-primary"> · {l.available_quantity} available</span>}</p>
                  </Link>
                  <StatusBadge status={l.stock_status} className="hidden sm:inline-flex" />
                  <p className="num shrink-0 text-right font-semibold text-heading sm:w-24">{formatPeso(l.price)}</p>
                  <Button size="icon" variant="accent" className="shrink-0" disabled={out} onClick={(e) => add(l.listing_id, 1, { name: title, from: flySource(e) })} aria-label={`Add ${title} to cart`}><ShoppingCart /></Button>
                </div>
              );
            })}
          </div>
        ) : <EmptyState icon={term ? Search : undefined} title={term ? `No products match “${find.trim()}”` : "No products in this category yet"}
              action={term || cat ? <Button variant="outline" size="sm" onClick={() => { setFindText(""); setSp(new URLSearchParams(), { replace: true, state: came }); }}><X />Show all products</Button> : undefined} />}
      </Card>
      </>}
    </div>
  );
}
