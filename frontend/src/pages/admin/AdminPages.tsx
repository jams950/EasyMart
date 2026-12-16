import { useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, CheckCircle2, ClipboardList, Cpu, FileText, Gauge, Plus, Search, ShieldAlert, Store as StoreIcon, Users, Wallet, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { analytics, catalog, errorMessage, get, identity, patch, post, put } from "@/services/api";
import type { Paged, Plan, Store, User } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatCard, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { RevenueChart } from "@/pages/business/BusinessCore";
import { AccessibilitySettings } from "@/pages/shared";
import { formatDate, formatNumber, formatPeso, timeAgo, titleCase } from "@/utils/format";

interface Biz { id: number; name: string; category: string; description: string | null; email: string; contact_number: string; logo_url: string | null; supporting_info: string | null; status: string; status_reason: string | null; created_at: string; reviewed_at: string | null; owner_name: string; owner_email: string; store_count: number; plan: string | null }
interface Overview { identity: { total_businesses: number; businesses_by_status: Record<string, number>; total_customers: number; total_stores: number; total_employees: number; active_subscriptions: number; mrr: number } | null; identity_available: boolean; orders_all_time: number; gmv_all_time: number; summary: { revenue: number; orders: number; completed_orders: number; average_order_value: number }; series: { date: string; revenue: number; orders: number }[]; status_breakdown: { status: string; count: number }[]; top_stores: { store: string; revenue: number }[]; computation: { mode: string; elapsed_ms: number; rows: number } }

export function AdminOverview() {
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-overview"], queryFn: () => get<Overview>(analytics("/analytics/admin/overview")) });
  const pending = useQuery({ queryKey: ["admin-biz", "pending", ""], queryFn: () => get<Biz[]>(identity("/admin/businesses"), { status: "pending" }) });
  const id = data?.identity;
  return (
    <div>
      <PageHeader eyebrow="Platform" title="Platform Overview" description="StockSync at a glance across all businesses." />
      {error && <ErrorState message={errorMessage(error)} />}
      {data && !data.identity_available && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Identity Service is unreachable; account counts are temporarily unavailable. Order data is still shown (served by the Analytics Service's own read model).</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Registered businesses" value={formatNumber(id?.total_businesses)} icon={Building2} loading={isLoading} hint={id ? `${id.businesses_by_status.approved ?? 0} approved` : undefined} />
        <StatCard label="Customers" value={formatNumber(id?.total_customers)} icon={Users} loading={isLoading} />
        <StatCard label="Stores" value={formatNumber(id?.total_stores)} icon={StoreIcon} loading={isLoading} />
        <StatCard label="Total orders" value={formatNumber(data?.orders_all_time)} icon={ClipboardList} loading={isLoading} hint={`GMV ${formatPeso(data?.gmv_all_time ?? 0, true)}`} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader><div><CardTitle>Marketplace GMV · last 30 days</CardTitle><CardDescription className="num">{formatPeso(data?.summary.revenue ?? 0)} from {data?.summary.completed_orders ?? 0} completed orders</CardDescription></div></CardHeader>
          <CardContent className="h-72">{isLoading ? <Skeleton className="h-full" /> : data && <RevenueChart data={data.series} />}</CardContent></Card>
        <Card><CardHeader><CardTitle>Pending applications</CardTitle><Button variant="link" size="sm" asChild><Link to="/admin/applications">Review</Link></Button></CardHeader>
          {pending.data?.length ? <div className="divide-y divide-slate-100">{pending.data.slice(0, 6).map((b) => <div key={b.id} className="px-5 py-3"><p className="font-medium text-heading">{b.name}</p><p className="text-xs text-slate-500">{b.category} · {timeAgo(b.created_at)}</p></div>)}</div> : <EmptyState icon={CheckCircle2} title="No pending applications" />}
        </Card>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <StatCard label="Active subscriptions" value={formatNumber(id?.active_subscriptions)} icon={Wallet} loading={isLoading} />
        <StatCard label="Monthly recurring revenue" value={formatPeso(id?.mrr ?? 0)} icon={Wallet} loading={isLoading} hint="simulated billing" />
        <StatCard label="Employees on platform" value={formatNumber(id?.total_employees)} icon={Users} loading={isLoading} />
      </div>
      {data && <Card className="mt-6"><CardHeader><CardTitle>Top stores by GMV (30 days)</CardTitle></CardHeader>
        <Table head={["Store", "Revenue"]}>{data.top_stores.map((s) => <tr key={s.store}><Td className="font-medium text-heading">{s.store}</Td><Td className="num font-semibold">{formatPeso(s.revenue)}</Td></tr>)}</Table></Card>}
    </div>
  );
}

function useBusinesses(status: string, q: string) {
  return useQuery({ queryKey: ["admin-biz", status, q], queryFn: () => get<Biz[]>(identity("/admin/businesses"), { status: status || undefined, q: q || undefined }), placeholderData: keepPreviousData });
}

function StatusAction({ biz, onDone }: { biz: Biz; onDone?: () => void }) {
  const qc = useQueryClient();
  const [dlg, setDlg] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: (status: string) => post(identity(`/admin/businesses/${biz.id}/status`), { status, reason: reason || null }),
    onSuccess: (_, status) => { qc.invalidateQueries({ queryKey: ["admin-biz"] }); toast.success(`${biz.name} ${status}`); setDlg(null); setReason(""); onDone?.(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const actions: Record<string, [string, "accent" | "outline" | "destructive"][]> = { pending: [["approved", "accent"], ["rejected", "destructive"]], approved: [["suspended", "destructive"]], suspended: [["approved", "accent"]], rejected: [["approved", "outline"]] };
  return (
    <>
      <div className="flex gap-1.5">{(actions[biz.status] ?? []).map(([s, v]) => (
        <Button key={s} size="sm" variant={v} loading={m.isPending && m.variables === s} onClick={() => (s === "approved" ? m.mutate(s) : setDlg(s))}>{{ approved: biz.status === "pending" ? "Approve" : "Reinstate", rejected: "Reject", suspended: "Suspend" }[s]}</Button>
      ))}</div>
      <Dialog open={!!dlg} onOpenChange={(o) => !o && setDlg(null)} title={`${dlg === "rejected" ? "Reject" : "Suspend"} ${biz.name}?`} description="The owner will be notified with your reason. Their listings are hidden from the marketplace."
        footer={<><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button variant="destructive" disabled={!reason.trim()} loading={m.isPending} onClick={() => m.mutate(dlg!)}>Confirm</Button></>}>
        <Field label="Reason (required)" htmlFor="reason"><Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Dialog>
    </>
  );
}

export function AdminApplications() {
  const { data, isLoading } = useBusinesses("pending", "");
  return (
    <div>
      <PageHeader title="Business Applications" description="Verify new businesses before their products can be published." />
      {isLoading ? <Skeleton className="h-48 rounded-xl" /> : data?.length ? (
        <div className="space-y-4">{data.map((b) => (
          <Card key={b.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy font-display text-lg font-bold text-white">{b.logo_url ? <img src={b.logo_url} alt="" className="h-full w-full object-cover" /> : b.name[0]}</span>
                <div><p className="font-display text-lg font-semibold text-heading">{b.name}</p><p className="text-sm text-slate-500">{b.category} · applied {formatDate(b.created_at, true)} · plan <span className="uppercase">{b.plan}</span></p></div></div>
              <StatusAction biz={b} />
            </div>
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
              <div><p className="text-xs uppercase tracking-wide text-slate-400">Owner</p><p className="text-heading">{b.owner_name}</p><p className="text-slate-500">{b.owner_email}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-slate-400">Contact</p><p className="text-heading">{b.contact_number}</p><p className="text-slate-500">{b.email}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-slate-400">Supporting info</p><p className="text-heading">{b.supporting_info || "—"}</p></div>
              {b.description && <p className="text-slate-600 sm:col-span-3">{b.description}</p>}
            </div>
          </Card>
        ))}</div>
      ) : <Card><EmptyState icon={CheckCircle2} title="All caught up" description="There are no applications waiting for review." /></Card>}
    </div>
  );
}

export function AdminBusinesses() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const { data, isLoading } = useBusinesses(status, q);
  return (
    <div>
      <PageHeader title="Business Management" description="All registered businesses and their status." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: "", label: "All" }, { value: "approved", label: "Approved" }, { value: "pending", label: "Pending" }, { value: "suspended", label: "Suspended" }, { value: "rejected", label: "Rejected" }]} />
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search businesses" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Card>{isLoading ? <TableSkeleton /> : data?.length ? (
        <Table head={["Business", "Owner", "Plan", "Stores", "Registered", "Status", "Actions"]}>
          {data.map((b) => (
            <tr key={b.id}><Td><p className="font-medium text-heading">{b.name}</p><p className="text-xs text-slate-500">{b.category}</p></Td>
              <Td><p>{b.owner_name}</p><p className="text-xs text-slate-500">{b.owner_email}</p></Td><Td className="uppercase">{b.plan}</Td><Td className="num">{b.store_count}</Td>
              <Td className="whitespace-nowrap text-xs text-slate-500">{formatDate(b.created_at)}</Td><Td><StatusBadge status={b.status} />{b.status_reason && <p className="mt-1 max-w-[200px] truncate text-xs text-slate-500" title={b.status_reason}>{b.status_reason}</p>}</Td>
              <Td><StatusAction biz={b} /></Td></tr>
          ))}
        </Table>) : <EmptyState icon={Building2} title="No businesses found" />}</Card>
    </div>
  );
}

