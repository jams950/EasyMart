import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Clock, Cpu, Info, MapPin, Minus, Phone, Plus, Search, ShoppingCart, SlidersHorizontal, Store as StoreIcon, Truck, X } from "lucide-react";
import { catalog, errorMessage, get, identity, orders, post } from "@/services/api";
import type { Category, Listing, SearchHit, SearchResponse, Store } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatPeso, timeAgo } from "@/utils/format";
import { productTitle } from "@/utils/format";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { Badge, StatusBadge } from "./ui/badge";
import { Card } from "./ui/card";
import { EmptyState, ErrorState, Skeleton } from "./ui/misc";
import { ProductImage, categoryIcon } from "./ProductImage";
import { usePriceChange } from "@/hooks/livePrices";
import { CategoryRail } from "./CategoryTiles";

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => get<Category[]>(catalog("/categories")), staleTime: 10 * 60_000 });
export const useCities = () => useQuery({ queryKey: ["cities"], queryFn: () => get<string[]>(identity("/stores/cities")), staleTime: 10 * 60_000 });

export function useAddToCart() {
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: { id: number; qty?: number }) => post(orders("/cart/items"), { store_product_id: v.id, quantity: v.qty ?? 1 }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["cart"] }); toast.success("Added to cart", { action: { label: "View cart", onClick: () => nav("/app/cart") } }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (id: number, qty?: number) => {
    if (!me) { nav(`/login?next=${encodeURIComponent(location.pathname)}`); toast("Log in as a customer to add items to your cart."); return; }
    if (me.user.role !== "customer") { toast.error("Only customer accounts can place orders."); return; }
    m.mutate({ id, qty });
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

export function ProductCard({ hit, base }: { hit: SearchHit; base: string }) {
  const add = useAddToCart();
  const cheapest = hit.offer_count > 1 && hit.price === hit.lowest_price;
  const soldOut = hit.stock_status === "out_of_stock";
  return (
    <Card className="group flex flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-lift">
      <Link to={`${base}/${hit.listing_id}`} className="relative block aspect-square overflow-hidden border-b border-slate-100 bg-white" tabIndex={-1} aria-hidden>
        <ProductImage src={hit.image_url} name={productTitle(hit.name, hit.brand)} className={cn("transition-transform duration-500 ease-out group-hover:scale-105", soldOut && "opacity-60 grayscale")} />
        <div className="absolute left-3 top-3 flex gap-1.5">
          {cheapest && <Badge tone="green" className="bg-white/95 shadow-sm">Lowest price</Badge>}
          {hit.offer_count > 1 && !cheapest && <Badge className="bg-white/95 shadow-sm">{hit.offer_count} stores</Badge>}
        </div>
        {soldOut && <span className="absolute inset-x-0 bottom-0 bg-navy/80 py-1 text-center text-[11px] font-semibold uppercase tracking-wide text-white">Out of stock</span>}
      </Link>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="hidden text-[11px] font-semibold uppercase tracking-wide text-slate-400 sm:block">{hit.category}</p>
        <Link to={`${base}/${hit.listing_id}`} className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-navy hover:text-emerald-700 sm:text-base">
          {productTitle(hit.name, hit.brand)}{hit.unit ? <span className="font-normal text-slate-500"> · {hit.unit}</span> : null}
        </Link>
        <p className="mt-2 flex min-w-0 items-center gap-1 text-xs text-slate-500"><StoreIcon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{hit.store_name}</span><span className="hidden text-slate-300 sm:inline">·</span><MapPin className="hidden h-3.5 w-3.5 shrink-0 sm:inline" /><span className="hidden sm:inline">{hit.city}</span></p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-3 sm:pt-4">
          <div>
            <p className="num font-display text-base font-bold text-navy sm:text-lg">{formatPeso(hit.price)}<LivePriceNote listingId={hit.listing_id} current={hit.price} /></p>
            <div className="mt-1 flex items-center gap-2"><StatusBadge status={hit.stock_status} /><span className="hidden text-[11px] text-slate-400 sm:inline">{timeAgo(hit.inventory_updated_at)}</span></div>
          </div>
          <Button size="icon" variant="accent" aria-label={`Add ${hit.name} to cart`} disabled={hit.stock_status === "out_of_stock"} onClick={() => add(hit.listing_id)}><ShoppingCart /></Button>
        </div>
      </div>
    </Card>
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
            className={cn("num h-9 min-w-9 rounded-lg px-2 text-sm font-semibold transition", it === page ? "bg-navy text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-navy")}>{it}</button>)}
      <Button variant="outline" size="sm" className="h-9" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next<ChevronRight /></Button>
    </nav>
  );
}

