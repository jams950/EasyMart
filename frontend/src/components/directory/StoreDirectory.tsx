import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Clock, ExternalLink, EyeOff, Maximize2, Navigation, Info, Map as MapIcon, MapPin, MapPinOff, Package, Phone, Search, Store as StoreIcon, Truck, X } from "lucide-react";
import { catalog, errorMessage, get, identity } from "@/services/api";
import type { Listing, Store } from "@/types";
import { formatPeso } from "@/utils/format";
import { ProductImage } from "../ProductImage";
import { cn } from "@/utils/format";
import { Badge, StatusBadge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Dialog } from "../ui/dialog";
import { Input, Select } from "../ui/form";
import { EmptyState, ErrorState, Skeleton } from "../ui/misc";
import { CATEGORIES, LogoBadge, MUNICIPALITIES, StorefrontImage, categoryIcon, directionsUrl, type DirectoryListing } from "./parts";

/*
 * The Store Directory: every business the public may see, from two database sources.
 *  - EasyMart stores (identity.stores via GET /stores): approved, real, active, admin-verified; these sell here.
 *  - Directory listings (identity.directory_listings via GET /directory): approved businesses that don't sell
 *    on EasyMart. A listing linked to an EasyMart store is merged into that store, which then takes its pin.
 * Both lists are fetched whole (no limit) and filtered here, so the counts are the database's counts.
 */

const PAGE = 24;

// Leaflet is loaded only when the map is shown, so the directory list itself stays light.
const BiliranMap = lazy(() => import("./BiliranMap").then((m) => ({ default: m.BiliranMap })));

/** EasyMart business types -> directory categories, so one category filter covers both sources. */
const STORE_CATEGORY: Record<string, string> = {
  Grocery: "grocery", Convenience: "grocery", Hardware: "hardware", "General Merchandise": "general_merchandise",
  Clothing: "other", "School & Office Supplies": "other",
};

export interface DirectoryEntry {
  key: string; kind: "store" | "listing"; name: string; category: string; categoryLabel: string;
  municipality: string; barangay: string | null; address: string; logoUrl: string | null; photoUrl: string | null;
  /** directory listing that carries the map pin (the listing itself, or the one linked to the store) */
  pin: DirectoryListing | null; store?: Store; listing?: DirectoryListing; search: string;
}

const catLabel = (c: string) => CATEGORIES.find((x) => x.value === c)?.label ?? "Other Local Businesses";

function useDirectoryEntries() {
  const stores = useQuery({ queryKey: ["stores", "all"], queryFn: () => get<Store[]>(identity("/stores")) });
  const listings = useQuery({ queryKey: ["directory", "all"], queryFn: () => get<{ items: DirectoryListing[] }>(identity("/directory")) });
  const entries = useMemo<DirectoryEntry[] | undefined>(() => {
    if (!stores.data || !listings.data) return undefined;
    const byStore = new Map<number, DirectoryListing>();
    for (const l of listings.data.items) if (l.linked_store) byStore.set(l.linked_store.id, l);
    const fromStores = stores.data.map((s): DirectoryEntry => {
      const pin = byStore.get(s.id) ?? null;
      // A store made from a directory listing keeps the listing's category (Pharmacy, Public Market...).
      const category = pin?.category ?? STORE_CATEGORY[s.business_category ?? ""] ?? "other";
      return {
        key: `s${s.id}`, kind: "store", name: s.name, category, categoryLabel: s.business_category ?? catLabel(category),
        municipality: s.city, barangay: s.barangay ?? null, address: s.address, logoUrl: s.logo_url ?? null, photoUrl: s.photo_url ?? null,
        pin: pin?.latitude != null ? pin : null, store: s,
        search: [s.name, s.business_name, s.address, s.business_category, pin?.name, pin?.also_known_as].filter(Boolean).join(" ").toLowerCase(),
      };
    });
    const shown = new Set(stores.data.map((s) => s.id));
    const fromListings = listings.data.items.filter((l) => !(l.linked_store && shown.has(l.linked_store.id))).map((l): DirectoryEntry => ({
      key: `l${l.id}`, kind: "listing", name: l.name, category: l.category, categoryLabel: l.category_label,
      municipality: l.municipality, barangay: l.barangay, address: l.address, logoUrl: l.logo_url, photoUrl: l.storefront_url,
      pin: l.latitude != null ? l : null, listing: l,
      search: [l.name, l.also_known_as, l.address, l.category_label].filter(Boolean).join(" ").toLowerCase(),
    }));
    return [...fromStores, ...fromListings];
  }, [stores.data, listings.data]);
  return { entries, isLoading: stores.isLoading || listings.isLoading, error: stores.error ?? listings.error, refetch: () => { stores.refetch(); listings.refetch(); } };
}

