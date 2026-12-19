import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Crosshair, ExternalLink, Info, Loader2, MapPinOff, Navigation, Search, X } from "lucide-react";
import { errorMessage, get, identity } from "@/services/api";
import { StatusBadge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/form";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/misc";
import { BiliranMap, CATEGORIES, LogoBadge, MUNICIPALITIES, StorefrontImage, categoryIcon, directionsUrl, distanceKm, formatKm, type DirectoryListing } from "@/components/directory/BiliranMap";
import { cn } from "@/utils/format";

/*
 * Province-wide store map. Listings come from identity.directory_listings through GET /directory:
 * only admin-approved records are returned, and only records with confirmed coordinates get a pin.
 */

interface DirectoryResponse { items: DirectoryListing[]; attribution: string | null }
type Me = { lat: number; lng: number };

export function StoreMapPage({ storeBase }: { storeBase: string }) {
  const [params, setParams] = useSearchParams();
  const municipality = params.get("municipality") ?? "";
  const cats = useMemo(() => (params.get("category") ?? "").split(",").filter(Boolean), [params]);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [query, setQuery] = useState(q);
  const [selected, setSelected] = useState<number | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [geo, setGeo] = useState<"idle" | "asking" | "denied" | "unavailable">("idle");
  const cards = useRef(new Map<number, HTMLElement>());

  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 250); return () => clearTimeout(t); }, [q]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["directory", municipality, cats.join(","), query],
    queryFn: () => get<DirectoryResponse>(identity("/directory"), { municipality: municipality || undefined, category: cats.join(",") || undefined, q: query || undefined }),
  });

  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); setSelected(null); };
  const toggleCat = (c: string) => setParam("category", (cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c]).join(","));

  const items = useMemo(() => {
    const list = data?.items ?? [];
    const withKm = list.map((x) => ({ x, km: me && x.latitude != null && x.longitude != null ? distanceKm(me, { lat: x.latitude, lng: x.longitude! }) : null }));
    if (me) withKm.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
    return withKm;
  }, [data, me]);
  const pinned = items.filter((i) => i.x.latitude != null).length;

  // ?focus=<listing id> (from "View on Map" in the Store Directory): select that pin, centre on it, open its popup.
  const focus = Number(params.get("focus")) || null;
  useEffect(() => {
    if (!focus || !data) return;
    if (data.items.some((x) => x.id === focus && x.latitude != null)) {
      setSelected(focus);
      setTimeout(() => cards.current.get(focus)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 300);
    }
    const p = new URLSearchParams(params); p.delete("focus"); setParams(p, { replace: true });
  }, [focus, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: number, from: "card" | "map") => {
    setSelected(id);
    if (from === "map") cards.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const locate = () => {
    if (!("geolocation" in navigator)) { setGeo("unavailable"); return; }
    setGeo("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => { setMe({ lat: p.coords.latitude, lng: p.coords.longitude }); setGeo("idle"); setSelected(null); },
      (e) => setGeo(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const popup = (x: DirectoryListing) => {
    const km = items.find((i) => i.x.id === x.id)?.km;
    return (
      <div className="w-[240px] space-y-2 text-sm">
        <StorefrontImage listing={x} className="h-24 w-full rounded-lg" />
        <div className="flex items-start gap-2">
          <LogoBadge listing={x} className="h-10 w-10 shrink-0 text-sm" />
          <div className="min-w-0">
            <p className="font-semibold leading-tight text-heading">{x.name}</p>
            <p className="text-xs text-slate-500">{x.category_label}</p>
          </div>
        </div>
        <p className="text-xs leading-snug text-slate-600">{x.address}</p>
        <p className="text-xs text-slate-500">{x.barangay ? `Brgy. ${x.barangay}, ` : ""}{x.municipality}{km != null ? ` · ${formatKm(km)} away` : ""}</p>
        <StatusBadge status={x.verification_status} />
        <div className="flex gap-2 pt-1">
          {x.linked_store
            ? <Link to={`${storeBase}/${x.linked_store.id}`} className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-primary px-2 text-xs font-semibold !text-white hover:bg-primary-hover">View Store</Link>
            : <span className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-slate-100 px-2 text-center text-[11px] text-slate-500">Not on EasyMart yet</span>}
          <a href={directionsUrl(x, me)} target="_blank" rel="noreferrer" className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 text-xs font-semibold !text-heading hover:bg-slate-50">
            <Navigation className="h-3.5 w-3.5" />Directions
          </a>
        </div>
      </div>
    );
  };

  return (
    <div>
      <PageHeader eyebrow="Biliran Province" title="Store Map" description="Find local businesses in all eight municipalities. Pins are placed only where the location has been confirmed." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
        {/* map: on top on mobile, right on desktop */}
        <section className="relative order-1 h-[46dvh] min-w-0 min-h-[300px] overflow-hidden rounded-2xl border border-slate-200 shadow-card lg:order-2 lg:sticky lg:top-20 lg:h-[calc(100dvh-7rem)]" aria-label="Map">
          <BiliranMap listings={items.map((i) => i.x)} selectedId={selected} onSelect={(id) => select(id, "map")} popup={popup} me={me} />
          <button type="button" onClick={locate} disabled={geo === "asking"}
            className="absolute bottom-6 right-3 z-[500] inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-xs font-semibold text-heading shadow-lift ring-1 ring-slate-200 transition hover:bg-emerald-50 disabled:opacity-60">
            {geo === "asking" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4 text-primary" />}<span className="sm:hidden">My location</span><span className="hidden sm:inline">Use my current location</span>
          </button>
        </section>

        <section className="order-2 min-w-0 space-y-3 lg:order-1" aria-label="Store list">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-card p-4 shadow-card">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => { setQ(e.target.value); setParam("q", e.target.value.trim()); }} placeholder="Search stores, pharmacies, hardware…" className="pl-9" aria-label="Search stores" />
            </div>
            <Select value={municipality} onChange={(e) => setParam("municipality", e.target.value)} aria-label="Municipality">
              <option value="">All Biliran</option>
              {MUNICIPALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
              {CATEGORIES.map(({ value, label, icon: Icon }) => {
                const on = cats.includes(value);
                return (
                  <button key={value} type="button" aria-pressed={on} onClick={() => toggleCat(value)}
                    className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                      on ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:bg-emerald-50")}>
                    <Icon className="h-3.5 w-3.5" />{label}
                  </button>
                );
              })}
              {cats.length > 0 && <button type="button" onClick={() => setParam("category", "")} className="inline-flex items-center gap-1 px-1 text-xs text-slate-500 hover:text-heading"><X className="h-3 w-3" />Clear</button>}
            </div>
            {geo === "denied" && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Location permission was denied. Choose your municipality above to see nearby stores.</p>}
            {geo === "unavailable" && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Your location isn't available right now. Choose your municipality above instead.</p>}
            {me && <p className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">Sorted by straight-line distance from you.<button type="button" className="font-semibold underline" onClick={() => setMe(null)}>Clear</button></p>}
          </div>

          {isLoading ? (
            <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
          ) : error ? (
            <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
          ) : items.length === 0 ? (
            <EmptyState icon={MapPinOff} title="No businesses match" description="Try another municipality or clear the category filters." />
          ) : (
            <>
              <p className="px-1 text-xs text-slate-500">{items.length} {items.length === 1 ? "business" : "businesses"} · {pinned} on the map</p>
              <ul className="space-y-3">
                {items.map(({ x, km }) => {
                  const Icon = categoryIcon(x.category);
                  const on = x.id === selected;
                  const hasPin = x.latitude != null;
                  return (
                    <li key={x.id} ref={(el) => { if (el) cards.current.set(x.id, el); else cards.current.delete(x.id); }}>
                      <article onClick={() => hasPin && select(x.id, "card")} aria-current={on || undefined}
                        className={cn("flex gap-3 rounded-2xl border bg-card p-3 shadow-card transition duration-200",
                          hasPin && "cursor-pointer hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lift",
                          on ? "border-primary ring-2 ring-emerald-200" : "border-slate-200")}>
                        <StorefrontImage listing={x} className="h-24 w-24 shrink-0 rounded-xl text-center [&_span]:px-1 [&_span]:text-[10px]" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start gap-2">
                            <LogoBadge listing={x} className="h-8 w-8 shrink-0 text-xs" />
                            <div className="min-w-0">
                              <h3 className="truncate font-semibold leading-tight text-heading">{x.name}</h3>
                              <p className="flex items-center gap-1 text-xs text-slate-500"><Icon className="h-3.5 w-3.5" />{x.category_label}</p>
                            </div>
                          </div>
                          <p className="line-clamp-2 text-xs text-slate-600">{x.address}</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <StatusBadge status={x.verification_status} />
                            {km != null && <span className="font-medium text-emerald-700">{formatKm(km)} away</span>}
                            {!hasPin && <span className="text-slate-500">Location not yet confirmed</span>}
                          </div>
                          <div className="flex flex-wrap gap-3 pt-0.5 text-xs font-semibold">
                            {x.linked_store && <Link to={`${storeBase}/${x.linked_store.id}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">View Store</Link>}
                            {hasPin && <a href={directionsUrl(x, me)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-heading hover:text-primary">Get Directions<ExternalLink className="h-3 w-3" /></a>}
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <p className="flex gap-2 px-1 text-[11px] leading-snug text-slate-500">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>Listings are public directory entries, not EasyMart partners unless they show "View Store". Pinned locations and names come from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0) unless an administrator placed them; logos and storefront photos appear only once a business provides them. Distances are straight-line estimates.</span>
          </p>
        </section>
      </div>
    </div>
  );
}