export function AdminStores() {
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["admin-stores", q], queryFn: () => get<Store[]>(identity("/admin/stores"), { q: q || undefined }), placeholderData: keepPreviousData });
  return (
    <div>
      <PageHeader title="Store Management" description="Every store location on the platform." actions={<div className="relative w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search name or city" value={q} onChange={(e) => setQ(e.target.value)} /></div>} />
      <Card>{isLoading ? <TableSkeleton /> : (
        <Table head={["Store", "Business", "City", "Address", "Fulfillment", "Status"]}>
          {data?.map((s) => <tr key={s.id}><Td className="font-medium text-heading">{s.name}</Td><Td>{s.business_name}<p className="text-xs text-slate-500">{s.business_category}</p></Td><Td>{s.city}</Td><Td className="max-w-[260px] truncate text-slate-600">{s.address}</Td>
            <Td><div className="flex gap-1">{s.offers_pickup && <Badge>Pickup</Badge>}{s.offers_delivery && <Badge tone="blue">Delivery</Badge>}</div></Td><Td><StatusBadge status={s.status} /></Td></tr>)}
        </Table>)}</Card>
    </div>
  );
}

function UsersTable({ role, title, description }: { role?: string; title: string; description: string }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [roleF, setRoleF] = useState(role ?? "");
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ["admin-users", roleF, q, page], queryFn: () => get<Paged<User>>(identity("/admin/users"), { role: roleF || undefined, q: q || undefined, page }), placeholderData: keepPreviousData });
  const m = useMutation({ mutationFn: ({ id, status }: { id: number; status: string }) => post(identity(`/admin/users/${id}/status`), { status }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-users"] }); toast.success("Account status updated"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
        {!role && <Select className="w-44" value={roleF} onChange={(e) => { setRoleF(e.target.value); setPage(1); }}><option value="">All roles</option>{["admin", "owner", "employee", "customer"].map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</Select>}
      </div>
      <Card>{isLoading ? <TableSkeleton /> : data?.items.length ? (<>
        <Table head={["Name", "Email", "Role", "Joined", "Last login", "Status", ""]}>
          {data.items.map((u) => <tr key={u.id}><Td className="font-medium text-heading">{u.full_name}</Td><Td className="text-slate-600">{u.email}</Td><Td><Badge>{titleCase(u.role)}</Badge></Td>
            <Td className="text-xs text-slate-500">{formatDate(u.created_at)}</Td><Td className="text-xs text-slate-500">{timeAgo(u.last_login_at)}</Td><Td><StatusBadge status={u.status} /></Td>
            <Td>{u.role !== "admin" && (u.status === "active"
              ? <Button size="sm" variant="outline" onClick={() => m.mutate({ id: u.id, status: "suspended" })}>Suspend</Button>
              : <Button size="sm" variant="outline" onClick={() => m.mutate({ id: u.id, status: "active" })}>Activate</Button>)}</Td></tr>)}
        </Table><Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} /></>) : <EmptyState icon={Users} title="No accounts found" />}</Card>
    </div>
  );
}

export const AdminCustomers = () => <UsersTable role="customer" title="Customer Management" description="Customer accounts. Suspended customers cannot log in." />;
export const AdminAccounts = () => <UsersTable title="Account Management" description="Every account on the platform across all roles." />;

interface SubRow { id: number; business_id: number; business_name: string; status: string; plan: Plan; current_period_start: string; current_period_end: string }

export function AdminSubscriptions() {
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["admin-plans"], queryFn: () => get<Plan[]>(identity("/admin/plans")) });
  const subs = useQuery({ queryKey: ["admin-subs"], queryFn: () => get<SubRow[]>(identity("/admin/subscriptions")) });
  const [edit, setEdit] = useState<Plan | "new" | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const openEdit = (p: Plan | "new") => { setEdit(p); setF(p === "new" ? { code: "", name: "", monthly_price: "0", description: "", features: "", max_stores: "1", max_employees: "0" } : { name: p.name, monthly_price: p.monthly_price, description: p.description ?? "", features: p.features.join("\n"), max_stores: String(p.max_stores), max_employees: String(p.max_employees), is_active: String(p.is_active) }); };
  const save = useMutation({
    mutationFn: () => { const body = { ...f, monthly_price: Number(f.monthly_price), max_stores: Number(f.max_stores), max_employees: Number(f.max_employees), features: (f.features ?? "").split("\n").map((s) => s.trim()).filter(Boolean), ...(f.is_active !== undefined ? { is_active: f.is_active === "true" } : {}) };
      return edit === "new" ? post(identity("/admin/plans"), body) : patch(identity(`/admin/plans/${(edit as Plan).id}`), body); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-plans"] }); qc.invalidateQueries({ queryKey: ["plans"] }); setEdit(null); toast.success("Plan saved"); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const subStatus = useMutation({ mutationFn: ({ id, status }: { id: number; status: string }) => post(identity(`/admin/subscriptions/${id}/status`), { status }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-subs"] }); toast.success("Subscription updated"); } });
  return (
    <div>
      <PageHeader title="Subscription Management" description="Plans offered to businesses and each business's subscription. Billing is simulated." actions={<Button variant="accent" onClick={() => openEdit("new")}><Plus />New plan</Button>} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">{plans.data?.map((p) => (
        <Card key={p.id} className="p-5"><div className="flex items-start justify-between"><div><p className="font-display text-lg font-bold text-heading">{p.name}</p><p className="num text-sm text-slate-500">{formatPeso(p.monthly_price)}/mo · {p.max_stores} store(s) · {p.max_employees} staff</p></div><StatusBadge status={p.is_active ? "active" : "inactive"} /></div>
          <ul className="mt-3 space-y-1 text-sm text-slate-600">{p.features.map((x) => <li key={x}>• {x}</li>)}</ul><Button className="mt-4" size="sm" variant="outline" onClick={() => openEdit(p)}>Edit plan</Button></Card>
      ))}</div>
      <Card className="mt-6"><CardHeader><CardTitle>Business subscriptions</CardTitle></CardHeader>
        {subs.isLoading ? <TableSkeleton /> : <Table head={["Business", "Plan", "Period", "Status", "Change status"]}>
          {subs.data?.map((s) => <tr key={s.id}><Td className="font-medium text-heading">{s.business_name}</Td><Td>{s.plan.name}</Td><Td className="text-xs text-slate-500">{formatDate(s.current_period_start)} – {formatDate(s.current_period_end)}</Td><Td><StatusBadge status={s.status} /></Td>
            <Td><Select className="h-8 w-36 text-xs" value={s.status} onChange={(e) => subStatus.mutate({ id: s.id, status: e.target.value })}>{["trial", "active", "past_due", "cancelled"].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Td></tr>)}
        </Table>}</Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit === "new" ? "New plan" : "Edit plan"} wide footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save plan</Button></>}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {edit === "new" && <Field label="Code" htmlFor="p-code" hint="lowercase, e.g. enterprise"><Input id="p-code" value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>}
          <Field label="Name" htmlFor="p-name"><Input id="p-name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Monthly price (₱)" htmlFor="p-price"><Input id="p-price" type="number" min={0} value={f.monthly_price ?? ""} onChange={(e) => setF({ ...f, monthly_price: e.target.value })} /></Field>
          <Field label="Max stores" htmlFor="p-ms"><Input id="p-ms" type="number" min={1} value={f.max_stores ?? ""} onChange={(e) => setF({ ...f, max_stores: e.target.value })} /></Field>
          <Field label="Max employees" htmlFor="p-me"><Input id="p-me" type="number" min={0} value={f.max_employees ?? ""} onChange={(e) => setF({ ...f, max_employees: e.target.value })} /></Field>
          {edit !== "new" && <Field label="Status" htmlFor="p-act"><Select id="p-act" value={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.value })}><option value="true">Active</option><option value="false">Inactive</option></Select></Field>}
          <Field label="Description" htmlFor="p-d" className="sm:col-span-2"><Input id="p-d" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Features (one per line)" htmlFor="p-f" className="sm:col-span-2"><Textarea id="p-f" rows={5} value={f.features ?? ""} onChange={(e) => setF({ ...f, features: e.target.value })} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

