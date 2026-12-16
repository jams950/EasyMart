import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Building2, CheckCircle2, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Logo } from "@/components/ui/logo";
import { homeFor, useAuth } from "@/contexts/AuthContext";
import { api, errorMessage, identity } from "@/services/api";
import type { Me } from "@/types";
import { usePlans } from "./Pricing";
import { formatPeso } from "@/utils/format";

function AuthShell({ title, subtitle, children, wide }: { title: string; subtitle: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid min-h-[calc(100vh-4rem)] place-items-center bg-surface px-4 py-12">
      <div className={wide ? "w-full max-w-2xl" : "w-full max-w-md"}>
        <div className="mb-6 text-center"><h1 className="text-2xl font-bold">{title}</h1><p className="mt-1 text-sm text-slate-500">{subtitle}</p></div>
        <Card className="p-6 sm:p-8">{children}</Card>
      </div>
    </div>
  );
}

const DEMO = [["Customer", "juan@example.com"], ["Business owner", "owner@lolainday.ph"], ["Employee", "staff1@lolainday.ph"], ["Admin", "admin@stocksync.ph"]];

export function Login() {
  const { login } = useAuth();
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
      const me = await login(creds?.[0] ?? email, creds?.[1] ?? password);
      const next = sp.get("next");
      nav(next && next.startsWith("/") ? next : homeFor(me.user.role), { replace: true });
      toast.success(`Welcome back, ${me.user.full_name.split(" ")[0]}!`);
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Log in to StockSync" subtitle={<>New here? <Link to="/register" className="font-medium text-emerald-700 hover:underline">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" htmlFor="password"><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{err}</p>}
        <Button type="submit" className="w-full" size="lg" loading={busy}>Log in</Button>
      </form>
      <div className="mt-6 border-t border-slate-100 pt-5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Demo accounts (password Demo@1234)</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO.map(([role, mail]) => <Button key={mail} variant="outline" size="sm" disabled={busy} onClick={() => submit(undefined, [mail!, "Demo@1234"])}>{role}</Button>)}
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
            <Link key={to as string} to={to as string} className="rounded-xl border border-slate-200 p-5 transition hover:border-emerald-400 hover:shadow-lift">
              <Icon className="h-6 w-6 text-emerald-600" /><p className="mt-4 font-semibold text-navy">{t as string}</p><p className="mt-1 text-sm text-slate-500">{d as string}</p>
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
        <Field label="Password" htmlFor="pw" hint="At least 8 characters with letters and numbers"><Input id="pw" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={set("password")} /></Field>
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
  const [f, setF] = useState({ business_name: "", business_category: "Grocery", owner_name: "", email: "", contact_number: "", store_address: "", city: "", description: "", supporting_info: "", plan_code: sp.get("plan") ?? "basic", password: "" });
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const me = (await api.post<Me>(identity("/auth/register/business"), { ...f, description: f.description || null, supporting_info: f.supporting_info || null })).data;
      if (logo) { const fd = new FormData(); fd.append("file", logo); await api.post(identity("/business/logo"), fd).catch(() => toast.error("Logo upload failed. You can add it later in Business Settings.")); }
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
          <p className="text-sm font-semibold text-navy">Business details</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Business name" htmlFor="bn"><Input id="bn" required minLength={2} value={f.business_name} onChange={set("business_name")} /></Field>
            <Field label="Business category" htmlFor="bc"><Select id="bc" value={f.business_category} onChange={set("business_category")}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          </div>
          <Field label="Store address" htmlFor="sa"><Input id="sa" required minLength={5} value={f.store_address} onChange={set("store_address")} placeholder="Street, barangay" /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="City" htmlFor="ci"><Input id="ci" required value={f.city} onChange={set("city")} /></Field>
            <Field label="Contact number" htmlFor="cn"><Input id="cn" required value={f.contact_number} onChange={set("contact_number")} /></Field>
          </div>
          <Field label="Business description" htmlFor="bd"><Textarea id="bd" rows={3} value={f.description} onChange={set("description")} placeholder="What do you sell? What makes your store special?" /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Business logo (optional)" htmlFor="lg" hint="PNG, JPG or WebP up to 2 MB"><Input id="lg" type="file" accept="image/png,image/jpeg,image/webp" className="py-1.5" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} /></Field>
            <Field label="Supporting information (optional)" htmlFor="si" hint="e.g. DTI / BIR registration number"><Input id="si" value={f.supporting_info} onChange={set("supporting_info")} /></Field>
          </div>
        </section>
        <section className="space-y-4 border-t border-slate-100 pt-6">
          <p className="text-sm font-semibold text-navy">Owner account</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Owner name" htmlFor="on"><Input id="on" required minLength={2} value={f.owner_name} onChange={set("owner_name")} /></Field>
            <Field label="Email address" htmlFor="oe"><Input id="oe" type="email" required value={f.email} onChange={set("email")} /></Field>
          </div>
          <Field label="Password" htmlFor="op" hint="At least 8 characters with letters and numbers"><Input id="op" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set("password")} /></Field>
        </section>
        <section className="space-y-3 border-t border-slate-100 pt-6">
          <p className="text-sm font-semibold text-navy">Subscription plan</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {plans?.map((p) => (
              <label key={p.code} className={`cursor-pointer rounded-xl border p-4 transition ${f.plan_code === p.code ? "border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300"}`}>
                <input type="radio" name="plan" className="sr-only" checked={f.plan_code === p.code} onChange={() => setF({ ...f, plan_code: p.code })} />
                <p className="font-semibold text-navy">{p.name}</p><p className="num text-sm text-slate-500">{formatPeso(p.monthly_price, true)}/month</p>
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
