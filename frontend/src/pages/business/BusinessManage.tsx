import { useEffect, useState } from "react";
import { imageForm } from "@/utils/image";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, BarChart3, Boxes, Camera, ClipboardList, Clock, Cpu, Lock, MapPin, Package, Plus, ShieldCheck, ShoppingBag, Upload, Users, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { analytics, api, del, errorMessage, get, identity, inventory, orders, patch, post } from "@/services/api";
import type { InventoryItem, Order, Paged, Plan, Store, StorePhoto as StorePhotoT } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveStore, useStores } from "@/hooks/useActiveStore";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Skeleton, StatCard, Table, TableSkeleton, Td } from "@/components/ui/misc";
import { PlanGrid } from "@/pages/public/Pricing";
import { AccessibilitySettings, AvatarCard, PasswordForm, ProfileForm } from "@/pages/shared";
import { cn, formatDate, formatNumber, formatPeso, pctChange, titleCase } from "@/utils/format";
import { OrdersTable, RevenueChart } from "./BusinessCore";
import { StorePhoto as StorePhotoBox, useLocations } from "@/components/shop";

const PIE = ["#10B981", "#64748B", "#3B82F6", "#F59E0B", "#94A3B8", "#EF4444", "#8B5CF6", "#06B6D4"];

function UpgradeCard({ feature, plan = "Growth" }: { feature: string; plan?: string }) {
  return (
    <Card><EmptyState icon={Lock} title={`${feature} is available on ${plan} and above`} description="Upgrade your subscription to unlock this feature. Billing is simulated in this version."
      action={<Button asChild><Link to="/business/subscription">View plans</Link></Button>} /></Card>
  );
}

interface BizAnalytics {
  summary: { revenue: number; orders: number; completed_orders: number; units_sold: number; average_order_value: number; completion_rate: number };
  previous: BizAnalytics["summary"];
  series: { date: string; revenue: number; orders: number }[];
  status_breakdown: { status: string; count: number }[];
  top_products: { name: string; units: number; revenue: number }[];
  by_store: { store: string; revenue: number }[];
  fulfillment: Record<string, number>;
  computation: { mode: string; workers: number; rows: number; elapsed_ms: number };
}