interface BenchRow { mode: string; workers: number; median_ms: number; speedup: number; efficiency: number; throughput_queries_per_s: number; throughput_stores_per_s: number; results_match_sequential: boolean; hits: number; system_cpu_utilization_pct: number | null; db_ms_total: number; cpu_ms_total: number; stdev_ms: number }
interface BenchResult { id?: number; query: string; stores: number; repeats: number; listings_per_run: number; machine: { usable_cpus: number; total_memory_gb: number }; rows: BenchRow[] }

export function AdminAnalytics() {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ["admin-overview"], queryFn: () => get<Overview>(analytics("/analytics/admin/overview")) });
  const history = useQuery({ queryKey: ["benchmarks"], queryFn: () => get<{ id: number; results: BenchResult; created_at: string }[]>(catalog("/benchmarks"), { limit: 10 }) });
  const [cfg, setCfg] = useState({ query: "premium coffee", store_count: "32", workers: "2,4,8", repeats: "3" });
  const run = useMutation({
    mutationFn: () => post<BenchResult>(catalog("/benchmarks/search"), { query: cfg.query, store_count: Number(cfg.store_count) || null, workers: cfg.workers.split(",").map(Number).filter(Boolean), repeats: Number(cfg.repeats) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["benchmarks"] }); toast.success("Benchmark complete"); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const latest = run.data ?? history.data?.[0]?.results;
  return (
    <div>
      <PageHeader title="Platform Analytics" description="Marketplace activity and parallel-search performance measured on this deployment." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Daily orders · 30 days</CardTitle>{overview.data && <Badge><Cpu className="h-3 w-3" />{overview.data.computation.mode} · {overview.data.computation.rows} rows · {overview.data.computation.elapsed_ms} ms</Badge>}</CardHeader>
          <CardContent className="h-64">{overview.data && <ResponsiveContainer><BarChart data={overview.data.series}><CartesianGrid stroke="rgb(148 163 184 / 0.25)" vertical={false} /><XAxis dataKey="date" tickFormatter={(d) => new Date(d).getDate().toString()} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} width={30} /><Tooltip labelFormatter={(d) => formatDate(String(d))} contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} /><Bar dataKey="orders" fill="#3B82F6" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Order status (30 days)</CardTitle></CardHeader>
          <Table head={["Status", "Orders"]}>{overview.data?.status_breakdown.map((s) => <tr key={s.status}><Td><StatusBadge status={s.status} /></Td><Td className="num font-semibold">{s.count}</Td></tr>)}</Table></Card>
      </div>

      <Card className="mt-6">
        <CardHeader><div><CardTitle className="flex items-center gap-2"><Gauge className="h-4 w-4" />Parallel search benchmark</CardTitle><CardDescription>Runs the same multi-store search sequentially and with N worker processes on the benchmark dataset. All numbers are measured live.</CardDescription></div></CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <Field label="Query" htmlFor="b-q"><Input id="b-q" value={cfg.query} onChange={(e) => setCfg({ ...cfg, query: e.target.value })} /></Field>
            <Field label="Stores" htmlFor="b-s"><Input id="b-s" type="number" min={1} value={cfg.store_count} onChange={(e) => setCfg({ ...cfg, store_count: e.target.value })} /></Field>
            <Field label="Workers" htmlFor="b-w" hint="comma-separated"><Input id="b-w" value={cfg.workers} onChange={(e) => setCfg({ ...cfg, workers: e.target.value })} /></Field>
            <Field label="Repeats" htmlFor="b-r"><Input id="b-r" type="number" min={1} max={30} value={cfg.repeats} onChange={(e) => setCfg({ ...cfg, repeats: e.target.value })} /></Field>
            <div className="flex items-end"><Button className="w-full" loading={run.isPending} onClick={() => run.mutate()}>Run benchmark</Button></div>
          </div>
          {run.isPending && <p className="mt-3 text-sm text-slate-500">Running… this executes {Number(cfg.repeats) * (cfg.workers.split(",").length + 1)} full searches.</p>}
          {latest && <BenchmarkView r={latest} />}
        </CardContent>
      </Card>
      {!!history.data?.length && <Card className="mt-6"><CardHeader><CardTitle>Benchmark history</CardTitle></CardHeader>
        <Table head={["When", "Query", "Stores", "Listings", "Sequential", "Best parallel", "Best speedup"]}>
          {history.data.map((h) => { const best = h.results.rows.slice(1).reduce((a, b) => (b.speedup > (a?.speedup ?? 0) ? b : a), h.results.rows[1]); return (
            <tr key={h.id}><Td className="text-xs text-slate-500">{formatDate(h.created_at, true)}</Td><Td>{h.results.query}</Td><Td className="num">{h.results.stores}</Td><Td className="num">{formatNumber(h.results.listings_per_run)}</Td>
              <Td className="num">{h.results.rows[0]?.median_ms.toFixed(0)} ms</Td><Td className="num">{best ? `${best.median_ms.toFixed(0)} ms (${best.workers}w)` : "—"}</Td><Td className="num font-semibold">{best ? `${best.speedup.toFixed(2)}×` : "—"}</Td></tr>); })}
        </Table></Card>}
    </div>
  );
}

