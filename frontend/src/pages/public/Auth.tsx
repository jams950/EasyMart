import { useState, type ReactNode } from "react";
import { imageForm } from "@/utils/image";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Building2, CheckCircle2, Circle, Search, ShieldCheck, ShoppingBag, Store, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, PasswordInput, Select, Textarea } from "@/components/ui/form";
import { useLocations } from "@/components/shop";
import { cn } from "@/utils/format";
import { Logo } from "@/components/ui/logo";
import { homeFor, roleForPath, useAuth } from "@/contexts/AuthContext";
import { api, errorMessage, identity } from "@/services/api";
import type { Me } from "@/types";
import { usePlans } from "./Pricing";
import { formatPeso } from "@/utils/format";

const BRAND_POINTS: [typeof Search, string, string][] = [
  [Search, "Search every store at once", "Live prices and stock from local businesses, side by side."],
  [ShieldCheck, "Stock reserved at checkout", "The item you order is held for you the moment you pay."],
  [Store, "Businesses stay independent", "Each store keeps control of its products, prices and orders."],
];

/** Navy brand panel shown beside the narrow auth forms on large screens. */
function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden rounded-3xl bg-navy p-10 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="grid-bg absolute inset-0 opacity-20" aria-hidden />
      <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl" aria-hidden />
      <div className="relative">
        <p className="text-sm font-semibold uppercase tracking-wider text-emerald-400">StockSync</p>
        <h2 className="mt-3 text-3xl font-bold leading-tight text-white">Your local stores,<br />one search away.</h2>
      </div>
      <ul className="relative mt-10 space-y-6">
        {BRAND_POINTS.map(([Icon, t, d]) => (
          <li key={t} className="flex gap-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-emerald-400"><Icon className="h-5 w-5" /></span>
            <span><span className="block font-semibold text-white">{t}</span><span className="mt-0.5 block text-sm text-white/70">{d}</span></span>
          </li>
        ))}
      </ul>
      <p className="relative mt-10 text-xs text-slate-400">Demo environment: businesses, customers and payments are simulated.</p>
    </div>
  );
}

function AuthShell({ title, subtitle, children, wide }: { title: string; subtitle: ReactNode; children: ReactNode; wide?: boolean }) {
  const form = (
    <div className="w-full">
      <div className={cn("mb-6 text-center", !wide && "lg:text-left")}><h1 className="text-2xl font-bold sm:text-[28px]">{title}</h1><p className="mt-1.5 text-sm text-slate-500">{subtitle}</p></div>
      <Card className="p-6 shadow-lift sm:p-8">{children}</Card>
    </div>
  );
  if (wide) {
    return (
      <div className="bg-surface px-4 py-12 sm:py-16">
        <div className="mx-auto w-full max-w-2xl">{form}</div>
      </div>
    );
  }
  return (
    <div className="grid min-h-[calc(100vh-4rem)] place-items-center bg-surface px-4 py-12">
      <div className="grid w-full max-w-5xl items-stretch gap-10 lg:grid-cols-2">
        <BrandPanel />
        <div className="mx-auto flex w-full max-w-md items-center">{form}</div>
      </div>
    </div>
  );
}

/** Live checklist for the password rule the server enforces (8+ chars, letters and numbers). */
function PasswordChecklist({ value }: { value: string }) {
  const rules = [["At least 8 characters", value.length >= 8], ["Contains a letter", /[A-Za-z]/.test(value)], ["Contains a number", /\d/.test(value)]] as const;
  return (
    <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-3" aria-label="Password requirements">
      {rules.map(([t, ok]) => (
        <li key={t} className={cn("flex items-center gap-1.5 transition-colors", ok ? "text-emerald-700" : "text-slate-400")}>
          {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}{t}<span className="sr-only">{ok ? " (met)" : " (not met)"}</span>
        </li>
      ))}
    </ul>
  );
}