export function AnalyticsPage() {
  const { me } = useAuth();
  const { stores } = useActiveStore();
  const [days, setDays] = useState(30);
  const [store, setStore] = useState("");
  const locked = !me?.plan || me.plan === "basic";
  const { data, isLoading, error } = useQuery({ queryKey: ["biz-analytics", days, store], enabled: !locked, queryFn: () => get<BizAnalytics>(analytics("/analytics/business"), { days, store_id: store || undefined }) });
  if (locked) return <div><PageHeader title="Sales Analytics" /><UpgradeCard feature="Sales analytics" /></div>;
  const s = data?.summary, p = data?.previous;
  return (
    <div>
      <PageHeader title="Sales Analytics" description="Revenue counts completed orders only." actions={<>
        {stores.length > 1 && <Select className="w-52" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store"><option value="">All stores</option>{stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
        <Select className="w-40" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Date range"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></Select></>} />
      {error && <ErrorState message={errorMessage(error)} />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Revenue" value={formatPeso(s?.revenue ?? 0)} icon={Wallet} loading={isLoading} change={s && p ? pctChange(s.revenue, p.revenue) : null} hint="vs previous period" />
        <StatCard label="Orders" value={formatNumber(s?.orders)} icon={ShoppingBag} loading={isLoading} change={s && p ? pctChange(s.orders, p.orders) : null} />
        <StatCard label="Avg. order value" value={formatPeso(s?.average_order_value ?? 0)} icon={BarChart3} loading={isLoading} />
        <StatCard label="Completion rate" value={`${((s?.completion_rate ?? 0) * 100).toFixed(1)}%`} icon={ClipboardList} loading={isLoading} hint={`${formatNumber(s?.units_sold)} units sold`} />
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Revenue over time</CardTitle>{data && <Badge title="How this report was computed"><Cpu className="h-3 w-3" />{data.computation.mode} · {data.computation.rows} orders · {data.computation.elapsed_ms} ms</Badge>}</CardHeader>
        <CardContent className="h-72">{isLoading ? <Skeleton className="h-full" /> : data && <RevenueChart data={data.series} />}</CardContent>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Top products</CardTitle></CardHeader>
          <CardContent className="h-80">{data?.top_products.length ? (
            <ResponsiveContainer width="100%" height="100%"><BarChart data={data.top_products} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid stroke="rgb(148 163 184 / 0.25)" horizontal={false} /><XAxis type="number" tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v: number, k) => (k === "revenue" ? formatPeso(v) : `${v} units`)} contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} />
              <Bar dataKey="units" fill="#059669" radius={[0, 4, 4, 0]} barSize={16} /></BarChart></ResponsiveContainer>
          ) : <EmptyState icon={Package} title="No sales in this period" />}</CardContent></Card>
        <Card><CardHeader><CardTitle>Order status</CardTitle></CardHeader>
          <CardContent className="flex h-80 items-center gap-4">{data?.status_breakdown.length ? (<>
            <ResponsiveContainer width="55%" height="100%"><PieChart><Pie data={data.status_breakdown} dataKey="count" nameKey="status" innerRadius="55%" outerRadius="85%" paddingAngle={2}>
              {data.status_breakdown.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip formatter={(v: number, n) => [v, titleCase(String(n))]} contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} /></PieChart></ResponsiveContainer>
            <ul className="flex-1 space-y-2 text-sm">{data.status_breakdown.map((x, i) => <li key={x.status} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PIE[i % PIE.length] }} />{titleCase(x.status)}<span className="num ml-auto font-semibold">{x.count}</span></li>)}</ul>
          </>) : <EmptyState title="No orders yet" />}</CardContent></Card>
      </div>
      {data && data.by_store.length > 1 && (
        <Card className="mt-6"><CardHeader><CardTitle>Revenue by store</CardTitle></CardHeader>
          <Table head={["Store", "Revenue"]}>{data.by_store.map((b) => <tr key={b.store}><Td className="font-medium text-heading">{b.store}</Td><Td className="num font-semibold">{formatPeso(b.revenue)}</Td></tr>)}</Table></Card>
      )}
    </div>
  );
}

