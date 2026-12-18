import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BarChart3, Boxes, Check, ChevronDown, Clock, Layers, MapPin, Search, ShieldCheck, ShoppingBag, Store, Truck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CategoryGrid, useCategorySummary } from "@/components/CategoryTiles";
import { useCities } from "@/components/marketplace";
import { Skeleton } from "@/components/ui/misc";
import { catalog, get, identity } from "@/services/api";
import type { Store as StoreT } from "@/types";
import { cn, formatNumber, formatPeso } from "@/utils/format";
import { PlanGrid } from "./Pricing";

interface Featured { store_id: number; name: string; business_name: string; category: string; city: string; address: string; listing_count: number; offers_delivery: boolean }

const QUICK_SEARCHES = ["rice", "coca cola", "shampoo", "hammer", "notebook", "eggs"];

/** Live platform numbers under the hero: real counts from the catalog and store directory. */
function PlatformStats() {
  const cats = useCategorySummary();
  const cities = useCities();
  // Same key as the store directory's unfiltered query, so the two share one cached request.
  const stores = useQuery({ queryKey: ["stores", "", "", ""], queryFn: () => get<StoreT[]>(identity("/stores"), {}), staleTime: 5 * 60_000 });
  const live = (cats.data ?? []).filter((c) => c.listing_count > 0);
  const items = [
    { label: "Local stores", value: stores.data?.length, icon: Store },
    { label: "Products listed", value: live.reduce((n, c) => n + c.listing_count, 0) || undefined, icon: Boxes },
    { label: "Categories", value: live.length || undefined, icon: Layers },
    { label: "Towns covered", value: cities.data?.length, icon: MapPin },
  ];
  return (
    <dl className="mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(({ label, value, icon: Icon }) => (
        <div key={label} className="rounded-xl border border-slate-200/80 bg-card/80 px-3 py-2.5 shadow-card backdrop-blur">
          <dt className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500"><Icon className="h-3.5 w-3.5 text-emerald-600" />{label}</dt>
          <dd className="num mt-0.5 font-display text-xl font-bold text-heading">{value == null ? <Skeleton className="mt-1 h-6 w-12" /> : formatNumber(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Four real products for the hero: in stock, with a photo, from four different categories. One cheap
 * browse request (no search term), so the hero fills in quickly. Nothing here is invented.
 */
interface HeroHit { listing_id: number; name: string; brand: string | null; unit: string | null; price: number; image_url: string | null; store_name: string; city: string; stock_status: string; category: string }

function HeroVisual() {
  const { data, isLoading: loading } = useQuery({
    queryKey: ["hero-picks"], staleTime: 10 * 60_000,
    queryFn: async () => {
      const items = (await get<{ items: HeroHit[] }>(catalog("/search"), { page_size: 60, in_stock: true, sort: "best_selling" })).items;
      const seen = new Set<string>();
      return items.filter((h) => h.image_url && !seen.has(h.category) && seen.add(h.category)).slice(0, 4);
    },
  });
  const hits = data ?? [];
  if (!loading && hits.length < 2) return <div className="hidden lg:block" aria-hidden />;
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none">
      <div className="absolute -inset-8 rounded-[3rem] bg-emerald-200/30 blur-3xl" aria-hidden />
      <div className="stagger relative grid grid-cols-2 gap-4 sm:gap-5">
        {(loading ? [null, null, null, null] : hits).map((h, i) => (
          <div key={h?.listing_id ?? i} className={cn(i % 2 === 1 && "translate-y-8")}>
            {h ? (
              <Link to={`/products/${h.listing_id}`} className="group block overflow-hidden rounded-2xl border border-emerald-100 bg-card shadow-lift transition duration-300 hover:-translate-y-1 hover:border-emerald-200">
                <div className="aspect-square overflow-hidden bg-white p-3">
                  <img src={h.image_url!} alt="" loading="eager" className="h-full w-full object-contain transition-transform duration-500 ease-out group-hover:scale-105" />
                </div>
                <div className="border-t border-slate-100 p-3">
                  <p className="line-clamp-1 text-sm font-semibold text-heading">{productLabel(h)}</p>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-slate-500"><Store className="h-3 w-3 shrink-0" />{h.store_name}</p>
                  <p className="num mt-1.5 font-display text-lg font-bold text-navy dark:text-emerald-300">{formatPeso(h.price)}</p>
                </div>
              </Link>
            ) : <Skeleton className="aspect-[4/5] w-full rounded-2xl" />}
          </div>
        ))}
      </div>
      {!loading && (
        <p className="relative mt-12 flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Live listings from stores in Naval · sample prices
        </p>
      )}
    </div>
  );
}

const productLabel = (h: HeroHit) => (h.brand && !h.name.toLowerCase().startsWith(h.brand.toLowerCase()) ? `${h.brand} ${h.name}` : h.name);

const FAQ = [
  ["Is EasyMart a store?", "No. EasyMart is a platform. Every business keeps control of its own products, prices, stock, employees and orders. We connect their availability and ordering into one place."],
  ["How do you prevent two people from buying the last item?", "When you check out, the store's Inventory Service reserves the exact quantity in a single atomic database operation. If the stock is gone, your order isn't confirmed and you're told right away."],
  ["Can I order from several stores at once?", "You can keep items from several stores in your cart. Each store is checked out separately so every business fulfills its own order."],
  ["How do payments work?", "In this version, payments are simulated (cash on pickup/delivery or a simulated e-wallet/card). No real money is charged."],
  ["How do businesses join?", "Register your business, choose a plan and submit your details. Our team reviews every application; once approved, your products appear in the marketplace."],
];

export default function Landing() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const { data: featured, isLoading: featuredLoading } = useQuery({ queryKey: ["featured"], queryFn: () => get<Featured[]>(catalog("/featured")) });

  return (
    <>
      {/* HERO */}
      <section className="relative isolate overflow-hidden">
        <img src="/images/easymart-hero-bg.svg" alt="" aria-hidden className="absolute inset-0 -z-10 h-full w-full object-cover dark:opacity-10" />
        <div className="container-page grid items-center gap-14 py-14 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:py-24">
          <div className="stagger">
            <Badge tone="green" className="mb-5 px-3 py-1"><MapPin className="h-3 w-3" />Local stores across Biliran Province</Badge>
            <h1 className="text-4xl font-extrabold leading-[1.08] sm:text-5xl lg:text-[58px]">Everything You Need, <span className="text-emerald-600 dark:text-emerald-400">Just a Click Away.</span></h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600">Discover local stores, explore everyday essentials, and shop conveniently with EasyMart.</p>
            <form role="search" className="mt-8 flex max-w-xl gap-2 rounded-2xl border border-slate-200 bg-card p-2 shadow-lift transition focus-within:border-emerald-400 focus-within:ring-4 focus-within:ring-emerald-500/15" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); nav(`/products${t ? `?q=${encodeURIComponent(t)}` : ""}`); }}>
              <div className="relative flex-1"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-600" />
                {/* the form's focus-within ring is the visible focus indicator for this borderless input */}
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rice, milk, shampoo, stores…" className="h-12 w-full rounded-xl bg-transparent pl-11 text-[15px] outline-none focus-visible:ring-0 focus-visible:ring-offset-0" aria-label="Search products" /></div>
              <Button size="lg" className="h-12 px-5 sm:px-7"><Search className="sm:hidden" /><span className="hidden sm:inline">Search</span></Button>
            </form>
            <div className="mt-3 flex max-w-xl flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Popular:</span>
              {QUICK_SEARCHES.map((t) => (
                <Link key={t} to={`/products?q=${encodeURIComponent(t)}`} className="rounded-full border border-slate-200 bg-card/80 px-2.5 py-1 font-medium text-slate-600 transition hover:-translate-y-px hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800">{t}</Link>
              ))}
            </div>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button size="lg" asChild className="hover:-translate-y-0.5"><Link to="/shop">Shop Now <ArrowRight /></Link></Button>
              <Button size="lg" variant="outline" asChild className="hover:-translate-y-0.5"><Link to="/stores"><Store />Explore Stores</Link></Button>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
              {["Real-time stock reservation", "Pickup or store delivery", "Compare prices instantly"].map((t) => <span key={t} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-emerald-600" />{t}</span>)}
            </div>
            <PlatformStats />
          </div>
          <HeroVisual />
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="border-y border-slate-100 bg-surface py-20">
        <div className="container-page">
          <SectionHead eyebrow="How EasyMart works" title="From search to pickup in three steps" />
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              [Search, "Search once, see every store", "One search runs across all participating stores in parallel, with live prices and stock status side by side."],
              [ShoppingBag, "Order with confidence", "At checkout, the store's inventory is atomically reserved for you, so the item you pay for is the item you get."],
              [Truck, "Pick up or get it delivered", "Track your order in real time as the store confirms, prepares and hands it over."],
            ].map(([I, t, d], i) => {
              const Icon = I as typeof Search;
              return (
                <div key={i} className="relative rounded-2xl border border-slate-200 bg-card p-6 shadow-card">
                  <span className="num absolute right-5 top-5 font-display text-5xl font-extrabold text-slate-100">0{i + 1}</span>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-navy text-white"><Icon className="h-5 w-5" /></span>
                  <h3 className="mt-5 text-lg font-semibold">{t as string}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{d as string}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FEATURED STORES */}
      <section className="py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <SectionHead eyebrow="Featured stores" title="Local businesses you can order from today" align="left" />
            <Button variant="outline" asChild><Link to="/stores">View all stores <ArrowRight /></Link></Button>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featuredLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[98px] rounded-2xl" />)}
            {(featured ?? []).map((s) => (
              <Link key={s.store_id} to={`/stores/${s.store_id}`} className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-card p-5 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lift">
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-sky-soft font-display text-xl font-bold text-heading transition group-hover:bg-navy group-hover:text-white">{s.name[0]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-heading group-hover:text-emerald-700">{s.name}</p>
                  <p className="flex items-center gap-1 truncate text-xs text-slate-500"><MapPin className="h-3 w-3 shrink-0" />{s.category} · {s.city}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="num text-xs font-medium text-emerald-700">{formatNumber(s.listing_count)} products</span>
                    {s.offers_delivery && <Badge tone="blue" className="px-1.5 py-0 text-[10px]"><Truck className="h-3 w-3" />Delivery</Badge>}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* CATEGORIES */}
      <section className="bg-navy py-20 text-white">
        <div className="container-page">
          <SectionHead eyebrow="Popular categories" title="Everything your household and business needs" dark />
          <div className="mt-10"><CategoryGrid linkBase="/products" /></div>
        </div>
      </section>

      {/* BENEFITS */}
      <section className="py-20">
        <div className="container-page grid gap-6 lg:grid-cols-2">
          <BenefitCard eyebrow="For customers" title="Shop local without the guesswork" icon={Users} items={[
            [Search, "Find it fast", "Search every nearby store at once instead of calling around."],
            [BarChart3, "Compare prices", "See the same product's price at different stores side by side."],
            [ShieldCheck, "Guaranteed stock", "Items are reserved the moment you check out."],
            [Clock, "Live order tracking", "Get updates as your order moves from pending to ready."],
          ]} />
          <BenefitCard eyebrow="For businesses" title="Get online and stay in control" icon={Store} dark items={[
            [Layers, "Online presence", "A store page and listings in a marketplace customers already use."],
            [Boxes, "Inventory that keeps up", "Stock-ins, adjustments, reservations and low-stock alerts in one place."],
            [ShoppingBag, "Simple order management", "Accept, prepare and complete orders with your team."],
            [BarChart3, "Sales analytics", "Revenue trends, top products and reports to plan your restocks."],
          ]} />
        </div>
      </section>

      {/* PRICING */}
      <section className="border-y border-slate-100 bg-surface py-20">
        <div className="container-page">
          <SectionHead eyebrow="Subscription plans" title="Simple pricing for every stage of your business" sub="Customers always shop for free. Businesses pick the plan that fits." />
          <div className="mt-12"><PlanGrid /></div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20">
        <div className="container-page max-w-3xl">
          <SectionHead eyebrow="FAQ" title="Frequently asked questions" />
          <div className="mt-10 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-card">
            {FAQ.map(([q2, a], i) => {
              const open = openFaq === i;
              return (
                <div key={i}>
                  <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold text-heading transition hover:text-emerald-700" onClick={() => setOpenFaq(open ? null : i)} aria-expanded={open} aria-controls={`faq-${i}`}>
                    {q2}<span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full transition", open ? "bg-emerald-50 text-emerald-700" : "bg-slate-50 text-slate-400")}><ChevronDown className={cn("h-4 w-4 transition-transform duration-300", open && "rotate-180")} /></span>
                  </button>
                  {/* 0fr → 1fr grid rows animate the height without measuring the content */}
                  <div id={`faq-${i}`} role="region" className={cn("grid transition-[grid-template-rows] duration-300 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} aria-hidden={!open}>
                    <div className="overflow-hidden"><p className="px-5 pb-5 text-sm leading-relaxed text-slate-600">{a}</p></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="pb-20">
        <div className="container-page">
          <div className="relative overflow-hidden rounded-3xl bg-navy px-8 py-14 text-center text-white sm:px-14">
            <div className="grid-bg absolute inset-0 opacity-20" aria-hidden />
            <h2 className="relative text-3xl font-bold text-white sm:text-4xl">Bring your store to EasyMart</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-white/70">Join independent businesses reaching more customers, without giving up control of their store.</p>
            <div className="relative mt-8 flex flex-wrap justify-center gap-3">
              <Button size="lg" variant="accent" asChild><Link to="/register/business">Register your business</Link></Button>
              <Button size="lg" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" asChild><Link to="/pricing">See pricing</Link></Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function SectionHead({ eyebrow, title, sub, align = "center", dark }: { eyebrow: string; title: string; sub?: string; align?: "center" | "left"; dark?: boolean }) {
  return (
    <div className={cn(align === "center" && "mx-auto max-w-2xl text-center")}>
      <p className={cn("text-sm font-semibold uppercase tracking-wider", dark ? "text-emerald-400" : "text-emerald-600")}>{eyebrow}</p>
      <h2 className={cn("mt-2 text-3xl font-bold sm:text-4xl", dark && "text-white")}>{title}</h2>
      {sub && <p className={cn("mt-3 text-slate-600", dark && "text-white/70")}>{sub}</p>}
    </div>
  );
}

function BenefitCard({ eyebrow, title, items, icon: Icon, dark }: { eyebrow: string; title: string; items: [typeof Search, string, string][]; icon: typeof Search; dark?: boolean }) {
  return (
    <div className={cn("rounded-3xl border p-8", dark ? "border-navy bg-navy text-white" : "border-slate-200 bg-sky-soft/60")}>
      <span className={cn("inline-flex items-center gap-2 text-sm font-semibold", dark ? "text-emerald-400" : "text-emerald-700")}><Icon className="h-4 w-4" />{eyebrow}</span>
      <h3 className={cn("mt-2 text-2xl font-bold", dark && "text-white")}>{title}</h3>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {items.map(([I, t, d]) => (
          <div key={t}><I className={cn("h-5 w-5", dark ? "text-emerald-400" : "text-heading")} />
            <p className={cn("mt-3 font-semibold", dark ? "text-white" : "text-heading")}>{t}</p>
            <p className={cn("mt-1 text-sm", dark ? "text-white/70" : "text-slate-600")}>{d}</p></div>
        ))}
      </div>
    </div>
  );
}
