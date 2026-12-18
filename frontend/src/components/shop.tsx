/*
 * Shopping building blocks shared by the customer site, the public site and the seller pages:
 * wishlist, store following, ratings, discount prices, sharing, product shelves, the promo carousel,
 * search suggestions, the municipality picker, reviews and product video.
 * Every number shown here comes from the database: nothing is invented to fill space.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, ChevronLeft, ChevronRight, Flag, Heart, ImageOff, MapPin, MessageSquareReply, PlayCircle, Search, Share2, ShieldCheck, Star, Store as StoreIcon, UserPlus, UserCheck, type LucideIcon } from "lucide-react";
import { catalog, del, errorMessage, get, identity, orders, post, put } from "@/services/api";
import type { Banner, Listing, Review, ReviewSummary, SearchHit } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatNumber, formatPeso, timeAgo } from "@/utils/format";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Field, Select, Textarea } from "./ui/form";
import { Dialog } from "./ui/dialog";
import { Skeleton } from "./ui/misc";

/* ------------------------------------------------------------------ guards */

/** Customer-only actions send guests to log in (and back here afterwards) instead of failing silently. */
function useCustomerGate() {
  const { me } = useAuth();
  const nav = useNavigate();
  return (what: string) => {
    if (!me) { toast(`Log in as a customer to ${what}.`); nav(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); return false; }
    if (me.user.role !== "customer") { toast.error(`Only customer accounts can ${what}.`, { id: "role-gate" }); return false; }
    return true;
  };
}

/* ------------------------------------------------------------------ wishlist */

export function useWishlistIds() {
  const { me } = useAuth();
  return useQuery({ queryKey: ["wishlist-ids"], enabled: me?.user.role === "customer", queryFn: () => get<number[]>(catalog("/wishlist/ids")), staleTime: 60_000 });
}

export function useToggleWishlist() {
  const qc = useQueryClient();
  const gate = useCustomerGate();
  const m = useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean; name?: string }) => on ? put(catalog(`/wishlist/${id}`)) : del(catalog(`/wishlist/${id}`)),
    onMutate: ({ id, on }) => {
      const prev = qc.getQueryData<number[]>(["wishlist-ids"]);
      qc.setQueryData<number[]>(["wishlist-ids"], (ids = []) => on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id));
      return { prev };
    },
    onError: (e, _v, ctx) => { qc.setQueryData(["wishlist-ids"], ctx?.prev); toast.error(errorMessage(e)); },
    onSuccess: (_d, { on, name }) => { toast.success(on ? `${name ?? "Product"} saved to your wishlist` : "Removed from your wishlist", { id: "wishlist" }); qc.invalidateQueries({ queryKey: ["wishlist"] }); },
  });
  return (id: number, on: boolean, name?: string) => { if (gate("save products to a wishlist")) m.mutate({ id, on, name }); };
}

export function WishlistButton({ id, name, className, withLabel }: { id: number; name?: string; className?: string; withLabel?: boolean }) {
  const { data } = useWishlistIds();
  const toggle = useToggleWishlist();
  const on = !!data?.includes(id);
  const label = on ? `Remove ${name ?? "product"} from wishlist` : `Save ${name ?? "product"} to wishlist`;
  if (withLabel) return (
    <Button type="button" variant="outline" size="lg" className={cn("h-12", on && "border-rose-200 text-rose-600 hover:bg-rose-50", className)} onClick={() => toggle(id, !on, name)} aria-pressed={on} aria-label={label}>
      <Heart className={cn(on && "fill-current")} />{on ? "Saved" : "Wishlist"}
    </Button>
  );
  return (
    <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id, !on, name); }} aria-pressed={on} aria-label={label}
      className={cn("grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-card ring-1 ring-black/5 transition hover:scale-110", on ? "text-rose-500" : "text-slate-500 hover:text-rose-500 dark:text-neutral-700", className)}>
      <Heart className={cn("h-4 w-4", on && "fill-current")} />
    </button>
  );
}

/* ------------------------------------------------------------------ follow a store */