function BenchmarkView({ r }: { r: BenchResult }) {
  return (
    <div className="mt-6 space-y-4">
      <p className="text-sm text-slate-600">Query <b>“{r.query}”</b> over <b className="num">{r.stores}</b> stores ({formatNumber(r.listings_per_run)} listings), median of {r.repeats} runs · machine: <b>{r.machine.usable_cpus}</b> usable CPU core(s).
        {r.rows.some((x) => x.workers > r.machine.usable_cpus) && <span className="text-amber-700"> Worker counts above the core count can't add speedup; efficiency drops as expected.</span>}</p>
      <Table head={["Mode", "Workers", "Median", "σ", "Speedup", "Efficiency", "Queries/s", "CPU %", "Same results"]}>
        {r.rows.map((x) => <tr key={`${x.mode}${x.workers}`}><Td>{titleCase(x.mode)}</Td><Td className="num">{x.workers}</Td><Td className="num font-semibold">{x.median_ms.toFixed(1)} ms</Td><Td className="num text-slate-500">{x.stdev_ms.toFixed(1)}</Td>
          <Td className="num font-semibold text-emerald-700">{x.speedup.toFixed(2)}×</Td><Td className="num">{(x.efficiency * 100).toFixed(0)}%</Td><Td className="num">{x.throughput_queries_per_s.toFixed(2)}</Td><Td className="num">{x.system_cpu_utilization_pct ?? "—"}</Td>
          <Td>{x.results_match_sequential ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}</Td></tr>)}
      </Table>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="h-64"><ResponsiveContainer><BarChart data={r.rows.map((x) => ({ name: x.mode === "sequential" ? "Seq" : `${x.workers}w`, ms: x.median_ms }))}><CartesianGrid stroke="rgb(148 163 184 / 0.25)" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} unit=" ms" width={70} /><Tooltip contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} /><Bar dataKey="ms" name="Median time" fill="#3B82F6" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        <div className="h-64"><ResponsiveContainer><LineChart data={r.rows.map((x) => ({ workers: x.workers, speedup: x.speedup, ideal: Math.min(x.workers, r.machine.usable_cpus) }))}><CartesianGrid stroke="rgb(148 163 184 / 0.25)" /><XAxis dataKey="workers" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 11 }} width={30} /><Tooltip contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 12 }} /><Line dataKey="speedup" name="Measured speedup" stroke="#10B981" strokeWidth={2} /><Line dataKey="ideal" name="Hardware limit" stroke="#94A3B8" strokeDasharray="4 4" /></LineChart></ResponsiveContainer></div>
      </div>
    </div>
  );
}