export function StoreDirectoryView({ base, title = "Explore Stores", productsHref }: { base: string; title?: string; productsHref?: string }) {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const city = sp.get("city") ?? "";
  const category = sp.get("category") ?? "";
  const barangay = sp.get("barangay") ?? "";
  const sort = sp.get("sort") === "municipality" ? "municipality" : "name";
  const [text, setText] = useState(q);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<DirectoryEntry | null>(null);
  const [showMap, setShowMap] = useState(true);
  const [pinned, setPinned] = useState<number | null>(null);
  const mapBox = useRef<HTMLDivElement>(null);
  useEffect(() => setText(q), [q]);
  const update = (patch: Record<string, string>) => { const n = new URLSearchParams(sp); Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); setSp(n, { replace: true }); setLimit(PAGE); };
  useEffect(() => { const t = setTimeout(() => { if (text.trim() !== q) update({ q: text.trim() }); }, 250); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const { entries, isLoading, error, refetch } = useDirectoryEntries();
  const counts = useQuery({ queryKey: ["store-counts"], queryFn: () => get<Record<string, { products: number; in_stock: number }>>(catalog("/stores/product-counts")), staleTime: 60_000 });
  const mapHref = base.replace(/stores$/, "map");

  // Typing a town name means "stores in that town", as before.
  const town = city || MUNICIPALITIES.find((m) => m.toLowerCase() === q.trim().toLowerCase()) || "";
  const term = town && !city ? "" : q.trim().toLowerCase();
  const inTown = useMemo(() => (entries ?? []).filter((e) => !town || e.municipality === town), [entries, town]);
  const barangays = useMemo(() => [...new Set(inTown.map((e) => e.barangay).filter(Boolean) as string[])].sort(), [inTown]);
  const results = useMemo(() => {
    const r = inTown.filter((e) => (!category || e.category === category) && (!barangay || e.barangay === barangay) && (!term || e.search.includes(term)));
    const byName = (a: DirectoryEntry, b: DirectoryEntry) => a.name.localeCompare(b.name);
    return r.sort(sort === "municipality" ? (a, b) => a.municipality.localeCompare(b.municipality) || byName(a, b) : byName);
  }, [inTown, category, barangay, term, sort]);
  const perTown = useMemo(() => { const c: Record<string, number> = {}; (entries ?? []).forEach((e) => (c[e.municipality] = (c[e.municipality] ?? 0) + 1)); return c; }, [entries]);
  const filtered = !!(q || city || category || barangay);
  const shown = results.slice(0, limit);
  const partners = results.filter((e) => e.kind === "store").length;
  // Map pins for every filtered result that has a confirmed location (not just the loaded page).
  const pins = useMemo(() => results.filter((e) => e.pin).map((e) => ({ ...e.pin!, name: e.name })), [results]);
  const byPin = useMemo(() => new Map(results.filter((e) => e.pin).map((e) => [e.pin!.id, e])), [results]);
  useEffect(() => { if (pinned && !byPin.has(pinned)) setPinned(null); }, [byPin, pinned]);
  const viewOnMap = (e: DirectoryEntry) => {
    setOpen(null); setShowMap(true); setPinned(e.pin!.id);
    setTimeout(() => mapBox.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-[26px]">{title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Local businesses across Biliran Province. Stores marked <b className="font-semibold text-emerald-700">On EasyMart</b> sell here and were checked by EasyMart; the others are listed so you can find them.</p>
        </div>
        <div className="flex items-center gap-4 text-sm font-semibold">
          <button type="button" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap} className="inline-flex items-center gap-1.5 text-primary hover:underline">
            {showMap ? <><EyeOff className="h-4 w-4" />Hide map</> : <><MapIcon className="h-4 w-4" />Show map</>}
          </button>
          <Link to={mapHref} className="inline-flex items-center gap-1.5 text-slate-600 hover:text-primary"><Maximize2 className="h-4 w-4" />Full-screen map</Link>
        </div>
      </div>

      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1.2fr_1fr_1fr]">
        <div className="relative sm:col-span-2 lg:col-span-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="h-11 pl-9" placeholder="Business name, e.g. pharmacy" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search businesses by name" /></div>
        <Select className="h-11" value={town} onChange={(e) => { setText(""); update({ city: e.target.value, q: "", barangay: "" }); }} aria-label="Municipality">
          <option value="">All municipalities</option>{MUNICIPALITIES.map((m) => <option key={m} value={m}>{m}{entries ? ` (${perTown[m] ?? 0})` : ""}</option>)}
        </Select>
        <Select className="h-11" value={category} onChange={(e) => update({ category: e.target.value })} aria-label="Business category">
          <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
        <Select className="h-11" value={barangay} onChange={(e) => update({ barangay: e.target.value })} aria-label="Barangay" disabled={!barangays.length}>
          <option value="">{barangays.length ? "All barangays" : "No barangays listed"}</option>{barangays.map((b) => <option key={b}>{b}</option>)}
        </Select>
        <Select className="h-11" value={sort} onChange={(e) => update({ sort: e.target.value === "name" ? "" : e.target.value })} aria-label="Sort">
          <option value="name">Sort: A to Z</option><option value="municipality">Sort: by municipality</option>
        </Select>
      </Card>

      {entries && (
        <p className="num mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500" aria-live="polite">
          <span>Showing <b className="text-heading">{shown.length}</b> of <b className="text-heading">{results.length}</b> {results.length === 1 ? "business" : "businesses"}{town ? <> in <b className="text-heading">{town}</b></> : null}
            {filtered && <> · {entries.length} in all</>} · {partners} on EasyMart</span>
          {filtered && <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => { setText(""); setSp(new URLSearchParams(sort === "name" ? {} : { sort }), { replace: true }); }}><X className="h-3.5 w-3.5" />Clear filters</button>}
          {q && !town && productsHref && <Link to={`${productsHref}?q=${encodeURIComponent(q)}`} className="font-medium text-primary hover:underline">Search products for “{q}” instead</Link>}
        </p>
      )}

      {showMap && entries && results.length > 0 && (
        <div ref={mapBox} className="relative isolate mb-5 h-[300px] overflow-hidden rounded-2xl border border-slate-200 shadow-card sm:h-[380px]" aria-label="Map of the businesses listed below">
          <Suspense fallback={<Skeleton className="h-full w-full rounded-none" />}>
            <BiliranMap listings={pins} selectedId={pinned} onSelect={setPinned} popup={(x) => {
              const e = byPin.get(x.id)!;
              return (
                <div className="w-[220px] space-y-1.5 text-sm">
                  <div className="flex items-start gap-2">
                    <LogoBadge listing={{ name: e.name, logo_url: e.logoUrl }} className="h-9 w-9 shrink-0 text-xs" />
                    <div className="min-w-0"><p className="font-semibold leading-tight text-heading">{e.name}</p><p className="text-xs text-slate-500">{e.categoryLabel}</p></div>
                  </div>
                  <p className="text-xs text-slate-600">{e.barangay ? `Brgy. ${e.barangay}, ` : ""}{e.municipality}</p>
                  {e.kind === "store" && <Badge tone="green"><BadgeCheck className="h-3 w-3" />On EasyMart</Badge>}
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => setOpen(e)} className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-primary px-2 text-xs font-semibold text-white hover:bg-primary-hover">View Store Details</button>
                    <a href={directionsUrl(e.pin!)} target="_blank" rel="noreferrer" aria-label={`Directions to ${e.name}`} className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 px-2.5 !text-heading hover:bg-slate-50"><Navigation className="h-3.5 w-3.5" /></a>
                  </div>
                </div>
              );
            }} />
          </Suspense>
          <p className="pointer-events-none absolute left-14 top-3 z-[500] rounded-full bg-white/95 px-3 py-1 text-xs font-medium text-slate-600 shadow-sm ring-1 ring-slate-200">
            {pins.length} of {results.length} on the map{results.length > pins.length ? " · the rest have no confirmed location yet" : ""}
          </p>
        </div>
      )}

      {error ? <ErrorState message={errorMessage(error)} onRetry={refetch} /> : isLoading || !entries ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}</div>
      ) : !results.length ? (
        <Card><EmptyState icon={StoreIcon} title={town ? `No businesses match in ${town}` : "No businesses match your search"} description="Try another municipality, category or name."
          action={<Button variant="outline" onClick={() => { setText(""); setSp(new URLSearchParams(), { replace: true }); }}><X />Show all businesses</Button>} /></Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((e) => <EntryCard key={e.key} e={e} active={!!e.pin && e.pin.id === pinned} products={e.store ? counts.data?.[String(e.store.id)]?.products : undefined} onOpen={() => setOpen(e)} />)}
          </div>
          {shown.length < results.length && (
            <div className="mt-6 flex flex-col items-center gap-2">
              <Button variant="outline" onClick={() => setLimit((n) => n + PAGE)}>Load more ({results.length - shown.length} left)</Button>
            </div>
          )}
        </>
      )}
      {open && <StoreDetailsDialog e={open} onClose={() => setOpen(null)} storeBase={base} onViewOnMap={viewOnMap} products={open.store ? counts.data?.[String(open.store.id)] : undefined} />}
    </div>
  );
}