export function SearchMetaBar({ meta, total }: { meta?: SearchResponse["search"]; total?: number }) {
  if (!meta) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
      <span><b className="num text-navy">{total}</b> results from <b className="num text-navy">{meta.stores_searched}</b> stores</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5" title={`Worker processes: ${meta.worker_pids.join(", ")}`}>
        <Cpu className="h-3 w-3" />{meta.mode === "parallel" ? `parallel · ${meta.workers} workers` : "sequential"} · <span className="num">{meta.elapsed_ms.toFixed(0)} ms</span>
      </span>
    </div>
  );
}

export function MarketplaceView({ base, title = "Product Marketplace" }: { base: string; title?: string }) {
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
  const active = ["category_id", "city", "min_price", "max_price", "in_stock"].filter((k) => sp.get(k));
  const clearFilters = () => { const n = new URLSearchParams(); if (sp.get("q")) n.set("q", sp.get("q")!); if (sp.get("sort")) n.set("sort", sp.get("sort")!); setSp(n); };
  const clearAll = () => { const n = new URLSearchParams(); if (sp.get("sort")) n.set("sort", sp.get("sort")!); setSp(n); };
  const goToPage = (p: number) => { set("page", p > 1 ? String(p) : null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  // Removable chips for everything that narrows the results.
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (sp.get("q")) chips.push({ key: "q", label: `“${sp.get("q")}”`, clear: () => set("q", null) });
  if (sp.get("category_id")) chips.push({ key: "category_id", label: cats?.find((c) => String(c.id) === sp.get("category_id"))?.name ?? "Category", clear: () => set("category_id", null) });
  if (sp.get("city")) chips.push({ key: "city", label: sp.get("city")!, clear: () => set("city", null) });
  if (sp.get("min_price") || sp.get("max_price")) {
    const lo = sp.get("min_price"), hi = sp.get("max_price");
    chips.push({ key: "price", label: lo && hi ? `₱${lo} – ₱${hi}` : lo ? `From ₱${lo}` : `Up to ₱${hi}`, clear: () => { const n = new URLSearchParams(sp); n.delete("min_price"); n.delete("max_price"); n.delete("page"); setSp(n); } });
  }
  if (sp.get("in_stock") === "true") chips.push({ key: "in_stock", label: "In stock only", clear: () => set("in_stock", null) });
  // Remount the uncontrolled price inputs whenever the URL values change (e.g. "Clear filters"), so they never show stale numbers.
  const priceKey = `${sp.get("min_price") ?? ""}-${sp.get("max_price") ?? ""}`;

  const filters = (
    <div className="space-y-5">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Category</p>
        <Select value={sp.get("category_id") ?? ""} onChange={(e) => set("category_id", e.target.value)} aria-label="Category">
          <option value="">All categories</option>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select></div>
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Location</p>
        <Select value={sp.get("city") ?? ""} onChange={(e) => set("city", e.target.value)} aria-label="City">
          <option value="">All cities</option>{cities?.map((c) => <option key={c}>{c}</option>)}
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
      {active.length > 0 && <Button variant="ghost" size="sm" onClick={clearFilters}><X />Clear filters</Button>}
    </div>
  );

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div><h1 className="text-2xl font-bold sm:text-[26px]">{title}</h1><p className="mt-1 text-sm text-slate-500">Search every participating store at once and compare prices.</p></div>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); set("q", q.trim() || null); }}>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products, e.g. rice, coca cola, hammer…" className="h-11 pl-9" aria-label="Search products" />
          </div>
          <Button type="submit" size="lg" className="h-11">Search</Button>
          <Button type="button" variant="outline" size="lg" className="relative h-11 lg:hidden" onClick={() => setShowFilters(!showFilters)} aria-label={`Filters${active.length ? ` (${active.length} active)` : ""}`} aria-expanded={showFilters}>
            <SlidersHorizontal />
            {active.length > 0 && <span className="num absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-500 px-1 text-[11px] font-bold text-white">{active.length}</span>}
          </Button>
        </form>
        <CategoryRail active={sp.get("category_id") ? Number(sp.get("category_id")) : null} onPick={(id) => set("category_id", id ? String(id) : null)} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <aside className={cn("lg:block", showFilters ? "block" : "hidden")}><Card className="p-4 lg:sticky lg:top-24">{filters}</Card></aside>
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <SearchMetaBar meta={data?.search} total={data?.total} />
            <Select className="h-9 w-auto" value={sp.get("sort") ?? "relevance"} onChange={(e) => set("sort", e.target.value === "relevance" ? null : e.target.value)} aria-label="Sort">
              <option value="relevance">Best match</option><option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option><option value="availability">Most available</option><option value="newest">Recently updated</option>
            </Select>
          </div>
          {chips.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <button key={c.key} type="button" onClick={c.clear} className="group inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-3 pr-2 text-xs font-medium text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100" aria-label={`Remove filter: ${c.label}`}>
                  {c.label}<X className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" />
                </button>
              ))}
              {chips.length > 1 && <button type="button" onClick={clearAll} className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-navy hover:underline">Clear all</button>}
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
            <Card><EmptyState icon={Search} title="No products found"
              description={chips.length ? "Nothing matches all of these filters. Try a different spelling, a broader category, or remove a filter." : "Try a different spelling or a broader search."}
              action={chips.length ? <Button variant="outline" onClick={clearAll}><X />Clear search and filters</Button> : undefined} /></Card>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProductDetailView({ base, storeBase }: { base: string; storeBase: string }) {
  const { id } = useParams();
  const add = useAddToCart();
  const [qty, setQty] = useState(1);
  const { data, isLoading, error } = useQuery({ queryKey: ["listing", id], queryFn: () => get<{ listing: Listing; other_offers: Listing[]; availability_note: string }>(catalog(`/listings/${id}`)) });
  useEffect(() => setQty(1), [id]);
  if (isLoading) return <div className="grid grid-cols-1 gap-8 md:grid-cols-2"><Skeleton className="aspect-square rounded-2xl" /><div className="space-y-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-6 w-1/3" /><Skeleton className="h-32" /></div></div>;
  if (error || !data) return <ErrorState message={errorMessage(error, "Product not found")} />;
  const l = data.listing;
  const all = [l, ...data.other_offers].sort((a, b) => a.price - b.price);
  const cheapest = all[0];
  const maxQty = Math.max(1, Math.min(99, l.available_quantity));
  const soldOut = l.stock_status === "out_of_stock";
  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-5 flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
        <Link to={base} className="inline-flex shrink-0 items-center gap-1 hover:text-navy"><ArrowLeft className="h-4 w-4" />Products</Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
        <Link to={`${base}?category_id=${l.category_id}`} className="shrink-0 hover:text-navy">{l.category}</Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
        <span className="truncate text-slate-700" aria-current="page">{productTitle(l.name, l.brand)}</span>
      </nav>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="aspect-square overflow-hidden rounded-2xl border border-slate-200 bg-white"><ProductImage src={l.image_url} name={productTitle(l.name, l.brand)} className="p-4 sm:p-6" /></div>
        <div>
          <Badge>{l.category}</Badge>
          <h1 className="mt-3 text-3xl font-bold">{productTitle(l.name, l.brand)}</h1>
          {l.unit && <p className="mt-1 text-slate-500">{l.unit}</p>}
          <p className="num mt-5 font-display text-4xl font-bold text-navy">{formatPeso(l.price)}<LivePriceNote listingId={l.listing_id} current={l.price} /></p>
          {all.length > 1 && (cheapest.listing_id === l.listing_id
            ? <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Lowest price of {all.length} stores</p>
            : <Link to={`${base}/${cheapest.listing_id}`} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                <span className="num">{formatPeso(l.price - cheapest.price)}</span> cheaper at {cheapest.store_name}<ChevronRight className="h-3.5 w-3.5" />
              </Link>)}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <StatusBadge status={l.stock_status} />
            {!soldOut && <span className="num text-slate-600">{l.available_quantity} available</span>}
            <span className="flex items-center gap-1 text-slate-500"><Clock className="h-3.5 w-3.5" />Inventory updated {timeAgo(l.inventory_updated_at)}</span>
          </div>
          <Link to={`${storeBase}/${l.store_id}`} className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 p-3 hover:border-emerald-300">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-sky-soft text-navy"><StoreIcon className="h-5 w-5" /></span>
            <span><span className="block font-semibold text-navy">{l.store_name}</span><span className="block text-sm text-slate-500">{l.address}</span></span>
          </Link>
          {l.description && <p className="mt-5 leading-relaxed text-slate-600">{l.description}</p>}
          <div className="mt-6 flex items-center gap-3">
            <div className="flex h-12 items-center rounded-lg border border-slate-200" role="group" aria-label="Quantity">
              <button className="grid h-full w-11 place-items-center text-slate-500 hover:text-navy disabled:opacity-40" disabled={soldOut || qty <= 1} onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
              <span className="num w-10 text-center font-semibold" aria-live="polite">{qty}</span>
              <button className="grid h-full w-11 place-items-center text-slate-500 hover:text-navy disabled:opacity-40" disabled={soldOut || qty >= maxQty} onClick={() => setQty(Math.min(maxQty, qty + 1))} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
            </div>
            <Button size="lg" variant="accent" className="flex-1" disabled={soldOut} onClick={() => add(l.listing_id, Math.min(qty, maxQty))}><ShoppingCart />{soldOut ? "Out of stock" : <>Add to cart · <span className="num">{formatPeso(l.price * Math.min(qty, maxQty))}</span></>}</Button>
          </div>
          <p className="mt-4 flex gap-2 rounded-lg bg-sky-soft p-3 text-xs text-slate-600"><Info className="h-4 w-4 shrink-0 text-navy" />{data.availability_note}</p>
        </div>
      </div>
      {all.length > 1 && (
        <Card className="mt-10">
          <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-lg font-semibold">Compare prices across {all.length} stores</h2></div>
          <div className="divide-y divide-slate-100">
            {all.map((o, i) => {
              const current = o.listing_id === l.listing_id;
              return (
                <div key={o.listing_id} className={cn("grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-4 sm:grid-cols-[1fr_auto_6rem_7rem]", current && "bg-emerald-50/40")}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-navy">{o.store_name}{i === 0 && <Badge tone="green">Lowest</Badge>}{current && <Badge tone="navy">Viewing</Badge>}</p>
                    <p className="text-sm text-slate-500">{o.city} · updated {timeAgo(o.inventory_updated_at)}</p>
                  </div>
                  <p className="num text-right font-display text-lg font-bold text-navy sm:order-3 sm:text-base">{formatPeso(o.price)}</p>
                  <div className="sm:order-2"><StatusBadge status={o.stock_status} /></div>
                  <div className="text-right sm:order-4">{!current && <Button variant="outline" size="sm" className="w-full sm:w-28" asChild><Link to={`${base}/${o.listing_id}`}>View offer</Link></Button>}</div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}

export function StoreDirectoryView({ base, title = "Explore Stores" }: { base: string; title?: string }) {
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const { data: cities } = useCities();
  const { data, isLoading, error } = useQuery({ queryKey: ["stores", q, city, category], queryFn: () => get<Store[]>(identity("/stores"), { q: q || undefined, city: city || undefined, category: category || undefined }), placeholderData: keepPreviousData });
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="text-2xl font-bold sm:text-[26px]">{title}</h1><p className="mt-1 text-sm text-slate-500">Independent local businesses on StockSync.</p></div>
        {data && <p className="num text-sm text-slate-500"><b className="text-navy">{data.length}</b> {data.length === 1 ? "store" : "stores"}</p>}
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_200px_220px]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search stores" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search stores" /></div>
        <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City"><option value="">All cities</option>{cities?.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Business type">
          <option value="">All business types</option>{["Grocery", "Convenience", "Hardware", "Clothing", "School & Office Supplies", "General Merchandise"].map((c) => <option key={c}>{c}</option>)}
        </Select>
      </div>
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div> :
        data?.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((s) => <StoreCard key={s.id} s={s} to={`${base}/${s.id}`} />)}</div> :
          <Card><EmptyState icon={StoreIcon} title="No stores match your search" /></Card>}
    </div>
  );
}

export function StoreCard({ s, to }: { s: Store; to: string }) {
  return (
    <Link to={to}>
      <Card className="h-full p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
        <div className="flex items-start gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy font-display text-lg font-bold text-white">
            {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : (s.business_name ?? s.name).slice(0, 1)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-navy">{s.name}</p>
            <p className="text-xs font-medium text-emerald-700">{s.business_category}</p>
          </div>
        </div>
        <p className="mt-3 line-clamp-2 text-sm text-slate-500">{s.business_description}</p>
        <div className="mt-4 space-y-1 text-xs text-slate-500">
          <p className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{s.address}</p>
          <p className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{s.opening_hours}</p>
        </div>
        <div className="mt-4 flex gap-1.5">{s.offers_pickup && <Badge>Pickup</Badge>}{s.offers_delivery && <Badge tone="blue"><Truck className="h-3 w-3" />Delivery</Badge>}</div>
      </Card>
    </Link>
  );
}

export function StoreDetailView({ productBase, back }: { productBase: string; back: string }) {
  const { id } = useParams();
  const [cat, setCat] = useState<number | null>(null);
  const [find, setFind] = useState("");
  const add = useAddToCart();
  const store = useQuery({ queryKey: ["store", id], queryFn: () => get<Store>(identity(`/stores/${id}`)) });
  const listings = useQuery({ queryKey: ["store-listings", id], queryFn: () => get<Listing[]>(catalog(`/stores/${id}/listings`)) });
  if (store.error) return <ErrorState message={errorMessage(store.error, "Store not found")} />;
  const s = store.data;
  const cats = [...new Map((listings.data ?? []).map((l) => [l.category_id, l.category])).entries()];
  const term = find.trim().toLowerCase();
  const shown = (listings.data ?? []).filter((l) => (!cat || l.category_id === cat) && (!term || productTitle(l.name, l.brand).toLowerCase().includes(term)));
  return (
    <div>
      <Link to={back} className="mb-5 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy"><ArrowLeft className="h-4 w-4" />All stores</Link>
      <Card className="overflow-hidden">
        <div className="grid-bg h-24 bg-sky-soft" />
        <div className="-mt-10 flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
          <span className="grid h-20 w-20 place-items-center rounded-2xl border-4 border-white bg-navy font-display text-3xl font-bold text-white shadow-card">{s?.name.slice(0, 1)}</span>
          <div className="flex-1">
            {s ? <><h1 className="text-2xl font-bold">{s.name}</h1><p className="text-sm text-slate-500">{s.business_category} · {s.city}</p></> : <Skeleton className="h-8 w-60" />}
          </div>
          {s && <div className="flex flex-wrap gap-1.5">
            {listings.data && <Badge tone="green" className="num">{listings.data.length} products</Badge>}
            {s.offers_pickup && <Badge><StoreIcon className="h-3 w-3" />Pickup</Badge>}
            {s.offers_delivery && <Badge tone="blue"><Truck className="h-3 w-3" />Delivery</Badge>}
          </div>}
        </div>
        {s && <div className="grid gap-4 border-t border-slate-100 px-6 py-4 text-sm text-slate-600 sm:grid-cols-3">
          <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-slate-400" />{s.address}</p>
          <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" />{s.opening_hours}</p>
          <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{s.phone}</p>
          {s.business_description && <p className="sm:col-span-3">{s.business_description}</p>}
        </div>}
      </Card>
      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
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
            {shown.map((l) => (
              <div key={l.listing_id} className={cn("flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50/60 sm:gap-4 sm:px-5", l.stock_status === "out_of_stock" && "opacity-60")}>
                <div className="aspect-square h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={l.image_url} name={productTitle(l.name, l.brand)} compact /></div>
                <Link to={`${productBase}/${l.listing_id}`} className="min-w-0 flex-1">
                  <p className="truncate font-medium text-navy hover:text-emerald-700">{productTitle(l.name, l.brand)} <span className="font-normal text-slate-500">{l.unit}</span></p>
                  <p className="text-xs text-slate-500">{l.category}</p>
                </Link>
                <StatusBadge status={l.stock_status} className="hidden sm:inline-flex" />
                <p className="num shrink-0 text-right font-semibold text-navy sm:w-24">{formatPeso(l.price)}</p>
                <Button size="icon" variant="outline" className="shrink-0" disabled={l.stock_status === "out_of_stock"} onClick={() => add(l.listing_id)} aria-label={`Add ${productTitle(l.name, l.brand)} to cart`}><Plus /></Button>
              </div>
            ))}
          </div>
        ) : <EmptyState icon={term ? Search : undefined} title={term ? `No products match “${find.trim()}”` : "No products in this category yet"}
              action={term || cat ? <Button variant="outline" size="sm" onClick={() => { setFind(""); setCat(null); }}><X />Show all products</Button> : undefined} />}
      </Card>
    </div>
  );
}