interface Revenue { note: string; monthly: { month: string; revenue: number; invoices: number }[]; by_plan: { plan: string; revenue: number; invoices: number }[]; mrr_by_plan: { plan: string; name: string; subscribers: number; mrr: number }[]; recent_invoices: { id: number; business: string; plan: string; amount: number; status: string; issued_at: string }[] }

export function AdminRevenue() {
  const { data, isLoading } = useQuery({ queryKey: ["admin-revenue"], queryFn: () => get<Revenue>(identity("/admin/revenue")) });
  const mrr = data?.mrr_by_plan.reduce((s, p) => s + p.mrr, 0) ?? 0;
  return (
    <div>
      <PageHeader title="Revenue Reports" description={data?.note ?? "Subscription revenue (simulated billing)."} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Monthly recurring revenue" value={formatPeso(mrr)} icon={Wallet} loading={isLoading} />
        <StatCard label="Revenue (6 months)" value={formatPeso(data?.monthly.reduce((s, m) => s + m.revenue, 0) ?? 0)} icon={FileText} loading={isLoading} />
        <StatCard label="Paying businesses" value={formatNumber(data?.mrr_by_plan.reduce((s, p) => s + p.subscribers, 0))} icon={Building2} loading={isLoading} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader><CardTitle>Monthly subscription revenue</CardTitle></CardHeader>
          <CardContent className="h-72">{data && <ResponsiveContainer><BarChart data={data.monthly}><CartesianGrid stroke="rgb(148 163 184 / 0.25)" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} /><YAxis tickFormatter={(v) => `₱${v}`} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} width={60} /><Tooltip formatter={(v: number) => formatPeso(v)} contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} /><Bar dataKey="revenue" fill="#10B981" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>}</CardContent></Card>
        <Card><CardHeader><CardTitle>MRR by plan</CardTitle></CardHeader>
          <Table head={["Plan", "Subs", "MRR"]}>{data?.mrr_by_plan.map((p) => <tr key={p.plan}><Td className="font-medium text-heading">{p.name}</Td><Td className="num">{p.subscribers}</Td><Td className="num font-semibold">{formatPeso(p.mrr)}</Td></tr>)}</Table></Card>
      </div>
      <Card className="mt-6"><CardHeader><CardTitle>Recent invoices</CardTitle><Badge>Simulated</Badge></CardHeader>
        <Table head={["Issued", "Business", "Plan", "Amount", "Status"]}>{data?.recent_invoices.map((i) => <tr key={i.id}><Td className="text-xs text-slate-500">{formatDate(i.issued_at)}</Td><Td className="font-medium text-heading">{i.business}</Td><Td className="uppercase">{i.plan}</Td><Td className="num font-semibold">{formatPeso(i.amount)}</Td><Td><StatusBadge status={i.status} /></Td></tr>)}</Table></Card>
    </div>
  );
}