const DEMO: [typeof Search, string, string][] = [[ShoppingBag, "Customer", "juan@example.com"], [Building2, "Business owner", "owner@lolainday.ph"], [User, "Employee", "staff1@lolainday.ph"], [ShieldCheck, "Admin", "admin@stocksync.ph"]];

export function Login() {
  const { login, logout, me } = useAuth();
  const [switching, setSwitching] = useState(false);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (e?: { preventDefault: () => void }, creds?: [string, string]) => {
    e?.preventDefault();
    setBusy(true); setErr("");
    try {
      const user = await login(creds?.[0] ?? email, creds?.[1] ?? password);
      // Only follow `next` if it belongs to this account's role: an admin is never sent to a customer page
      // (or the other way round) just because the previous account left that link behind.
      const next = sp.get("next");
      const nextRole = next && next.startsWith("/") && !next.startsWith("//") ? roleForPath(next) : undefined;
      nav(next && nextRole !== undefined && (nextRole === null || nextRole === user.user.role) ? next : homeFor(user.user.role), { replace: true });
      toast.success(`Welcome back, ${user.user.full_name.split(" ")[0]}!`);
    } catch (ex) { setErr(errorMessage(ex)); setPassword(""); } finally { setBusy(false); }
  };
  // Already signed in: say who, and offer to continue or to sign out first. Never log in silently.
  if (me) {
    return (
      <AuthShell title="You're already logged in" subtitle={<>Signed in as <b className="text-heading">{me.user.full_name}</b> ({me.user.email})</>}>
        <div className="space-y-3">
          <Button className="w-full" size="lg" onClick={() => nav(homeFor(me.user.role), { replace: true })}>Continue as {me.user.full_name.split(" ")[0]}<ArrowRight /></Button>
          <Button className="w-full" size="lg" variant="outline" loading={switching}
            onClick={async () => { setSwitching(true); try { await logout(); setEmail(""); setPassword(""); toast.success("Logged out. You can sign in with another account."); } catch (ex) { toast.error(errorMessage(ex, "Couldn't log out. Check your connection and try again.")); } finally { setSwitching(false); } }}>
            Log out and use another account</Button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Log in to StockSync" subtitle={<>New here? <Link to="/register" className="font-medium text-emerald-700 hover:underline">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
        <Field label="Password" htmlFor="password"><PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{err}</p>}
        <Button type="submit" className="w-full" size="lg" loading={busy}>Log in</Button>
      </form>
      <div className="mt-6 border-t border-slate-100 pt-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Try a demo account</p>
          <p className="text-[11px] text-slate-400">password <code className="rounded bg-slate-100 px-1 text-slate-600">Demo@1234</code></p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEMO.map(([Icon, role, mail]) => (
            <button key={mail} type="button" disabled={busy} onClick={() => submit(undefined, [mail, "Demo@1234"])}
              className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-card p-2.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40 disabled:pointer-events-none disabled:opacity-50">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-soft text-heading transition group-hover:bg-emerald-100 group-hover:text-emerald-400"><Icon className="h-4 w-4" /></span>
              <span className="min-w-0"><span className="block text-sm font-semibold text-heading">{role}</span><span className="block truncate text-[11px] text-slate-500">{mail}</span></span>
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}

export function RegisterChoice() {
  return (
    <AuthShell title="Create your StockSync account" subtitle={<>Already have one? <Link to="/login" className="font-medium text-emerald-700 hover:underline">Log in</Link></>} wide>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[["/register/customer", ShoppingBag, "I'm a customer", "Discover products from local stores, compare prices and order for pickup or delivery."],
          ["/register/business", Building2, "I own a business", "List your products, manage inventory and receive orders from customers nearby."]].map(([to, I, t, d]) => {
          const Icon = I as typeof Building2;
          return (
            <Link key={to as string} to={to as string} className="group flex flex-col rounded-2xl border border-slate-200 p-6 transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-lift">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-500 group-hover:text-white"><Icon className="h-6 w-6" /></span>
              <p className="mt-5 text-lg font-semibold text-heading">{t as string}</p><p className="mt-1 flex-1 text-sm leading-relaxed text-slate-500">{d as string}</p>
              <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-emerald-700">Continue<ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" /></span>
            </Link>
          );
        })}
      </div>
    </AuthShell>
  );
}

export function RegisterCustomer() {
  const { setMe } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ full_name: "", email: "", phone: "", city: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const me = (await api.post<Me>(identity("/auth/register/customer"), { ...f, phone: f.phone || null, city: f.city || null })).data; setMe(me); toast.success("Account created!"); nav("/app"); }
    catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Create a customer account" subtitle="Free forever. Shop from local stores in minutes.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name" htmlFor="fn"><Input id="fn" required minLength={2} value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label="Email" htmlFor="em"><Input id="em" type="email" required value={f.email} onChange={set("email")} /></Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Mobile number" htmlFor="ph"><Input id="ph" placeholder="+63 9XX XXX XXXX" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="City" htmlFor="ct"><Input id="ct" value={f.city} onChange={set("city")} /></Field>
        </div>
        <Field label="Password" htmlFor="pw"><PasswordInput id="pw" autoComplete="new-password" required minLength={8} value={f.password} onChange={set("password")} /><PasswordChecklist value={f.password} /></Field>
        {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{err}</p>}
        <Button type="submit" className="w-full" size="lg" loading={busy}>Create account</Button>
      </form>
    </AuthShell>
  );
}