export function useStoreSocial(storeId?: number) {
  return useQuery({ queryKey: ["store-social", storeId], enabled: !!storeId, queryFn: () => get<{ followers: number; sold_count: number; following: boolean; cover_url: string | null; photo_url?: string | null }>(catalog(`/stores/${storeId}/social`)) });
}

export function FollowButton({ storeId, storeName, size = "default", className }: { storeId: number; storeName?: string; size?: "default" | "sm"; className?: string }) {
  const qc = useQueryClient();
  const gate = useCustomerGate();
  const { data } = useStoreSocial(storeId);
  const m = useMutation({
    mutationFn: (on: boolean) => on ? put(catalog(`/stores/${storeId}/follow`)) : del(catalog(`/stores/${storeId}/follow`)),
    onSuccess: (_d, on) => {
      qc.invalidateQueries({ queryKey: ["store-social", storeId] }); qc.invalidateQueries({ queryKey: ["follows"] });
      toast.success(on ? `You're following ${storeName ?? "this store"}. Its new products appear in your feed.` : `Unfollowed ${storeName ?? "store"}`, { id: "follow" });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const on = !!data?.following;
  return (
    <Button type="button" size={size} variant={on ? "outline" : "default"} className={className} loading={m.isPending} aria-pressed={on}
      onClick={() => { if (gate("follow stores")) m.mutate(!on); }}>
      {on ? <UserCheck /> : <UserPlus />}{on ? "Following" : "Follow"}
    </Button>
  );
}

/* ------------------------------------------------------------------ ratings, sold, price */

export function Stars({ value, className, size = "h-3.5 w-3.5" }: { value: number; className?: string; size?: string }) {
  return (
    <span className={cn("inline-flex items-center", className)} aria-label={`${value.toFixed(1)} out of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i + 1));
        return (
          <span key={i} className={cn("relative inline-block", size)} aria-hidden>
            <Star className={cn("absolute inset-0 text-slate-300", size)} />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}><Star className={cn("fill-amber-400 text-amber-400", size)} /></span>
          </span>
        );
      })}
    </span>
  );
}

/** "4.8 ★ (12) · 230 sold". Shows "No ratings yet" honestly when there are none. */
export function RatingSold({ avg, count, sold, className }: { avg?: number | null; count?: number; sold?: number; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500", className)}>
      {count ? <><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden /><b className="num font-semibold text-slate-700">{(avg ?? 0).toFixed(1)}</b><span className="num">({formatNumber(count)})</span></> : <span className="text-slate-400">No ratings yet</span>}
      {!!sold && <><span className="text-slate-300" aria-hidden>·</span><span className="num">{sold >= 1000 ? `${(sold / 1000).toFixed(1)}k` : sold} sold</span></>}
    </p>
  );
}

export function PriceTag({ price, was, pct, size = "md", after }: { price: number; was?: number | null; pct?: number | null; size?: "sm" | "md" | "lg"; after?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className={cn("num font-display font-bold", was ? "text-orange-700 dark:text-orange-400" : "text-navy dark:text-emerald-300", { sm: "text-base sm:text-lg", md: "text-lg sm:text-xl", lg: "text-4xl" }[size])}>{formatPeso(price)}{after}</p>
      {was ? (
        <p className={cn("flex items-center gap-1.5", size === "lg" ? "mt-1 text-sm" : "text-[11px] sm:text-xs")}>
          <s className="num text-slate-400">{formatPeso(was)}</s>
          {pct ? <span className="num rounded bg-orange-100 px-1 font-bold text-orange-800 dark:bg-orange-900 dark:text-orange-200">-{pct}%</span> : null}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ share */

export function ShareButton({ title, path, className }: { title: string; path: string; className?: string }) {
  const share = async () => {
    // Public link, so anyone it's sent to can open it without an account.
    const url = new URL(path.replace(/^\/app\//, "/"), location.origin).toString();
    try {
      if (navigator.share) { await navigator.share({ title, text: `${title} on EasyMart`, url }); return; }
      await navigator.clipboard.writeText(url);
      toast.success("Link copied. Paste it anywhere to share.");
    } catch (e) { if ((e as Error)?.name !== "AbortError") toast.error("Could not share this link"); }
  };
  return <Button type="button" variant="outline" size="lg" className={cn("h-12", className)} onClick={share} aria-label={`Share ${title}`}><Share2 /><span className="hidden sm:inline">Share</span></Button>;
}

/* ------------------------------------------------------------------ recently viewed (this browser) */

const RECENT = "ss.recent";
type RecentEntry = { id: number; c: number };
const readRecent = (): RecentEntry[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? "[]"); } catch { return []; } };

export function rememberViewed(id: number, categoryId: number) {
  const list = [{ id, c: categoryId }, ...readRecent().filter((r) => r.id !== id)].slice(0, 30);
  try { localStorage.setItem(RECENT, JSON.stringify(list)); window.dispatchEvent(new Event("ss-recent")); } catch { /* storage full or blocked */ }
}

export function useRecentlyViewed() {
  const [list, setList] = useState(readRecent);
  useEffect(() => { const f = () => setList(readRecent()); window.addEventListener("ss-recent", f); window.addEventListener("storage", f); return () => { window.removeEventListener("ss-recent", f); window.removeEventListener("storage", f); }; }, []);
  const ids = list.map((r) => r.id);
  const q = useQuery({ queryKey: ["recent", ids], enabled: ids.length > 0, queryFn: () => post<Listing[]>(catalog("/listings/batch"), { listing_ids: ids }), staleTime: 60_000 });
  const clear = () => { localStorage.removeItem(RECENT); setList([]); };
  return { ids, categories: [...new Set(list.map((r) => r.c))].slice(0, 6), items: ids.length ? q.data : [], isLoading: ids.length > 0 && q.isLoading, clear };
}

/* ------------------------------------------------------------------ location */

export const useLocations = () => useQuery({ queryKey: ["locations"], queryFn: () => get<{ province: string; municipalities: { name: string; store_count: number }[] }>(identity("/locations")), staleTime: 10 * 60_000 });

const CITY = "ss.city";
/** The shopper's chosen municipality (kept in this browser). "" = all of Biliran. */
export function useShopCity(): [string, (c: string) => void] {
  const [city, setCity] = useState(() => localStorage.getItem(CITY) ?? "");
  useEffect(() => { const f = () => setCity(localStorage.getItem(CITY) ?? ""); window.addEventListener("ss-city", f); return () => window.removeEventListener("ss-city", f); }, []);
  return [city, (c: string) => { if (c) localStorage.setItem(CITY, c); else localStorage.removeItem(CITY); window.dispatchEvent(new Event("ss-city")); }];
}

export function LocationPicker({ className, dark }: { className?: string; dark?: boolean }) {
  const [city, setCity] = useShopCity();
  const { data } = useLocations();
  return (
    <label className={cn("relative flex items-center", className)}>
      <MapPin className={cn("pointer-events-none absolute left-3 h-4 w-4", dark ? "text-white/80" : "text-primary")} />
      <span className="sr-only">Shopping location</span>
      <Select value={city} onChange={(e) => setCity(e.target.value)} className={cn("h-11 pl-9 pr-8 font-medium", dark && "border-white/20 bg-white/10 text-white [&>option]:text-slate-900")}>
        <option value="">All of {data?.province ?? "Biliran"}</option>
        {data?.municipalities.map((m) => <option key={m.name} value={m.name}>{m.name}{m.store_count ? ` · ${m.store_count} store${m.store_count === 1 ? "" : "s"}` : " · no stores yet"}</option>)}
      </Select>
    </label>
  );
}

/* ------------------------------------------------------------------ search with suggestions */

export function SmartSearch({ productsBase, storesBase, className, size = "lg", autoFocus }: { productsBase: string; storesBase: string; className?: string; size?: "md" | "lg"; autoFocus?: boolean }) {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const { data } = useQuery({ queryKey: ["suggest", debounced], enabled: debounced.length >= 2, queryFn: () => get<{ products: string[]; stores: { store_id: number; name: string; city: string }[]; categories: { id: number; name: string }[] }>(catalog("/suggest"), { q: debounced }), staleTime: 60_000 });
  useEffect(() => { const f = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", f); return () => document.removeEventListener("mousedown", f); }, []);
  const options = useMemo(() => debounced.length < 2 || !data ? [] : [
    ...data.products.map((p) => ({ key: `p${p}`, label: p, hint: "Product", go: () => nav(`${productsBase}?q=${encodeURIComponent(p)}`) })),
    ...data.categories.map((c) => ({ key: `c${c.id}`, label: c.name, hint: "Category", go: () => nav(`${productsBase}?category_id=${c.id}`) })),
    ...data.stores.map((s) => ({ key: `s${s.store_id}`, label: s.name, hint: `Store · ${s.city}`, go: () => nav(`${storesBase}/${s.store_id}`) })),
  ], [data, debounced, nav, productsBase, storesBase]);
  const submit = () => { setOpen(false); if (active >= 0 && options[active]) options[active].go(); else nav(`${productsBase}${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`); };
  return (
    <div ref={box} className={cn("relative", className)}>
      <form role="search" onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input value={q} autoFocus={autoFocus} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }} onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
              else if (e.key === "Escape") setOpen(false);
            }}
            role="combobox" aria-expanded={open && options.length > 0} aria-controls="search-suggestions" aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `sugg-${active}` : undefined}
            placeholder="Search products, stores or categories…" aria-label="Search products, stores or categories"
            className={cn("w-full rounded-xl border border-slate-200 bg-card pl-11 pr-3 text-ink shadow-sm outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/30", size === "lg" ? "h-12 text-base" : "h-10 text-sm")} />
        </div>
        <Button type="submit" size="lg" className={size === "lg" ? "h-12 px-6" : "h-10"}>Search</Button>
      </form>
      {open && options.length > 0 && (
        <ul id="search-suggestions" role="listbox" className="absolute inset-x-0 top-full z-40 mt-2 max-h-80 overflow-auto rounded-xl border border-slate-200 bg-card py-1.5 shadow-lift">
          {options.map((o, i) => (
            <li key={o.key} id={`sugg-${i}`} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); o.go(); }}
                className={cn("flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm", i === active ? "bg-sky-soft" : "hover:bg-slate-50")}>
                <span className="truncate font-medium text-heading">{o.label}</span><span className="shrink-0 text-xs text-slate-400">{o.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ shelves */

/** A titled, horizontally scrolling row of product cards. Hidden when it has nothing real to show. */
export function Shelf<T extends Listing | SearchHit>({ title, subtitle, icon: Icon, accent = "text-primary", items, loading, seeAll, render, className }:
  { title: string; subtitle?: string; icon?: LucideIcon; accent?: string; items?: T[]; loading?: boolean; seeAll?: string; render: (item: T) => ReactNode; className?: string }) {
  const row = useRef<HTMLDivElement>(null);
  if (!loading && !items?.length) return null;
  const scroll = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <section className={cn("mt-10", className)} aria-label={title}>
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">{Icon && <Icon className={cn("h-5 w-5", accent)} />}{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {seeAll && <Link to={seeAll} className="mr-1 text-sm font-semibold text-primary hover:underline">See all</Link>}
          <button type="button" onClick={() => scroll(-1)} className="hidden h-8 w-8 place-items-center rounded-full border border-slate-200 bg-card text-slate-500 hover:text-heading sm:grid" aria-label={`Scroll ${title} left`}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => scroll(1)} className="hidden h-8 w-8 place-items-center rounded-full border border-slate-200 bg-card text-slate-500 hover:text-heading sm:grid" aria-label={`Scroll ${title} right`}><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
      <div ref={row} className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:gap-4 sm:px-0 [scrollbar-width:thin]">
        {loading ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="w-[46%] shrink-0 sm:w-[220px]"><Skeleton className="aspect-[3/4] rounded-xl" /></div>)
          : items!.map((it) => <div key={it.listing_id} className="w-[46%] shrink-0 snap-start sm:w-[220px]">{render(it)}</div>)}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ promo carousel */

const TONES: Record<Banner["tone"], string> = {
  navy: "from-navy via-[#065F46] to-[#059669] text-white",
  cyan: "from-[#0F766E] to-[#0D9488] text-white",
  amber: "from-[#F59E0B] to-[#FDBA74] text-[#431407]",
  green: "from-[#047857] to-[#059669] text-white",
  coral: "from-[#E0533A] to-[#F36B4A] text-white",
};

/** Admin-managed slides. `fallback` is shown when no banner is live (EasyMart's own welcome slide, not a fake promo). */
export function BannerCarousel({ fallback }: { fallback: ReactNode }) {
  const { data } = useQuery({ queryKey: ["banners"], queryFn: () => get<Banner[]>(catalog("/banners")), staleTime: 5 * 60_000 });
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = data?.length ?? 0;
  useEffect(() => {
    if (n < 2 || paused || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n, paused]);
  if (!n) return <>{fallback}</>;
  const b = data![i % n];
  return (
    <section aria-roledescription="carousel" aria-label="Promotions" className="relative overflow-hidden rounded-3xl shadow-lift" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div key={b.id} aria-roledescription="slide" aria-label={`${(i % n) + 1} of ${n}`} className={cn("relative grid min-h-[220px] animate-fade-in items-center bg-gradient-to-br sm:min-h-[260px]", TONES[b.tone])}>
        {b.image_url && <img src={b.image_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-90" />}
        {b.image_url && <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/30 to-transparent" aria-hidden />}
        <div className={cn("relative max-w-xl p-6 sm:p-10", b.image_url && "text-white")}>
          <h2 className="text-2xl font-extrabold leading-tight text-inherit sm:text-4xl">{b.title}</h2>
          {b.subtitle && <p className="mt-2 text-sm opacity-90 sm:text-base">{b.subtitle}</p>}
          {b.link_url && <Button asChild size="lg" variant="accent" className="mt-5"><Link to={b.link_url}>{b.cta_label || "Shop now"}<ChevronRight /></Link></Button>}
        </div>
      </div>
      {n > 1 && <>
        <button type="button" onClick={() => setI((i - 1 + n) % n)} className="absolute left-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-slate-800 shadow hover:bg-white" aria-label="Previous promotion"><ChevronLeft className="h-5 w-5" /></button>
        <button type="button" onClick={() => setI((i + 1) % n)} className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-slate-800 shadow hover:bg-white" aria-label="Next promotion"><ChevronRight className="h-5 w-5" /></button>
        <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">{data!.map((x, j) => <button key={x.id} type="button" onClick={() => setI(j)} aria-label={`Show promotion ${j + 1}`} aria-current={j === i % n} className={cn("h-2 rounded-full transition-all", j === i % n ? "w-6 bg-white" : "w-2 bg-white/50")} />)}</div>
      </>}
    </section>
  );
}

/* ------------------------------------------------------------------ store card (featured / followed) */

/* ------------------------------------------------------------------ authenticity: store & product photos */

/**
 * The admin-approved photo of the actual store. With none yet, a neutral placeholder says so: a random
 * shop picture would mislead shoppers about which store they are buying from.
 */
export function StorePhoto({ url, name, className, compact }: { url?: string | null; name: string; className?: string; compact?: boolean }) {
  if (url) return <img src={url} alt={`Photo of ${name}`} className={cn("h-full w-full object-cover", className)} loading="lazy" />;
  return (
    <div className={cn("flex h-full w-full flex-col items-center justify-center gap-1 bg-slate-100 text-center text-slate-500", className)}>
      <Camera className={compact ? "h-4 w-4" : "h-6 w-6"} aria-hidden />
      {!compact && <span className="px-2 text-[11px] font-medium leading-tight">Awaiting photo verification</span>}
    </div>
  );
}

/** "seller" = the store's own upload · "library" = a bundled reference photo · "none" */
export const photoSource = (url?: string | null): "seller" | "library" | "none" =>
  !url ? "none" : url.startsWith("/uploads/") ? "seller" : "library";

/** Honest label for a product photo that is not the store's own picture of the item. */
export function PhotoNotice({ url, className }: { url?: string | null; className?: string }) {
  const src = photoSource(url);
  if (src === "seller") return null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200", className)}
      title={src === "library" ? "Reference photo of this kind of item, not the store's own photo. Check the brand, variant and size in the details." : "The store has not uploaded a photo of this product yet."}>
      <ImageOff className="h-3 w-3" aria-hidden />{src === "library" ? "Reference photo" : "Photo pending"}
    </span>
  );
}

/** Shown next to a store's own product photo. */
export function SellerPhotoBadge() {
  return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"><ShieldCheck className="h-3 w-3" aria-hidden />Store's own photo, checked by EasyMart</span>;
}

const REPORT_REASONS = [
  ["wrong_product", "It shows a different product"],
  ["wrong_variant", "Wrong flavour or variant"],
  ["wrong_size", "Wrong size or weight"],
  ["outdated_packaging", "Old or outdated packaging"],
  ["unclear", "Photo is unclear"],
  ["other", "Something else"],
] as const;

/** Lets shoppers flag a product photo that does not match the item; an admin reviews every report. */
export function ReportPhotoButton({ listingId }: { listingId: number }) {
  const { me } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("wrong_product");
  const [details, setDetails] = useState("");
  const m = useMutation({
    mutationFn: () => post(catalog(`/listings/${listingId}/report-photo`), { reason, details: details.trim() || null }),
    onSuccess: () => { toast.success("Thanks. An admin will check this photo."); setOpen(false); setDetails(""); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (me?.user.role === "admin") return null;
  return (
    <>
      <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 underline-offset-2 hover:text-heading hover:underline"
        onClick={() => { if (!me) { toast("Log in to report a photo."); nav(`/login?next=${encodeURIComponent(location.pathname)}`); return; } setOpen(true); }}>
        <Flag className="h-3.5 w-3.5" aria-hidden />Report incorrect photo
      </button>
      <Dialog open={open} onOpenChange={setOpen} title="Report incorrect photo" description="Tell us what does not match. The store may be asked to upload a photo of the actual item."
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Send report</Button></>}>
        <div className="space-y-4">
          <Field label="What's wrong?" htmlFor="rp-reason">
            <Select id="rp-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Details (optional)" htmlFor="rp-details"><Textarea id="rp-details" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="e.g. The photo shows the Chilimansi flavour but the listing says Original." /></Field>
        </div>
      </Dialog>
    </>
  );
}

export function StoreTile({ s, to }: { s: { store_id: number; name: string; category: string; city: string; barangay?: string | null; logo_url: string | null; cover_url?: string | null; photo_url?: string | null; listing_count: number; sold_count?: number; followers?: number }; to: string }) {
  return (
    <Link to={to} className="group block">
      <Card className="h-full overflow-hidden transition group-hover:-translate-y-0.5 group-hover:shadow-lift">
        <div className="relative h-28">
          <StorePhoto url={s.photo_url ?? s.cover_url} name={s.name} />
        </div>
        <div className="-mt-7 px-4 pb-4">
          <span className="grid h-14 w-14 place-items-center overflow-hidden rounded-2xl border-4 border-card bg-navy font-display text-lg font-bold text-white shadow-card">
            {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : s.name.slice(0, 1)}
          </span>
          <p className="mt-2 truncate font-semibold text-heading group-hover:text-primary">{s.name}</p>
          <p className="flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{s.barangay ? `${s.barangay}, ` : ""}{s.city} · {s.category}</span></p>
          <p className="num mt-2 flex flex-wrap gap-x-2 text-xs text-slate-500">
            <span><b className="text-slate-700">{formatNumber(s.listing_count)}</b> products</span>
            {!!s.sold_count && <span><b className="text-slate-700">{formatNumber(s.sold_count)}</b> sold</span>}
            {!!s.followers && <span><b className="text-slate-700">{formatNumber(s.followers)}</b> followers</span>}
          </p>
        </div>
      </Card>
    </Link>
  );
}

/* ------------------------------------------------------------------ reviews */

function Distribution({ summary }: { summary: ReviewSummary }) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      <div className="shrink-0 text-center sm:w-36">
        <p className="num font-display text-5xl font-bold text-heading">{summary.average?.toFixed(1) ?? "–"}</p>
        <Stars value={summary.average ?? 0} size="h-4 w-4" className="mt-1" />
        <p className="num mt-1 text-xs text-slate-500">{summary.count} rating{summary.count === 1 ? "" : "s"}</p>
      </div>
      <div className="flex-1 space-y-1.5">
        {[5, 4, 3, 2, 1].map((s) => {
          const n = summary.distribution[String(s)] ?? 0;
          return (
            <div key={s} className="flex items-center gap-2 text-xs">
              <span className="num w-3 text-slate-500">{s}</span><Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${summary.count ? (n / summary.count) * 100 : 0}%` }} /></span>
              <span className="num w-6 text-right text-slate-500">{n}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReviewItem({ r, showProduct }: { r: Review; showProduct?: boolean }) {
  return (
    <li className="py-4">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-sky-soft text-xs font-bold text-primary">{r.customer_name.slice(0, 1)}</span>
        <div><p className="text-sm font-semibold text-heading">{r.customer_name}</p><p className="text-xs text-slate-400">{timeAgo(r.created_at)}{showProduct && r.product_name ? ` · ${r.product_name}` : ""}</p></div>
        <Stars value={r.rating} className="ml-auto" />
      </div>
      {r.comment && <p className="mt-2 text-sm leading-relaxed text-slate-700">{r.comment}</p>}
      {r.seller_reply && <p className="mt-2 flex gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600"><MessageSquareReply className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><b className="text-heading">Seller reply:</b> {r.seller_reply}</span></p>}
    </li>
  );
}

/** Verified-buyer reviews for a product or a store. */
export function ReviewsPanel({ listingId, storeId, title = "Ratings & reviews" }: { listingId?: number; storeId?: number; title?: string }) {
  const [page, setPage] = useState(1);
  const path = listingId ? `/listings/${listingId}/reviews` : `/stores/${storeId}/reviews`;
  const { data, isLoading } = useQuery({ queryKey: ["reviews", path, page], queryFn: () => get<{ summary: ReviewSummary; items: Review[]; page: number }>(orders(path), { page }) });
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {isLoading || !data ? <Skeleton className="mt-4 h-24" /> : data.summary.count === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No reviews yet. Customers can rate items after their order is completed, so every review here comes from a real purchase.</p>
      ) : (
        <>
          <div className="mt-4"><Distribution summary={data.summary} /></div>
          <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">{data.items.map((r) => <ReviewItem key={r.id} r={r} showProduct={!!storeId} />)}</ul>
          {data.summary.count > 10 && (
            <div className="mt-3 flex justify-center gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft />Newer</Button>
              <Button size="sm" variant="outline" disabled={page * 10 >= data.summary.count} onClick={() => setPage(page + 1)}>Older<ChevronRight /></Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ video */

/** YouTube links play embedded (privacy-enhanced domain); uploaded clips play inline; other links open in a new tab. */
export function ProductVideo({ url, title }: { url: string; title: string }) {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return <div className="aspect-video overflow-hidden rounded-2xl bg-black"><iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${yt[1]}`} title={`${title} video`} allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen loading="lazy" /></div>;
  if (url.startsWith("/uploads/")) return <video className="aspect-video w-full rounded-2xl bg-black" src={url} controls preload="metadata" aria-label={`${title} video`} />;
  return <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-card p-3 text-sm font-medium text-primary hover:bg-slate-50"><PlayCircle className="h-5 w-5" />Watch the product video</a>;
}

export { StoreIcon };