export function AdminActivity() {
  const [q, setQ] = useState("");
  const [service, setService] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ["audit", q, service, page], queryFn: () => get<Paged<{ id: number; service: string; actor: string; actor_role: string | null; action: string; entity_type: string | null; entity_id: string | null; details: Record<string, unknown> | null; ip_address: string | null; created_at: string }>>(identity("/admin/audit-logs"), { q: q || undefined, service: service || undefined, page }), placeholderData: keepPreviousData });
  return (
    <div>
      <PageHeader title="Activity Logs" description="Audit trail of security-relevant actions across all services." />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Filter by action, e.g. login" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
        <Select className="w-44" value={service} onChange={(e) => { setService(e.target.value); setPage(1); }}><option value="">All services</option>{["identity", "catalog", "inventory", "orders"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
      </div>
      <Card>{isLoading ? <TableSkeleton /> : data?.items.length ? (<>
        <Table head={["When", "Service", "Actor", "Action", "Entity", "Details", "IP"]}>
          {data.items.map((l) => <tr key={l.id}><Td className="whitespace-nowrap text-xs text-slate-500">{formatDate(l.created_at, true)}</Td><Td><Badge>{l.service}</Badge></Td><Td>{l.actor}<p className="text-xs text-slate-500">{l.actor_role}</p></Td>
            <Td className="font-mono text-xs">{l.action.includes("failed") ? <span className="inline-flex items-center gap-1 text-red-600"><ShieldAlert className="h-3 w-3" />{l.action}</span> : l.action}</Td><Td className="text-xs text-slate-500">{l.entity_type ? `${l.entity_type} #${l.entity_id}` : "—"}</Td>
            <Td className="max-w-[260px] truncate font-mono text-[11px] text-slate-500" title={JSON.stringify(l.details)}>{l.details ? JSON.stringify(l.details) : ""}</Td><Td className="text-xs text-slate-500">{l.ip_address}</Td></tr>)}
        </Table><Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} /></>) : <EmptyState icon={FileText} title="No log entries" />}</Card>
    </div>
  );
}