function EntryCard({ e, products, onOpen, active }: { e: DirectoryEntry; products?: number; onOpen: () => void; active?: boolean }) {
  const Icon = categoryIcon(e.category);
  return (
    <Card className={cn("group flex h-full cursor-pointer flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lift", active && "border-primary ring-2 ring-emerald-200")} aria-current={active || undefined} onClick={onOpen}>
      <div className="relative h-36 border-b border-slate-100">
        <StorefrontImage listing={{ name: e.name, storefront_url: e.photoUrl }} className="h-full w-full transition duration-300 group-hover:scale-[1.02]" />
        {e.kind === "store" && <Badge tone="green" className="absolute left-3 top-3 shadow-sm"><BadgeCheck className="h-3 w-3" />On EasyMart</Badge>}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-3">
          <LogoBadge listing={{ name: e.name, logo_url: e.logoUrl }} className="h-11 w-11 shrink-0 text-sm" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold text-heading group-hover:text-primary">{e.name}</h3>
            <p className="flex items-center gap-1 text-xs text-slate-500"><Icon className="h-3.5 w-3.5" />{e.categoryLabel}</p>
          </div>
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span><b className="font-semibold text-slate-700">{e.barangay ? `Brgy. ${e.barangay}, ` : ""}{e.municipality}</b></span></p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
          <div className="flex flex-wrap gap-1.5">
            {e.kind === "store" ? (products ? <Badge tone="blue" className="num"><Package className="h-3 w-3" />{products} products</Badge> : <Badge tone="gray">No products yet</Badge>)
              : <StatusBadge status={e.listing!.verification_status} />}
          </div>
          <button type="button" onClick={(ev) => { ev.stopPropagation(); onOpen(); }} className="text-xs font-semibold text-primary hover:underline">View Store Details</button>
        </div>
      </div>
    </Card>
  );
}