const CATS = ["Grocery", "Convenience", "Hardware", "Clothing", "School & Office Supplies", "General Merchandise"];

export function RegisterBusiness() {
  const { setMe } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data: plans } = usePlans();
  const [f, setF] = useState({ business_name: "", business_category: "Grocery", owner_name: "", email: "", contact_number: "", store_address: "", city: "", barangay: "", street: "", opening_hours: "8:00 AM - 8:00 PM", description: "", supporting_info: "", plan_code: sp.get("plan") ?? "basic", password: "" });
  const [logo, setLogo] = useState<File | null>(null);
  const [storePhoto, setStorePhoto] = useState<File | null>(null);
  const { data: loc } = useLocations();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const me = (await api.post<Me>(identity("/auth/register/business"), { ...f, description: f.description || null, supporting_info: f.supporting_info || null })).data;
      if (logo) { const fd = new FormData(); fd.append("file", logo); await api.post(identity("/business/logo"), fd).catch(() => toast.error("Logo upload failed. You can add it later in Business Settings.")); }
      if (storePhoto) {
        try {
          const stores = (await api.get<{ id: number }[]>(identity("/business/stores"))).data;
          const fd = await imageForm(storePhoto);
          if (stores[0]) await api.post(identity(`/business/stores/${stores[0].id}/photos?kind=profile`), fd);
        } catch { toast.error("Store photo upload failed. You can add it later in Store Profile."); }
      }
      setMe(me); setDone(true);
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  };
  if (done) return (
    <AuthShell title="Application submitted" subtitle="Thank you for registering with StockSync.">
      <div className="text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
        <p className="mt-4 text-slate-600">Your business is now <b>Pending</b> review. You can set up your store and products while you wait; they'll appear in the marketplace once an administrator approves your application.</p>
        <Button className="mt-6 w-full" onClick={() => nav("/business")}>Go to my dashboard</Button></div>
    </AuthShell>
  );
  return (
    <AuthShell title="Register your business" subtitle="Applications are usually reviewed within one business day." wide>
      <form onSubmit={submit} className="space-y-6">
        <section className="space-y-4">
          <p className="text-sm font-semibold text-heading">Business details</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Business name" htmlFor="bn"><Input id="bn" required minLength={2} value={f.business_name} onChange={set("business_name")} /></Field>
            <Field label="Business category" htmlFor="bc"><Select id="bc" value={f.business_category} onChange={set("business_category")}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          </div>
          <p className="rounded-lg bg-sky-soft p-3 text-sm text-slate-700">StockSync lists only businesses physically located in Biliran Province. An administrator verifies your address and store photos before your store is shown to customers.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Municipality" htmlFor="ci"><Select id="ci" required value={f.city} onChange={set("city")}><option value="">Choose…</option>{loc?.municipalities.map((m) => <option key={m.name}>{m.name}</option>)}</Select></Field>
            <Field label="Barangay" htmlFor="brgy"><Input id="brgy" required minLength={2} value={f.barangay} onChange={set("barangay")} placeholder="e.g. Caraycaray" /></Field>
            <Field label="Purok / street" htmlFor="st"><Input id="st" required minLength={2} value={f.street} onChange={set("street")} placeholder="e.g. Purok 3" /></Field>
          </div>
          <Field label="Complete business address" htmlFor="sa" hint="Include a landmark, e.g. beside the public market"><Input id="sa" required minLength={5} value={f.store_address} onChange={set("store_address")} /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Contact number" htmlFor="cn"><Input id="cn" required value={f.contact_number} onChange={set("contact_number")} /></Field>
            <Field label="Operating hours" htmlFor="oh"><Input id="oh" required minLength={3} value={f.opening_hours} onChange={set("opening_hours")} placeholder="Mon–Sat 7 AM – 8 PM" /></Field>
          </div>
          <Field label="Business description" htmlFor="bd"><Textarea id="bd" rows={3} value={f.description} onChange={set("description")} placeholder="What do you sell? What makes your store special?" /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Business logo (optional)" htmlFor="lg" hint="PNG, JPG or WebP up to 2 MB"><Input id="lg" type="file" accept="image/png,image/jpeg,image/webp" className="py-1.5" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} /></Field>
            <Field label="Supporting information (optional)" htmlFor="si" hint="e.g. DTI / BIR registration number"><Input id="si" value={f.supporting_info} onChange={set("supporting_info")} /></Field>
          </div>
          <Field label="Photo of your actual store" htmlFor="sp" hint="Storefront with signage, taken at your location. Not from the internet. You can add more photos later.">
            <Input id="sp" type="file" accept="image/png,image/jpeg,image/webp" className="py-1.5" onChange={(e) => setStorePhoto(e.target.files?.[0] ?? null)} /></Field>
        </section>
        <section className="space-y-4 border-t border-slate-100 pt-6">
          <p className="text-sm font-semibold text-heading">Owner account</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Owner name" htmlFor="on"><Input id="on" required minLength={2} value={f.owner_name} onChange={set("owner_name")} /></Field>
            <Field label="Email address" htmlFor="oe"><Input id="oe" type="email" required value={f.email} onChange={set("email")} /></Field>
          </div>
          <Field label="Password" htmlFor="op"><PasswordInput id="op" required minLength={8} autoComplete="new-password" value={f.password} onChange={set("password")} /><PasswordChecklist value={f.password} /></Field>
        </section>
        <section className="space-y-3 border-t border-slate-100 pt-6">
          <p className="text-sm font-semibold text-heading">Subscription plan</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {plans?.map((p) => (
              <label key={p.code} className={`cursor-pointer rounded-xl border p-4 transition ${f.plan_code === p.code ? "border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300"}`}>
                <input type="radio" name="plan" className="sr-only" checked={f.plan_code === p.code} onChange={() => setF({ ...f, plan_code: p.code })} />
                <p className="font-semibold text-heading">{p.name}</p><p className="num text-sm text-slate-500">{formatPeso(p.monthly_price, true)}/month</p>
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500">Free trial during review. Billing is simulated; no payment details are collected.</p>
        </section>
        {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{err}</p>}
        <Button type="submit" className="w-full" size="lg" loading={busy}>Submit application</Button>
      </form>
    </AuthShell>
  );
}

export function AuthLogoHeader() { return <Logo />; }