export function AdminSettings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-settings"], queryFn: () => get<Record<string, Record<string, unknown>>>(identity("/admin/settings")) });
  const msgs = useQuery({ queryKey: ["admin-messages"], queryFn: () => get<{ id: number; name: string; email: string; subject: string; message: string; created_at: string }[]>(identity("/admin/messages")) });
  const [edits, setEdits] = useState<Record<string, Record<string, unknown>>>({});
  const save = useMutation({ mutationFn: (key: string) => put(identity(`/admin/settings/${key}`), edits[key]), onSuccess: (_, key) => { qc.invalidateQueries({ queryKey: ["admin-settings"] }); setEdits({ ...edits, [key]: {} }); toast.success("Settings saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="space-y-6">
      <PageHeader title="System Settings" description="Platform-wide configuration. Changes are audit-logged." />
      {data && Object.entries(data).map(([group, values]) => (
        <Card key={group}><CardHeader><CardTitle>{titleCase(group)}</CardTitle><Button size="sm" disabled={!Object.keys(edits[group] ?? {}).length} loading={save.isPending && save.variables === group} onClick={() => save.mutate(group)}>Save</Button></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Object.entries(values).map(([k, v]) => {
              const cur = edits[group]?.[k] ?? v;
              const set = (val: unknown) => setEdits({ ...edits, [group]: { ...(edits[group] ?? {}), [k]: val } });
              return <Field key={k} label={titleCase(k)} htmlFor={`${group}-${k}`}>
                {typeof v === "boolean" ? <Select id={`${group}-${k}`} value={String(cur)} onChange={(e) => set(e.target.value === "true")}><option value="false">Off</option><option value="true">On</option></Select>
                  : <Input id={`${group}-${k}`} type={typeof v === "number" ? "number" : "text"} value={String(cur)} onChange={(e) => set(typeof v === "number" ? Number(e.target.value) : e.target.value)} />}
              </Field>;
            })}
          </CardContent></Card>
      ))}
      <AccessibilitySettings />
      <Card><CardHeader><CardTitle>Contact messages</CardTitle></CardHeader>
        {msgs.data?.length ? <div className="divide-y divide-slate-100">{msgs.data.map((m) => <div key={m.id} className="px-5 py-4"><p className="font-medium text-heading">{m.subject}</p><p className="text-xs text-slate-500">{m.name} · {m.email} · {timeAgo(m.created_at)}</p><p className="mt-1 text-sm text-slate-600">{m.message}</p></div>)}</div> : <EmptyState title="No messages yet" />}</Card>
    </div>
  );
}
