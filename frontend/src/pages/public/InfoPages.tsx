import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Boxes, Building2, CheckCircle2, Cpu, Mail, MapPin, MessagesSquare, Network, Phone, Search, ShieldCheck, ShoppingCart, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { errorMessage, identity, post } from "@/services/api";
import { MarketplaceView, ProductDetailView, StoreDetailView } from "@/components/marketplace";
import { StoreDirectoryView } from "@/components/directory/StoreDirectory";
import { SectionHead } from "./Landing";

export const PublicProducts = () => <div className="container-page py-10"><MarketplaceView base="/products" /></div>;
export const PublicProductDetail = () => <div className="container-page py-10"><ProductDetailView base="/products" storeBase="/stores" listBase="/products" homeHref="/" /></div>;
export const PublicStores = () => <div className="container-page py-10"><StoreDirectoryView base="/stores" productsHref="/products" /></div>;
export const PublicStoreDetail = () => <div className="container-page py-10"><StoreDetailView productBase="/products" back="/stores" /></div>;

export function About() {
  return (
    <div>
      <section className="container-page py-16">
        <SectionHead eyebrow="About EasyMart" title="Independent businesses, connected." sub="EasyMart is a cloud platform that gives independent local stores a shared digital storefront without taking away their independence." />
        <div className="mx-auto mt-14 grid max-w-5xl gap-6 md:grid-cols-3">
          {[[Store, "Independence first", "Each business controls its own products, prices, inventory, employees and orders. EasyMart never mixes one store's data with another's."],
            [Network, "Connected availability", "Customers search one platform and see what every participating store has, right now."],
            [ShieldCheck, "Trustworthy by design", "Atomic stock reservations, role-based access and audit logs keep orders accurate and data private."]].map(([I, t, d]) => {
            const Icon = I as typeof Store;
            return <Card key={t as string} className="p-6"><Icon className="h-6 w-6 text-emerald-600" /><h3 className="mt-4 font-semibold">{t as string}</h3><p className="mt-2 text-sm leading-relaxed text-slate-600">{d as string}</p></Card>;
          })}
        </div>
      </section>
      <section className="bg-navy py-16 text-white">
        <div className="container-page grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl font-bold text-white">Built as a distributed system</h2>
            <p className="mt-4 leading-relaxed text-white/70">EasyMart runs as five independently deployable services: Identity & Business, Product Catalog, Inventory & Reservation, Order Management, and Analytics & Notifications. They communicate over REST for requests that need an immediate answer and through RabbitMQ events for everything else. Product search fans out across stores in parallel worker processes.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {["Identity & Business", "Product Catalog", "Inventory & Reservation", "Order Management", "Analytics & Notifications", "RabbitMQ + Celery workers"].map((s) => (
              <div key={s} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-4"><Cpu className="h-4 w-4 text-emerald-400" />{s}</div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export function HowItWorks() {
  const customer = [[Search, "Search", "Type what you need. EasyMart searches all participating stores in parallel and shows matching products with price, stock status and last update time."],
    [ShoppingCart, "Add to cart", "Pick the offer you like. Items from different stores are grouped; each store checks out separately."],
    [CheckCircle2, "Check out & reserve", "On checkout the Inventory Service atomically reserves your items. If stock ran out a moment ago, you'll know immediately and nothing is charged."],
    [Truck, "Pick up or receive", "Follow your order live: Pending → Confirmed → Preparing → Ready for Pickup / Out for Delivery → Completed."]];
  const business = [[Building2, "Register & get approved", "Submit your business details and choose a plan. An administrator verifies your application."],
    [Boxes, "List products & stock", "Add products one by one or import a CSV. Set prices and opening stock per store."],
    [MessagesSquare, "Receive orders live", "New orders appear instantly. Accept, prepare and complete them with your staff."],
    [ArrowRight, "Grow with insights", "Track revenue, best sellers and low-stock items to plan restocking."]];
  return (
    <div className="container-page py-16">
      <SectionHead eyebrow="How it works" title="One platform, two sides of local retail" />
      {[["For customers", customer], ["For businesses", business]].map(([title, steps]) => (
        <div key={title as string} className="mx-auto mt-14 max-w-4xl">
          <h2 className="text-xl font-bold">{title as string}</h2>
          <div className="mt-6 space-y-4">
            {(steps as [typeof Search, string, string][]).map(([I, t, d], i) => (
              <div key={t} className="flex gap-5 rounded-2xl border border-slate-200 bg-card p-5 shadow-card">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-navy text-white"><I className="h-5 w-5" /></span>
                <div><p className="font-semibold text-heading"><span className="num mr-2 text-emerald-600">{i + 1}.</span>{t}</p><p className="mt-1 text-sm leading-relaxed text-slate-600">{d}</p></div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="mt-14 flex justify-center gap-3">
        <Button size="lg" variant="accent" asChild><Link to="/products">Start shopping</Link></Button>
        <Button size="lg" variant="outline" asChild><Link to="/register/business">Register your business</Link></Button>
      </div>
    </div>
  );
}

export function Contact() {
  const [form, setForm] = useState({ name: "", email: "", subject: "", message: "" });
  const m = useMutation({
    mutationFn: () => post<{ message: string }>(identity("/contact"), form),
    onSuccess: (r) => { toast.success(r.message); setForm({ name: "", email: "", subject: "", message: "" }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="container-page grid gap-12 py-16 lg:grid-cols-2">
      <div>
        <SectionHead eyebrow="Contact" title="We'd love to hear from you" align="left" sub="Questions about joining, a store, or an order? Send us a message." />
        <div className="mt-8 space-y-4 text-sm text-slate-600">
          <p className="flex items-center gap-3"><Mail className="h-4 w-4 text-emerald-600" />support@stocksync.ph</p>
          <p className="flex items-center gap-3"><Phone className="h-4 w-4 text-emerald-600" />+63 53 500 1234 (Mon–Sat, 9AM–6PM)</p>
          <p className="flex items-center gap-3"><MapPin className="h-4 w-4 text-emerald-600" />Naval, Biliran 6543, Philippines</p>
        </div>
      </div>
      <Card className="p-6">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="c-name"><Input id="c-name" required minLength={2} value={form.name} onChange={set("name")} /></Field>
            <Field label="Email" htmlFor="c-email"><Input id="c-email" type="email" required value={form.email} onChange={set("email")} /></Field>
          </div>
          <Field label="Subject" htmlFor="c-subject"><Input id="c-subject" required minLength={2} value={form.subject} onChange={set("subject")} /></Field>
          <Field label="Message" htmlFor="c-msg"><Textarea id="c-msg" required minLength={5} rows={6} value={form.message} onChange={set("message")} /></Field>
          <Button type="submit" className="w-full" loading={m.isPending}>Send message</Button>
        </form>
      </Card>
    </div>
  );
}