export function InventoryReportsPage() {
  const { me } = useAuth();
  const { storeId, store } = useActiveStore();
  const locked = !me?.plan || me.plan === "basic";
  const { data, isLoading } = useQuery({ queryKey: ["inv-report", storeId], enabled: !!storeId && !locked, queryFn: () => get<{ summary: Record<string, number>; movements_30d: Record<string, number>; low_stock: InventoryItem[]; top_sellers: { product_name: string; sku: string; units_sold: number; available: number }[] }>(inventory("/inventory/report"), { store_id: storeId }) });
  if (locked) return <div><PageHeader title="Inventory Reports" /><UpgradeCard feature="Inventory reports" /></div>;
  const exportCsv = () => {
    if (!data) return;
    const rows = [["Product", "SKU", "Units sold (all time)", "Available"], ...data.top_sellers.map((t) => [t.product_name, t.sku, t.units_sold, t.available])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `inventory-report-${store?.name ?? "store"}.csv`; a.click();
  };
  return (
    <div>
      <PageHeader title="Inventory Reports" description={`Stock health for ${store?.name ?? "your store"}.`} actions={<Button variant="outline" onClick={exportCsv} disabled={!data}>Export CSV</Button>} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="SKUs" value={formatNumber(data?.summary.sku_count)} icon={Package} loading={isLoading} />
        <StatCard label="Units available" value={formatNumber(data?.summary.units_available)} icon={Boxes} loading={isLoading} />
        <StatCard label="Units reserved" value={formatNumber(data?.summary.units_reserved)} icon={ClipboardList} loading={isLoading} />
        <StatCard label="Low stock" value={formatNumber(data?.summary.low_stock_count)} icon={AlertTriangle} loading={isLoading} />
        <StatCard label="Out of stock" value={formatNumber(data?.summary.out_of_stock_count)} icon={AlertTriangle} loading={isLoading} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Best sellers</CardTitle><CardDescription>Units sold through completed orders</CardDescription></CardHeader>
          {isLoading ? <TableSkeleton /> : <Table head={["Product", "Sold", "Available"]}>{data?.top_sellers.map((t) => <tr key={t.sku}><Td className="font-medium text-heading">{t.product_name}</Td><Td className="num font-semibold">{t.units_sold}</Td><Td className="num">{t.available}</Td></tr>)}</Table>}</Card>
        <Card><CardHeader><CardTitle>Restock list</CardTitle><CardDescription>At or below the alert threshold</CardDescription></CardHeader>
          {data?.low_stock.length ? <Table head={["Product", "Available", "Alert at"]}>{data.low_stock.map((i) => <tr key={i.id}><Td className="font-medium text-heading">{i.product_name}</Td><Td><Badge tone={i.available_quantity ? "amber" : "red"} className="num">{i.available_quantity}</Badge></Td><Td className="num">{i.low_stock_threshold}</Td></tr>)}</Table> : <EmptyState icon={Boxes} title="Nothing to restock" />}</Card>
      </div>
      {data && <Card className="mt-6"><CardHeader><CardTitle>Movements in the last 30 days</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-6">
        {Object.entries(data.movements_30d).map(([k, v]) => <div key={k}><p className="text-xs uppercase tracking-wide text-slate-500">{titleCase(k)}</p><p className="num font-display text-xl font-bold text-heading">{formatNumber(v)}</p></div>)}
      </CardContent></Card>}
    </div>
  );
}

interface Employee { id: number; user_id: number; full_name: string; email: string; phone: string | null; store_id: number; store_name: string; position: string | null; is_active: boolean; created_at: string }

export function EmployeesPage() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const { data: stores } = useStores();
  const locked = !me?.plan || me.plan === "basic";
  const { data, isLoading } = useQuery({ queryKey: ["employees"], enabled: !locked, queryFn: () => get<Employee[]>(identity("/business/employees")) });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ full_name: "", email: "", phone: "", store_id: "", position: "Store Staff", password: "" });
  const create = useMutation({ mutationFn: () => post(identity("/business/employees"), { ...f, store_id: Number(f.store_id || stores?.[0]?.id), phone: f.phone || null }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["employees"] }); setOpen(false); toast.success("Employee account created"); setF({ full_name: "", email: "", phone: "", store_id: "", position: "Store Staff", password: "" }); }, onError: (e) => toast.error(errorMessage(e)) });
  const toggle = useMutation({ mutationFn: (e: Employee) => patch(identity(`/business/employees/${e.id}`), { is_active: !e.is_active }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["employees"] }); toast.success("Employee updated"); }, onError: (e) => toast.error(errorMessage(e)) });
  const move = useMutation({ mutationFn: ({ e, store }: { e: Employee; store: number }) => patch(identity(`/business/employees/${e.id}`), { store_id: store }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["employees"] }); toast.success("Store assignment updated"); } });
  if (locked) return <div><PageHeader title="Employee Management" /><UpgradeCard feature="Employee accounts" /></div>;
  return (
    <div>
      <PageHeader title="Employee Management" description="Employees can manage inventory and process orders for their assigned store. They can't change products, settings or billing." actions={<Button variant="accent" onClick={() => setOpen(true)}><Plus />Add employee</Button>} />
      <Card>
        {isLoading ? <TableSkeleton /> : data?.length ? (
          <Table head={["Name", "Email", "Store", "Position", "Status", ""]}>
            {data.map((e) => (
              <tr key={e.id}><Td className="font-medium text-heading">{e.full_name}</Td><Td className="text-slate-600">{e.email}</Td>
                <Td>{(stores?.length ?? 0) > 1 ? <Select className="h-8 w-48 text-xs" value={e.store_id} onChange={(ev) => move.mutate({ e, store: Number(ev.target.value) })}>{stores?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select> : e.store_name}</Td>
                <Td className="text-slate-600">{e.position}</Td><Td><StatusBadge status={e.is_active ? "active" : "disabled"} /></Td>
                <Td><Button size="sm" variant="outline" loading={toggle.isPending && toggle.variables?.id === e.id} onClick={() => toggle.mutate(e)}>{e.is_active ? "Deactivate" : "Reactivate"}</Button></Td></tr>
            ))}
          </Table>
        ) : <EmptyState icon={Users} title="No employees yet" description="Give your staff their own login to process orders and update stock." />}
      </Card>
      <Dialog open={open} onOpenChange={setOpen} title="Add employee" description="They'll log in with this email and password." footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={create.isPending} onClick={() => create.mutate()}>Create account</Button></>}>
        <div className="grid gap-4">
          <Field label="Full name" htmlFor="e-n"><Input id="e-n" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Email" htmlFor="e-e"><Input id="e-e" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="e-p"><Input id="e-p" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Assigned store" htmlFor="e-s"><Select id="e-s" value={f.store_id} onChange={(e) => setF({ ...f, store_id: e.target.value })}>{stores?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            <Field label="Position" htmlFor="e-pos"><Input id="e-pos" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} /></Field>
          </div>
          <Field label="Temporary password" htmlFor="e-pw" hint="At least 8 characters with letters and numbers"><Input id="e-pw" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

interface SubResp { subscription: { id: number; status: string; plan: Plan; current_period_start: string; current_period_end: string } | null; invoices: { id: number; plan_code: string; amount: string; status: string; period_start: string; period_end: string; issued_at: string }[]; usage: { stores: number; employees: number } }

export function SubscriptionPage() {
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["subscription"], queryFn: () => get<SubResp>(identity("/business/subscription")) });
  const change = useMutation({ mutationFn: (code: string) => post<SubResp>(identity("/business/subscription"), { plan_code: code }), onSuccess: async (r) => { qc.setQueryData(["subscription"], r); await refresh(); toast.success(`You're now on ${r.subscription?.plan.name}. (Simulated billing)`); }, onError: (e) => toast.error(errorMessage(e)) });
  const sub = data?.subscription;
  return (
    <div>
      <PageHeader title="Subscription & Billing" description="Billing is simulated in this version: plan changes take effect immediately and no payment is collected." />
      {isLoading ? <Skeleton className="h-40 rounded-xl" /> : sub && (
        <Card className="mb-8"><CardContent className="grid grid-cols-1 gap-6 sm:grid-cols-4">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Current plan</p><p className="mt-1 font-display text-2xl font-bold text-heading">{sub.plan.name}</p><StatusBadge status={sub.status} /></div>
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Price</p><p className="num mt-1 font-display text-2xl font-bold text-heading">{formatPeso(sub.plan.monthly_price)}</p><p className="text-xs text-slate-500">per month</p></div>
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Current period</p><p className="mt-1 text-sm font-medium text-heading">{formatDate(sub.current_period_start)} – {formatDate(sub.current_period_end)}</p></div>
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Usage</p><p className="num mt-1 text-sm text-heading">{data!.usage.stores} / {sub.plan.max_stores} stores</p><p className="num text-sm text-heading">{data!.usage.employees} / {sub.plan.max_employees} employees</p></div>
        </CardContent></Card>
      )}
      <PlanGrid current={sub?.plan.code} onChoose={(c) => change.mutate(c)} choosing={change.isPending ? change.variables : null} />
      <Card className="mt-8"><CardHeader><CardTitle>Billing history</CardTitle><Badge>Simulated</Badge></CardHeader>
        {data?.invoices.length ? <Table head={["Issued", "Plan", "Period", "Amount", "Status"]}>{data.invoices.map((i) => <tr key={i.id}><Td>{formatDate(i.issued_at)}</Td><Td className="uppercase">{i.plan_code}</Td><Td className="text-slate-500">{formatDate(i.period_start)} – {formatDate(i.period_end)}</Td><Td className="num font-semibold">{formatPeso(i.amount)}</Td><Td><StatusBadge status={i.status} /></Td></tr>)}</Table> : <EmptyState title="No invoices yet" description="Invoices appear after your trial ends and your plan becomes active." />}
      </Card>
    </div>
  );
}