function Row({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="text-sm text-heading">{children}</dd></div>
    </div>
  );
}

function StoreDetailsDialog({ e, onClose, storeBase, onViewOnMap, products }: { e: DirectoryEntry; onClose: () => void; storeBase: string; onViewOnMap: (e: DirectoryEntry) => void; products?: { products: number; in_stock: number } }) {
  const s = e.store, l = e.listing;
  const Icon = categoryIcon(e.category);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={e.name} description={`${e.categoryLabel} · ${e.barangay ? `Brgy. ${e.barangay}, ` : ""}${e.municipality}`}>
      <div className="-mt-1 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <LogoBadge listing={{ name: e.name, logo_url: e.logoUrl }} className="h-14 w-14 shrink-0 text-lg" />
          <div className="flex flex-wrap gap-1.5">
            {s ? <Badge tone="green"><BadgeCheck className="h-3 w-3" />On EasyMart · checked by EasyMart</Badge>
              : <><StatusBadge status={l!.verification_status} /><Badge tone="gray">Not on EasyMart yet</Badge></>}
            <Badge tone="gray"><Icon className="h-3 w-3" />{e.categoryLabel}</Badge>
          </div>
        </div>

        <div className={e.photoUrl ? "aspect-[16/9] overflow-hidden rounded-xl border border-slate-200" : "h-28 overflow-hidden rounded-xl border border-slate-200 sm:h-32"}>
          <StorefrontImage listing={{ name: e.name, storefront_url: e.photoUrl }} className="h-full w-full" />
        </div>

        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4">
          <Row icon={MapPin} label="Address">
            {e.address}
            <span className="block text-xs text-slate-500">Barangay: {e.barangay ?? "not confirmed"} · Municipality: {e.municipality}, Biliran</span>
          </Row>
          {s?.phone && <Row icon={Phone} label="Contact number"><a href={`tel:${s.phone}`} className="text-primary hover:underline">{s.phone}</a></Row>}
          {s?.opening_hours && <Row icon={Clock} label="Opening hours">{s.opening_hours}</Row>}
          <Row icon={StoreIcon} label="Status">
            {s ? <>{s.status === "active" ? "Open for orders on EasyMart" : "Not taking orders right now"}{(s.offers_pickup || s.offers_delivery) && <span className="mt-1 flex flex-wrap gap-1.5">{s.offers_pickup && <Badge>Pickup</Badge>}{s.offers_delivery && <Badge><Truck className="h-3 w-3" />Delivery</Badge>}</span>}</>
              : l!.operating_status === "unknown" ? "Not yet confirmed" : <StatusBadge status={l!.operating_status} />}
          </Row>
          {s?.business_description && <Row icon={Info} label="About">{s.business_description}</Row>}
          {!s && <Row icon={Info} label="About this listing">{l!.source === "osm" ? "Name and location come from OpenStreetMap (© OpenStreetMap contributors). EasyMart hasn't checked this business in person." : "Listed from local research. EasyMart hasn't checked this business in person."}</Row>}
        </dl>

        {s && <StoreProducts storeId={s.id} productBase={storeBase.replace(/stores$/, "products")} />}

        {!e.pin && <p className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600"><MapPinOff className="h-4 w-4 shrink-0" />Exact store location is not yet available.</p>}

        <div className="sticky -bottom-5 -mx-5 flex flex-wrap gap-2 border-t border-slate-100 bg-card px-5 pb-5 pt-4 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:pb-6">
          {s && (products?.products
            ? <Link to={`${storeBase}/${s.id}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-fg shadow-sm transition hover:bg-primary-hover"><Package className="h-4 w-4" />View Available Products ({products.products})</Link>
            : <span className="inline-flex h-10 items-center rounded-xl bg-slate-100 px-4 text-sm text-slate-500">No products listed yet</span>)}
          {e.pin && <button type="button" onClick={() => onViewOnMap(e)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-heading transition hover:bg-slate-50"><MapIcon className="h-4 w-4" />View on Map</button>}
          {e.pin && <a href={directionsUrl(e.pin)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-heading transition hover:bg-slate-50">Get Directions<ExternalLink className="h-3.5 w-3.5" /></a>}
        </div>
      </div>
    </Dialog>
  );
}


/** What the store sells, inside its details modal: the first products, linking to each product and to the full store page. */
function StoreProducts({ storeId, productBase }: { storeId: number; productBase: string }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["store-listings", String(storeId)], queryFn: () => get<Listing[]>(catalog(`/stores/${storeId}/listings`)) });
  const items = (data ?? []).filter((l) => l.status === "active");
  // Photographed products first, so the preview shows what the store sells.
  const preview = [...items].sort((a, b) => Number(!a.image_url) - Number(!b.image_url)).slice(0, 8);
  return (
    <section aria-labelledby={`sp-${storeId}`}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 id={`sp-${storeId}`} className="font-semibold text-heading">What they sell</h3>
        {items.length > 0 && <span className="num text-xs text-slate-500">{items.length} {items.length === 1 ? "product" : "products"}</span>}
      </div>
      {isLoading ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
        : error ? <p className="text-sm text-slate-500">Products couldn't be loaded. {errorMessage(error)}</p>
        : !items.length ? <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">This store hasn't listed any products yet.</p>
        : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {preview.map((l) => {
              const title = [l.brand, l.name].filter(Boolean).join(" ");
              return (
                <li key={l.listing_id}>
                  <Link to={`${productBase}/${l.listing_id}`} className="group block h-full rounded-xl border border-slate-200 bg-white p-2 transition hover:border-emerald-300 hover:shadow-card">
                    <div className="aspect-square overflow-hidden rounded-lg bg-white"><ProductImage src={l.image_url} name={title} compact /></div>
                    <p className="mt-1.5 line-clamp-2 text-xs font-medium leading-snug text-heading group-hover:text-primary">{title}{l.unit ? <span className="text-slate-500"> · {l.unit}</span> : null}</p>
                    <p className="num mt-0.5 text-sm font-bold text-emerald-800">{formatPeso(l.price)}</p>
                    {l.stock_status === "out_of_stock" && <p className="text-[11px] text-red-600">Out of stock</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