const PHOTO_KINDS: { value: StorePhotoT["kind"]; label: string; hint: string }[] = [
  { value: "profile", label: "Storefront", hint: "The outside of your store with its signage, as customers see it from the street" },
  { value: "cover", label: "Cover photo", hint: "A wide photo of your store for the top of your store page" },
  { value: "interior", label: "Inside the store", hint: "Your shelves, counter or aisles" },
  { value: "other", label: "Other store photo", hint: "Another photo of your actual store" },
];
const KIND_LABEL = Object.fromEntries(PHOTO_KINDS.map((k) => [k.value, k.label]));

/** Photos of the physical store. Each one is checked by an admin before customers see it. */
function StorePhotosManager({ store, canEdit }: { store: Store; canEdit: boolean }) {
  const qc = useQueryClient();
  const key = ["store-photos", store.id];
  const { data: photos, isLoading } = useQuery({ queryKey: key, queryFn: () => get<StorePhotoT[]>(identity(`/business/stores/${store.id}/photos`)) });
  const [kind, setKind] = useState<StorePhotoT["kind"]>("profile");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState<StorePhotoT | null>(null);
  useEffect(() => { if (!file) { setPreview(null); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ["my-stores"] }); };
  const up = useMutation({
    mutationFn: async () => api.post(identity(`/business/stores/${store.id}/photos?kind=${kind}`), await imageForm(file!)),
    onSuccess: () => { refresh(); setFile(null); setConfirm(false); toast.success("Photo sent for verification. It appears on your store page once approved."); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rm = useMutation({
    mutationFn: (id: number) => del(identity(`/business/stores/${store.id}/photos/${id}`)),
    onSuccess: () => { refresh(); setRemoving(null); toast.success("Photo removed"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const approved = photos?.filter((p) => p.status === "approved").length ?? 0;
  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-heading"><Camera className="h-4 w-4 text-primary" />Store photos</p>
        {!isLoading && !approved && <Badge tone="amber">No verified photo yet</Badge>}
      </div>
      {isLoading ? <Skeleton className="mt-3 h-20 rounded-lg" /> : photos?.length ? (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-lg border border-slate-200">
              <a href={p.url} target="_blank" rel="noreferrer" className="block h-24"><img src={p.url} alt={`${KIND_LABEL[p.kind]} photo`} className="h-full w-full object-cover" /></a>
              <div className="space-y-1 p-2 text-xs">
                <div className="flex items-center justify-between gap-1"><span className="font-medium text-heading">{KIND_LABEL[p.kind]}</span>
                  <Badge tone={p.status === "approved" ? "green" : p.status === "rejected" ? "red" : "amber"}>{p.status === "approved" ? "Verified" : p.status === "rejected" ? "Not accepted" : "Checking"}</Badge></div>
                {p.review_note && <p className="text-red-700">{p.review_note}</p>}
                {canEdit && <button type="button" className="font-medium text-slate-500 hover:text-red-600" onClick={() => setRemoving(p)}>Remove</button>}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-slate-500">No photos yet. Customers see a "photo pending" placeholder until a photo of your store is verified.</p>}
      {canEdit && (
        <div className="mt-4 rounded-lg bg-slate-50 p-3">
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Select aria-label="Photo type" value={kind} onChange={(e) => setKind(e.target.value as StorePhotoT["kind"])}>
              {PHOTO_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a store photo" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:shadow-sm"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setConfirm(false); }} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{PHOTO_KINDS.find((k) => k.value === kind)?.hint}. JPG, PNG or WebP up to 2 MB.</p>
          {preview && (
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <img src={preview} alt="Preview of the photo to upload" className="h-28 w-44 rounded-lg object-cover ring-1 ring-slate-200" />
              <div className="flex-1 space-y-2">
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                  This is a real, current photo of {store.name}, taken at our location. It is not from the internet or of another business.</label>
                <Button size="sm" loading={up.isPending} disabled={!confirm} onClick={() => up.mutate()}><Upload />Send for verification</Button>
              </div>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Remove this photo?" description={removing?.status === "approved" ? "Customers will no longer see it on your store page." : "It will be withdrawn from verification."}
        confirmLabel="Remove" destructive loading={rm.isPending} onConfirm={() => removing && rm.mutate(removing.id)} />
    </div>
  );
}

function StoreReviewNotice({ s }: { s: Store }) {
  if (!s.review_status || s.review_status === "approved") return null;
  const pending = s.review_status === "pending";
  return (
    <div className={cn("mt-3 flex gap-2 rounded-lg p-3 text-sm", pending ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>
      {pending ? <Clock className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
      <p>{pending ? "Waiting for EasyMart to verify this store's details and location. It is hidden from customers until then."
        : <>Store details not accepted: {s.review_note ?? "please check your details"}. Edit the store to correct them; it is checked again automatically.</>}</p>
    </div>
  );
}

export function StoreProfilePage() {
  const qc = useQueryClient();
  const { me, refresh } = useAuth();
  const { data: stores, isLoading } = useStores();
  const [editing, setEditing] = useState<Store | "new" | null>(null);
  const [f, setF] = useState<Record<string, string | boolean>>({});
  const { data: loc } = useLocations();
  const owner = me?.user.role === "owner";
  const open = (s: Store | "new") => { setEditing(s); setF(s === "new" ? { name: "", address: "", city: "", barangay: "", street: "", phone: "", opening_hours: "8:00 AM - 8:00 PM", offers_delivery: true, offers_pickup: true } : { ...s, barangay: s.barangay ?? "", street: s.street ?? "" } as unknown as Record<string, string | boolean>); };
  const missing = ["name", "city", "barangay", "street", "address", "phone", "opening_hours"].filter((k) => !String(f[k] ?? "").trim());
  const save = useMutation({
    mutationFn: () => { const body = { name: f.name, address: f.address, city: f.city, barangay: String(f.barangay).trim(), street: String(f.street).trim(), phone: f.phone || null, opening_hours: f.opening_hours || null, offers_delivery: !!f.offers_delivery, offers_pickup: !!f.offers_pickup, ...(editing !== "new" ? { status: f.status } : {}) };
      return editing === "new" ? post(identity("/business/stores"), body) : patch(identity(`/business/stores/${(editing as Store).id}`), body); },
    onSuccess: async () => { qc.invalidateQueries({ queryKey: ["my-stores"] }); if (editing === "new") await refresh(); setEditing(null); toast.success(editing === "new" ? "Store added. EasyMart will verify it before customers can see it." : "Store saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div>
      <PageHeader title="Store Profile" description="Store details and photos shown to customers in the marketplace." actions={owner && <Button variant="accent" onClick={() => open("new")}><Plus />Add store</Button>} />
      <Card className="mb-5 flex gap-3 border-emerald-200 bg-sky-soft p-4 text-sm text-heading">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div><p className="font-semibold">Show customers your real store</p>
          <p className="mt-0.5 text-slate-600">EasyMart lists only verified businesses located in Biliran Province. Upload photos of your actual store (storefront with signage, inside, shelves). Photos from the internet, stock photos or another business's photos are rejected. An admin checks each photo and your address before they appear to customers.</p></div>
      </Card>
      {isLoading ? <Skeleton className="h-48 rounded-xl" /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {stores?.map((s) => (
            <Card key={s.id} className="overflow-hidden">
              <div className="relative h-36"><StorePhotoBox url={s.cover_url ?? s.photo_url} name={s.name} /></div>
              <div className="p-5">
              <div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-heading">{s.name}</p><p className="text-xs text-slate-500">Store #{s.id}</p></div>
                <div className="flex flex-wrap justify-end gap-1.5"><StatusBadge status={s.status} />{s.review_status === "approved" ? <Badge tone="green"><ShieldCheck className="h-3 w-3" />Verified</Badge> : <Badge tone={s.review_status === "rejected" ? "red" : "amber"}>{s.review_status === "rejected" ? "Needs changes" : "Verification pending"}</Badge>}</div></div>
              <StoreReviewNotice s={s} />
              <div className="mt-4 space-y-1.5 text-sm text-slate-600">
                <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-slate-400" />{[s.street, s.barangay && `Brgy. ${s.barangay}`, s.city].filter(Boolean).join(", ")}{!s.barangay && <Badge tone="amber" className="ml-1">Add barangay</Badge>}</p>
                <p className="pl-6 text-xs text-slate-500">{s.address}</p>
                <p>☎ {s.phone ?? "—"} · {s.opening_hours}</p></div>
              <div className="mt-3 flex gap-1.5">{s.offers_pickup && <Badge>Pickup</Badge>}{s.offers_delivery && <Badge tone="blue">Delivery</Badge>}</div>
              {owner && <Button className="mt-4" variant="outline" size="sm" onClick={() => open(s)}>Edit store</Button>}
              <StorePhotosManager store={s} canEdit={owner} />
              </div>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing === "new" ? "Add a store" : "Edit store"}
        description={editing === "new" ? "The store must be physically located in Biliran Province. EasyMart verifies it before customers can see it. Multi-store management requires the Business Pro plan."
          : "Changing the name or location sends the store back for verification; it is hidden until checked."} wide
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={save.isPending} disabled={missing.length > 0} onClick={() => save.mutate()}>Save</Button></>}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Official store name" htmlFor="s-n" className="sm:col-span-2" hint="As shown on your signage and business permit"><Input id="s-n" value={String(f.name ?? "")} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Municipality" htmlFor="s-c"><Select id="s-c" value={String(f.city ?? "")} onChange={(e) => setF({ ...f, city: e.target.value })}>
            <option value="">Choose…</option>
            {loc?.municipalities.map((m) => <option key={m.name}>{m.name}</option>)}
          </Select></Field>
          <Field label="Barangay" htmlFor="s-b"><Input id="s-b" value={String(f.barangay ?? "")} onChange={(e) => setF({ ...f, barangay: e.target.value })} placeholder="e.g. Caraycaray" /></Field>
          <Field label="Purok / street" htmlFor="s-s"><Input id="s-s" value={String(f.street ?? "")} onChange={(e) => setF({ ...f, street: e.target.value })} placeholder="e.g. Purok 3, Vicentillo St." /></Field>
          <Field label="Phone" htmlFor="s-p"><Input id="s-p" value={String(f.phone ?? "")} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Complete business address" htmlFor="s-a" className="sm:col-span-2" hint="Landmarks help customers and riders find you"><Input id="s-a" value={String(f.address ?? "")} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="Operating hours" htmlFor="s-h" hint="e.g. Mon–Sat 7:00 AM – 8:00 PM, Sun 8 AM – 12 NN"><Input id="s-h" value={String(f.opening_hours ?? "")} onChange={(e) => setF({ ...f, opening_hours: e.target.value })} /></Field>
          {editing !== "new" && <Field label="Status" htmlFor="s-st"><Select id="s-st" value={String(f.status ?? "active")} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="active">Open (accepting orders)</option><option value="inactive">Temporarily closed (hidden)</option></Select></Field>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!f.offers_pickup} onChange={(e) => setF({ ...f, offers_pickup: e.target.checked })} />Offers pickup</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!f.offers_delivery} onChange={(e) => setF({ ...f, offers_delivery: e.target.checked })} />Offers store-managed delivery</label>
          {missing.length > 0 && <p className="text-xs text-slate-500 sm:col-span-2">Required: {missing.map((k) => ({ name: "store name", city: "municipality", barangay: "barangay", street: "purok/street", address: "address", phone: "phone", opening_hours: "operating hours" } as Record<string, string>)[k]).join(", ")}.</p>}
        </div>
      </Dialog>
    </div>
  );
}

export function BusinessSettingsPage() {
  const qc = useQueryClient();
  const { data: biz, isLoading } = useQuery({ queryKey: ["business"], queryFn: () => get<{ id: number; name: string; category: string; description: string | null; email: string; contact_number: string; logo_url: string | null; status: string; status_reason: string | null }>(identity("/business")) });
  const [f, setF] = useState<Record<string, string>>({});
  const v = (k: string) => f[k] ?? String((biz as Record<string, unknown> | undefined)?.[k] ?? "");
  const save = useMutation({ mutationFn: () => patch(identity("/business"), f), onSuccess: () => { qc.invalidateQueries({ queryKey: ["business"] }); setF({}); toast.success("Business profile saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  const logo = useMutation({ mutationFn: async (file: File) => { const fd = new FormData(); fd.append("file", file); return (await api.post(identity("/business/logo"), fd)).data; }, onSuccess: () => { qc.invalidateQueries({ queryKey: ["business"] }); toast.success("Logo updated"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="space-y-6">
      <PageHeader title="Business Settings" description="Your business profile and account." />
      {isLoading ? <Skeleton className="h-64 rounded-xl" /> : biz && (
        <Card><CardHeader><div><CardTitle>Business profile</CardTitle><CardDescription>Category: {biz.category}</CardDescription></div><StatusBadge status={biz.status} /></CardHeader>
          <CardContent>
            {biz.status_reason && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Note from EasyMart: {biz.status_reason}</p>}
            <div className="mb-6 flex items-center gap-4">
              <span className="grid h-16 w-16 place-items-center overflow-hidden rounded-2xl bg-navy font-display text-2xl font-bold text-white">{biz.logo_url ? <img src={biz.logo_url} alt="" className="h-full w-full object-cover" /> : biz.name[0]}</span>
              <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-heading hover:bg-slate-50">{logo.isPending ? "Uploading…" : "Change logo"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} /></label>
            </div>
            <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              <Field label="Business name" htmlFor="b-n"><Input id="b-n" value={v("name")} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Business email" htmlFor="b-e"><Input id="b-e" type="email" value={v("email")} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="Contact number" htmlFor="b-c"><Input id="b-c" value={v("contact_number")} onChange={(e) => setF({ ...f, contact_number: e.target.value })} /></Field>
              <Field label="Description" htmlFor="b-d" className="sm:col-span-2"><Textarea id="b-d" rows={3} value={v("description")} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
              <div className="sm:col-span-2"><Button type="submit" loading={save.isPending} disabled={!Object.keys(f).length}>Save changes</Button></div>
            </form>
          </CardContent></Card>
      )}
      <AvatarCard />
      <ProfileForm />
      <AccessibilitySettings />
      <PasswordForm />
    </div>
  );
}

export function EmployeeOverview() {
  const { me } = useAuth();
  const { data: emp } = useQuery({ queryKey: ["employee-me"], queryFn: () => get<{ employee: Employee; store: Store; business_name: string }>(identity("/employee/me")) });
  const { data: ords, isLoading } = useQuery({ queryKey: ["orders", "manage", "open"], queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { status: "pending,confirmed,preparing,ready_for_pickup,out_for_delivery", page_size: 8 }) });
  const c = ords?.status_counts ?? {};
  return (
    <div>
      <PageHeader eyebrow={emp ? `${emp.business_name} · ${emp.store.name}` : ""} title={`Hi, ${me!.user.full_name.split(" ")[0]}`} description={emp ? `${emp.employee.position} · ${emp.store.address}` : undefined} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="New orders" value={c.pending ?? 0} icon={ShoppingBag} loading={isLoading} hint="waiting to be accepted" />
        <StatCard label="Confirmed" value={c.confirmed ?? 0} icon={ClipboardList} loading={isLoading} />
        <StatCard label="Preparing" value={c.preparing ?? 0} icon={Package} loading={isLoading} />
        <StatCard label="Ready / out" value={(c.ready_for_pickup ?? 0) + (c.out_for_delivery ?? 0)} icon={Boxes} loading={isLoading} />
      </div>
      <Card className="mt-6"><CardHeader><CardTitle>Open orders</CardTitle><Button variant="link" size="sm" asChild><Link to="/staff/orders">All orders</Link></Button></CardHeader>
        {isLoading ? <TableSkeleton /> : ords?.items.length ? <OrdersTable rows={ords.items} base="/staff" /> : <EmptyState icon={ClipboardList} title="No open orders right now" />}
      </Card>
    </div>
  );
}
