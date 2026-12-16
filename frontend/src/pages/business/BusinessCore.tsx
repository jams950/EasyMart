import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Archive, ArchiveRestore, Boxes, ClipboardList, Edit, FileUp, ImagePlus, Minus, Package, Phone, Plus, RefreshCw, Search, ShoppingBag, Store as StoreIcon, TrendingUp, Upload, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { analytics, api, catalog, errorMessage, get, inventory, orders, patch, post } from "@/services/api";
import type { InventoryItem, Listing, Order, Paged } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveStore } from "@/hooks/useActiveStore";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatCard, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { ProductImage } from "@/components/ProductImage";
import { useCategories } from "@/components/marketplace";
import { OrderTimeline } from "@/pages/customer/CustomerPages";
import { cn, formatDate, formatNumber, formatPeso, timeAgo, titleCase } from "@/utils/format";
import { paymentLabel } from "@/utils/format";
import { productTitle } from "@/utils/format";

export function useBase() { const { me } = useAuth(); return me?.user.role === "employee" ? "/staff" : me?.user.role === "admin" ? "/admin" : "/business"; }
export function useIsOwner() { const { me } = useAuth(); return me?.user.role === "owner"; }

export function StoreSwitcher() {
  const { stores, storeId, setStoreId } = useActiveStore();
  if (stores.length <= 1) return stores[0] ? <span className="hidden items-center gap-2 text-sm text-slate-600 sm:flex"><StoreIcon className="h-4 w-4" />{stores[0].name}</span> : null;
  return (
    <Select className="h-9 w-auto max-w-[260px]" value={storeId ?? ""} onChange={(e) => setStoreId(Number(e.target.value))} aria-label="Active store">
      {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </Select>
  );
}

export function PendingBanner() {
  const { me } = useAuth();
  if (!me?.business_status || me.business_status === "approved") return null;
  const msg = { pending: "Your business application is under review. You can set up products now; they'll be visible in the marketplace once approved.", rejected: "Your business application was not approved. Check your notifications for details or contact support.", suspended: "Your business is suspended. Your listings are hidden from the marketplace." }[me.business_status];
  return <div className={cn("flex items-center gap-2 border-b px-6 py-2.5 text-sm", me.business_status === "pending" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-800")}><AlertTriangle className="h-4 w-4 shrink-0" />{msg}</div>;
}

function NeedStore({ children }: { children: (storeId: number) => React.ReactNode }) {
  const { storeId, isLoading } = useActiveStore();
  if (isLoading) return <Skeleton className="h-64 rounded-xl" />;
  if (!storeId) return <Card><EmptyState icon={StoreIcon} title="No store yet" description="Add a store in Store Profile to get started." /></Card>;
  return <>{children(storeId)}</>;
}

// ------------------------------------------------------------------ Overview
export function BusinessOverview() {
  const { me } = useAuth();
  const base = useBase();
  const { storeId } = useActiveStore();
  const kpi = useQuery({ queryKey: ["biz-overview"], queryFn: () => get<{ today: Record<string, number>; last_7_days: Record<string, number>; series: { date: string; revenue: number; orders: number }[] }>(analytics("/analytics/business/overview")) });
  const ords = useQuery({ queryKey: ["orders", "manage", "open"], queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { status: "pending,confirmed,preparing,ready_for_pickup,out_for_delivery", page_size: 6 }) });
  const low = useQuery({ queryKey: ["inventory", storeId, "low"], enabled: !!storeId, queryFn: () => get<InventoryItem[]>(inventory("/inventory"), { store_id: storeId, low_only: true }) });
  return (
    <div>
      <PageHeader eyebrow={me?.business_name ?? ""} title={`Good day, ${me!.user.full_name.split(" ")[0]}`} description="Today's activity across your store." actions={useIsOwner() ? <Button variant="accent" asChild><Link to="/business/products/new"><Plus />Add product</Link></Button> : undefined} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Revenue today" value={formatPeso(kpi.data?.today.revenue ?? 0)} icon={Wallet} loading={kpi.isLoading} hint="completed orders" />
        <StatCard label="Orders today" value={kpi.data?.today.orders ?? 0} icon={ShoppingBag} loading={kpi.isLoading} />
        <StatCard label="Open orders" value={ords.data?.total ?? 0} icon={ClipboardList} loading={ords.isLoading} hint="need action" />
        <StatCard label="Low-stock items" value={low.data?.length ?? 0} icon={AlertTriangle} loading={low.isLoading} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><div><CardTitle>Last 7 days</CardTitle><p className="num text-sm text-slate-500">{formatPeso(kpi.data?.last_7_days.revenue ?? 0)} revenue · {kpi.data?.last_7_days.orders ?? 0} orders</p></div></CardHeader>
          <CardContent className="h-64">{kpi.isLoading ? <Skeleton className="h-full w-full rounded-lg" /> : kpi.error ? <ErrorState message={errorMessage(kpi.error)} /> : kpi.data?.series.some((d) => d.revenue > 0 || d.orders > 0) ? <RevenueChart data={kpi.data.series} /> : <EmptyState icon={TrendingUp} title="No sales in the last 7 days" description="Completed orders will chart here." />}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Low stock</CardTitle><Button variant="link" size="sm" asChild><Link to={`${base}/inventory`}>Inventory</Link></Button></CardHeader>
          {low.isLoading ? <TableSkeleton rows={3} /> : low.data?.length ? <div className="divide-y divide-slate-100">{low.data.slice(0, 6).map((i) => (
            <div key={i.id} className="flex items-center justify-between px-5 py-3 text-sm"><span className="mr-3 truncate text-heading">{i.product_name}</span><Badge tone={i.available_quantity === 0 ? "red" : "amber"} className="num">{i.available_quantity} left</Badge></div>
          ))}</div> : <EmptyState icon={Boxes} title="Stock levels look good" />}
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Orders needing attention</CardTitle><Button variant="link" size="sm" asChild><Link to={`${base}/orders`}>All orders</Link></Button></CardHeader>
        {ords.isLoading ? <TableSkeleton rows={3} /> : ords.data?.items.length ? <OrdersTable rows={ords.data.items} base={base} /> : <EmptyState icon={ClipboardList} title="No open orders" description="New orders appear here instantly." />}
      </Card>
    </div>
  );
}

export function RevenueChart({ data, height = "100%" }: { data: { date: string; revenue: number; orders?: number }[]; height?: number | string }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs><linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10B981" stopOpacity={0.25} /><stop offset="100%" stopColor="#10B981" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid stroke="rgb(148 163 184 / 0.25)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={(d) => new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric" })} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tickFormatter={(v) => `₱${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} width={48} />
        <Tooltip formatter={(v: number, k) => (k === "revenue" ? formatPeso(v) : v)} labelFormatter={(d) => formatDate(String(d))} contentStyle={{ background: "rgb(var(--c-card))", color: "rgb(var(--c-ink))", border: "1px solid rgb(var(--c-slate-200))", borderRadius: 10, fontSize: 12 }} />
        <Area type="monotone" dataKey="revenue" stroke="#10B981" strokeWidth={2} fill="url(#rev)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ------------------------------------------------------------------ Products
export function ProductsPage() {
  return <NeedStore>{(storeId) => <ProductsInner storeId={storeId} />}</NeedStore>;
}

function ProductsInner({ storeId }: { storeId: number }) {
  const owner = useIsOwner();
  const base = useBase();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [q, setQ] = useState("");
  const [archiving, setArchiving] = useState<Listing | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["listings", storeId, tab, q], queryFn: () => get<Listing[]>(catalog("/manage/listings"), { store_id: storeId, status: tab, q: q || undefined }) });
  const arch = useMutation({
    mutationFn: (l: Listing) => post(catalog(`/manage/listings/${l.listing_id}/archive`) + (l.status === "archived" ? "?restore=true" : "")),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["listings"] }); setArchiving(null); toast.success(tab === "active" ? "Product archived" : "Product restored"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <>
      <PageHeader title="Product Management" description={owner ? "Add, edit and archive the products this store sells." : "Products listed by your store (read-only)."}
        actions={owner && <><Button variant="outline" asChild><Link to="/business/products/import"><FileUp />Import CSV</Link></Button><Button variant="accent" asChild><Link to="/business/products/new"><Plus />Add product</Link></Button></>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} />
        <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search name or SKU" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton /> : data?.length ? (
          <Table head={["Product", "SKU", "Category", "Price", "Stock", "Updated", ""]}>
            {data.map((l) => (
              <tr key={l.listing_id} className="hover:bg-slate-50/60">
                <Td><div className="flex items-center gap-3"><div className="aspect-square h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-card"><ProductImage src={l.image_url} name={productTitle(l.name, l.brand)} compact /></div><div><p className="font-medium text-heading">{productTitle(l.name, l.brand)}</p><p className="text-xs text-slate-500">{l.unit}</p></div></div></Td>
                <Td className="font-mono text-xs text-slate-600">{l.sku}</Td><Td className="text-slate-600">{l.category}</Td>
                <Td className="num font-semibold">{formatPeso(l.price)}</Td>
                <Td><div className="flex items-center gap-2"><span className="num">{l.available_quantity}</span><StatusBadge status={l.stock_status} /></div></Td>
                <Td className="whitespace-nowrap text-xs text-slate-500">{timeAgo(l.inventory_updated_at)}</Td>
                <Td>{owner && <div className="flex justify-end gap-1">
                  <Button size="icon" variant="ghost" asChild aria-label="Edit"><Link to={`${base}/products/${l.listing_id}/edit`}><Edit /></Link></Button>
                  <Button size="icon" variant="ghost" onClick={() => setArchiving(l)} aria-label={l.status === "archived" ? "Restore" : "Archive"}>{l.status === "archived" ? <ArchiveRestore /> : <Archive />}</Button>
                </div>}</Td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState icon={Package} title={tab === "active" ? "No products yet" : "No archived products"} description={tab === "active" ? "Add your first product or import a CSV." : undefined} action={owner && tab === "active" ? <Button asChild><Link to="/business/products/new">Add product</Link></Button> : undefined} />}
      </Card>
      <ConfirmDialog open={!!archiving} onOpenChange={(o) => !o && setArchiving(null)} title={archiving?.status === "archived" ? "Restore this product?" : "Archive this product?"}
        description={archiving?.status === "archived" ? "It will be visible in the marketplace again." : "It will be hidden from the marketplace. Stock and history are kept."}
        confirmLabel={archiving?.status === "archived" ? "Restore" : "Archive"} loading={arch.isPending} onConfirm={() => archiving && arch.mutate(archiving)} />
    </>
  );
}

export function ProductFormPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { storeId } = useActiveStore();
  const { data: cats } = useCategories();
  const editing = !!id;
  const existing = useQuery({ queryKey: ["listing-manage", id], enabled: editing, queryFn: () => get<Listing>(catalog(`/manage/listings/${id}`)) });
  const [f, setF] = useState<Record<string, string>>({});
  const [image, setImage] = useState<File | null>(null);
  const v = (k: string, fallback = "") => f[k] ?? (existing.data ? String((existing.data as unknown as Record<string, unknown>)[k] ?? "") : fallback);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: async () => {
      let listing: Listing;
      if (editing) {
        const body: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(f)) body[k] = k === "category_id" || k === "low_stock_threshold" ? Number(val) : val;
        listing = await patch<Listing>(catalog(`/manage/listings/${id}`), body);
      } else {
        listing = await post<Listing>(catalog("/manage/listings"), {
          store_id: storeId, sku: v("sku"), price: v("price"), description: v("description") || null,
          initial_stock: Number(v("initial_stock", "0")), low_stock_threshold: Number(v("low_stock_threshold", "5")),
          product: { name: v("name"), brand: v("brand") || null, unit: v("unit") || null, barcode: v("barcode") || null, category_id: Number(v("category_id")) },
        });
      }
      if (image) { const fd = new FormData(); fd.append("file", image); listing = (await api.post<Listing>(catalog(`/manage/listings/${listing.listing_id}/image`), fd)).data; }
      return listing;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["listings"] }); toast.success(editing ? "Product updated" : "Product created and stock initialized"); nav("/business/products"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (editing && existing.isLoading) return <Skeleton className="h-96 rounded-xl" />;
  return (
    <div className="max-w-3xl">
      <Link to="/business/products" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Products</Link>
      <PageHeader title={editing ? "Edit Product" : "Add Product"} description={editing ? "Changes apply to this store's listing only." : "Products are matched to a standardized record so customers can compare prices across stores."} />
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-6">
        <Card><CardHeader><CardTitle>Product information</CardTitle></CardHeader><CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Product name" htmlFor="name" className="sm:col-span-2"><Input id="name" required minLength={2} value={v("name")} onChange={set("name")} placeholder="e.g. Jasmine Rice" /></Field>
          <Field label="Brand" htmlFor="brand"><Input id="brand" value={v("brand")} onChange={set("brand")} /></Field>
          <Field label="Size / unit" htmlFor="unit"><Input id="unit" value={v("unit")} onChange={set("unit")} placeholder="e.g. 5 kg, 1.5 L" /></Field>
          <Field label="Category" htmlFor="cat"><Select id="cat" required value={v("category_id")} onChange={set("category_id")}><option value="">Choose…</option>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          {!editing && <Field label="Barcode (optional)" htmlFor="bc" hint="8–14 digits"><Input id="bc" pattern="\d{8,14}" value={v("barcode")} onChange={set("barcode")} /></Field>}
          <Field label="Description" htmlFor="desc" className="sm:col-span-2"><Textarea id="desc" rows={3} value={v("description")} onChange={set("description")} /></Field>
          <Field label="Product image" htmlFor="img" hint="PNG, JPG or WebP up to 2 MB" className="sm:col-span-2">
            <div className="flex items-center gap-4">
              <div className="aspect-square h-20 w-20 overflow-hidden rounded-xl border border-slate-200 bg-card"><ProductImage src={image ? URL.createObjectURL(image) : existing.data?.image_url} name={existing.data ? productTitle(existing.data.name, existing.data.brand) : "Product photo preview"} compact /></div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-heading hover:bg-slate-50"><ImagePlus className="h-4 w-4" />Choose image<input id="img" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setImage(e.target.files?.[0] ?? null)} /></label>
            </div>
          </Field>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Pricing & inventory</CardTitle></CardHeader><CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="SKU" htmlFor="sku" hint="Unique within this store"><Input id="sku" required pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,63}" value={v("sku")} onChange={set("sku")} /></Field>
          <Field label="Price (₱)" htmlFor="price"><Input id="price" type="number" min={0} step="0.01" required value={v("price")} onChange={set("price")} /></Field>
          {!editing && <Field label="Opening stock" htmlFor="stock"><Input id="stock" type="number" min={0} required value={v("initial_stock", "0")} onChange={set("initial_stock")} /></Field>}
          <Field label="Low-stock alert at" htmlFor="low"><Input id="low" type="number" min={0} value={v("low_stock_threshold", "5")} onChange={set("low_stock_threshold")} /></Field>
          {editing && <p className="text-sm text-slate-500 sm:col-span-2">To change stock levels use <Link className="font-medium text-emerald-700" to="/business/inventory">Inventory Management</Link>, so every change is recorded in the movement history.</p>}
        </CardContent></Card>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => nav(-1)}>Cancel</Button><Button type="submit" loading={save.isPending}>{editing ? "Save changes" : "Create product"}</Button></div>
      </form>
    </div>
  );
}

export function ImportPage() {
  const { storeId } = useActiveStore();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ rows: number; valid: number; created: number; dry_run: boolean; errors: { row: number; errors: string[] }[]; validation: { mode: string; workers: number; elapsed_ms: number } } | null>(null);
  const m = useMutation({
    mutationFn: async (dry: boolean) => { const fd = new FormData(); fd.append("store_id", String(storeId)); fd.append("file", file!); fd.append("dry_run", String(dry)); return (await api.post(catalog("/manage/import"), fd)).data; },
    onSuccess: (r) => { setResult(r); if (!r.dry_run) { qc.invalidateQueries({ queryKey: ["listings"] }); toast.success(`${r.created} products imported`); } },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const sample = "name,brand,unit,category,sku,price,stock,barcode,description\nJasmine Rice,Dinorado,5 kg,Rice & Grains,RICE-5KG,365,40,,Premium jasmine rice\nCorned Beef,Argentina,260 g,Canned Goods,CB-260,62,80,,";
  return (
    <div className="max-w-3xl">
      <Link to="/business/products" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Products</Link>
      <PageHeader title="Import Products" description="Upload a CSV to add many products at once. Rows are validated in parallel worker processes for large files." />
      <Card><CardContent className="space-y-4">
        <p className="text-sm text-slate-600">Required columns: <code className="rounded bg-slate-100 px-1">name, category, sku, price, stock</code>. Optional: <code className="rounded bg-slate-100 px-1">brand, unit, barcode, description</code>.</p>
        <Button variant="link" className="h-auto" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([sample], { type: "text/csv" })); a.download = "stocksync-import-template.csv"; a.click(); }}>Download template</Button>
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 p-8 text-center hover:border-emerald-400">
          <Upload className="h-6 w-6 text-slate-400" /><span className="mt-2 text-sm font-medium text-heading">{file ? file.name : "Choose a CSV file"}</span><span className="text-xs text-slate-500">UTF-8, up to 5,000 rows</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
        </label>
        <div className="flex gap-2"><Button variant="outline" disabled={!file} loading={m.isPending && m.variables === true} onClick={() => m.mutate(true)}>Validate only</Button><Button disabled={!file} loading={m.isPending && m.variables === false} onClick={() => m.mutate(false)}>Import</Button></div>
      </CardContent></Card>
      {result && (
        <Card className="mt-6"><CardHeader><CardTitle>{result.dry_run ? "Validation result" : "Import result"}</CardTitle><Badge>{result.validation.mode} · {result.validation.workers} worker(s) · {result.validation.elapsed_ms} ms</Badge></CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-4 text-center"><div><p className="num text-2xl font-bold text-heading">{result.rows}</p><p className="text-xs text-slate-500">rows</p></div><div><p className="num text-2xl font-bold text-emerald-600">{result.valid}</p><p className="text-xs text-slate-500">valid</p></div><div><p className="num text-2xl font-bold text-heading">{result.created}</p><p className="text-xs text-slate-500">created</p></div></div>
            {result.errors.length > 0 && <div className="mt-4 max-h-64 overflow-y-auto rounded-lg border border-red-100 bg-red-50/50 p-3 text-sm">{result.errors.map((e) => <p key={e.row} className="text-red-700"><b>Row {e.row}:</b> {e.errors.join("; ")}</p>)}</div>}
          </CardContent></Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Inventory
export function InventoryPage() {
  return <NeedStore>{(storeId) => <InventoryInner storeId={storeId} />}</NeedStore>;
}

function InventoryInner({ storeId }: { storeId: number }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [low, setLow] = useState(false);
  const [adj, setAdj] = useState<{ item: InventoryItem; type: "stock_in" | "stock_out" | "adjustment" } | null>(null);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ["inventory", storeId, q, low], queryFn: () => get<InventoryItem[]>(inventory("/inventory"), { store_id: storeId, q: q || undefined, low_only: low }) });
  const m = useMutation({
    mutationFn: () => post<InventoryItem>(inventory(`/inventory/${adj!.item.id}/adjust`), { movement_type: adj!.type, quantity: Number(qty), reason: reason || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["inventory"] }); toast.success("Inventory updated"); setAdj(null); setQty(""); setReason(""); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const qtyNum = qty === "" ? null : Number(qty);
  const cur = adj?.item.available_quantity ?? 0;
  const after = qtyNum == null || !Number.isFinite(qtyNum) ? null : adj?.type === "stock_in" ? cur + qtyNum : adj?.type === "stock_out" ? cur - qtyNum : qtyNum;
  const qtyError = qtyNum == null ? null : !Number.isInteger(qtyNum) || qtyNum < 0 ? "Enter a whole number." : adj?.type !== "adjustment" && qtyNum === 0 ? "Enter at least 1." : after != null && after < 0 ? `Only ${cur} available.` : null;
  const closeAdj = () => { setAdj(null); setQty(""); setReason(""); };
  const totals = data?.reduce((a, i) => ({ avail: a.avail + i.available_quantity, res: a.res + i.reserved_quantity }), { avail: 0, res: 0 });
  return (
    <div>
      <PageHeader title="Inventory Management" description="Available stock can be sold; reserved stock is held for orders in progress." actions={<Button variant="outline" onClick={() => refetch()} loading={isFetching}><RefreshCw />Refresh</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="SKUs" value={formatNumber(data?.length)} icon={Package} loading={isLoading} />
        <StatCard label="Units available" value={formatNumber(totals?.avail)} icon={Boxes} loading={isLoading} />
        <StatCard label="Units reserved" value={formatNumber(totals?.res)} icon={ClipboardList} loading={isLoading} hint="held for open orders" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search product or SKU" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={low} onChange={(e) => setLow(e.target.checked)} />Low stock only</label>
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton /> : data?.length ? (
          <Table head={["Product", "SKU", "Available", "Reserved", "On hand", "Alert at", "Updated", "Actions"]}>
            {data.map((i) => (
              <tr key={i.id} className={cn("hover:bg-slate-50/60", i.is_low_stock && "bg-amber-50/30")}>
                <Td className="font-medium text-heading">{i.product_name}{i.is_low_stock && <Badge tone={i.available_quantity === 0 ? "red" : "amber"} className="ml-2">{i.available_quantity === 0 ? "Out" : "Low"}</Badge>}</Td>
                <Td className="font-mono text-xs text-slate-600">{i.sku}</Td>
                <Td className="num font-semibold">{i.available_quantity}</Td><Td className="num text-blue-700">{i.reserved_quantity}</Td><Td className="num text-slate-600">{i.on_hand}</Td>
                <Td className="num text-slate-500">{i.low_stock_threshold}</Td><Td className="whitespace-nowrap text-xs text-slate-500">{timeAgo(i.updated_at)}</Td>
                <Td><div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setAdj({ item: i, type: "stock_in" })}><Plus />In</Button>
                  <Button size="sm" variant="outline" onClick={() => setAdj({ item: i, type: "stock_out" })}><Minus />Out</Button>
                  <Button size="sm" variant="ghost" onClick={() => setAdj({ item: i, type: "adjustment" })}>Count</Button>
                </div></Td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState icon={Boxes} title="No inventory records" description="Inventory is created automatically when you add products." />}
      </Card>
      <Dialog open={!!adj} onOpenChange={(o) => !o && closeAdj()} title={adj ? { stock_in: "Stock in", stock_out: "Stock out", adjustment: "Inventory count adjustment" }[adj.type] : ""}
        description={adj ? `${adj.item.product_name} · currently ${adj.item.available_quantity} available` : ""}
        footer={<><Button variant="outline" onClick={closeAdj}>Cancel</Button><Button loading={m.isPending} disabled={qty === "" || !!qtyError} onClick={() => m.mutate()}>Save</Button></>}>
        <div className="space-y-4">
          <Field label={adj?.type === "adjustment" ? "Counted available quantity" : "Quantity"} htmlFor="adj-q"><Input id="adj-q" type="number" min={0} step={1} max={adj?.type === "stock_out" ? cur : undefined} autoFocus value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={!!qtyError} /></Field>
          {qtyError ? <p className="-mt-2 text-sm text-red-600">{qtyError}</p> : after != null && (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="text-slate-500">Available after save</span><span className="num font-semibold text-heading">{cur} → {after}</span></div>
          )}
          <Field label="Reason" htmlFor="adj-r"><Input id="adj-r" placeholder={adj?.type === "stock_in" ? "e.g. Supplier delivery" : adj?.type === "stock_out" ? "e.g. Damaged / expired" : "e.g. Monthly cycle count"} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

export function MovementsPage() {
  return <NeedStore>{(storeId) => <MovementsInner storeId={storeId} />}</NeedStore>;
}

function MovementsInner({ storeId }: { storeId: number }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["movements", storeId, page, type], queryFn: () => get<Paged<{ id: number; product_name: string; sku: string; movement_type: string; quantity: number; available_after: number; reserved_after: number; reason: string | null; reference: string | null; created_at: string }>>(inventory("/inventory/movements"), { store_id: storeId, page, movement_type: type || undefined }) });
  const tone = (t: string) => ({ stock_in: "green", stock_out: "red", sale: "navy", reservation: "blue", release: "gray", expired: "gray", adjustment: "amber" } as const)[t] ?? "gray";
  return (
    <div>
      <PageHeader title="Stock Movement History" description="Every change to stock is recorded: deliveries, adjustments, reservations, releases and sales." actions={
        <Select className="w-48" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} aria-label="Movement type"><option value="">All movement types</option>{["stock_in", "stock_out", "adjustment", "reservation", "release", "sale", "expired"].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select>} />
      <Card>
        {isLoading ? <TableSkeleton /> : data?.items.length ? (<>
          <Table head={["When", "Product", "Type", "Change", "Available after", "Reserved after", "Reason / reference"]}>
            {data.items.map((m) => (
              <tr key={m.id}><Td className="whitespace-nowrap text-xs text-slate-500">{formatDate(m.created_at, true)}</Td><Td className="font-medium text-heading">{m.product_name}</Td>
                <Td><Badge tone={tone(m.movement_type)}>{titleCase(m.movement_type)}</Badge></Td>
                <Td className={cn("num font-semibold", m.quantity > 0 ? "text-emerald-600" : m.quantity < 0 ? "text-red-600" : "text-slate-500")}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Td>
                <Td className="num">{m.available_after}</Td><Td className="num text-slate-500">{m.reserved_after}</Td>
                <Td className="text-xs text-slate-500">{m.reason}{m.reference && <span className="ml-1 font-mono">{m.reference}</span>}</Td></tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} /></>
        ) : <EmptyState icon={TrendingUp} title="No movements yet" />}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Orders
export function OrdersTable({ rows, base, showStore }: { rows: Order[]; base: string; showStore?: boolean }) {
  return (
    <>
      {/* phones: one tappable card per order */}
      <div className="divide-y divide-slate-100 sm:hidden">
        {rows.map((o) => (
          <Link key={o.id} to={`${base}/orders/${o.id}`} className="block px-4 py-3 active:bg-slate-50">
            <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold text-heading">{o.order_number}</span><StatusBadge status={o.status} /></div>
            <div className="mt-1 flex items-center justify-between gap-2 text-sm"><span className="truncate text-ink">{o.customer_name}{showStore && <span className="text-slate-500"> · {o.store_name}</span>}</span><span className="num font-semibold">{formatPeso(o.total)}</span></div>
            <p className="mt-0.5 text-xs text-slate-500">{o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"} · {o.item_count} item(s) · {timeAgo(o.created_at)}</p>
          </Link>
        ))}
      </div>
      <div className="hidden sm:block">
        <Table head={["Order", "Customer", ...(showStore ? ["Store"] : []), "Placed", "Type", "Items", "Total", "Status", ""]}>
          {rows.map((o) => (
            <tr key={o.id} className="hover:bg-slate-50/60">
              <Td className="font-medium text-heading">{o.order_number}</Td><Td>{o.customer_name}</Td>{showStore && <Td className="text-slate-600">{o.store_name}</Td>}
              <Td className="whitespace-nowrap text-xs text-slate-500">{timeAgo(o.created_at)}</Td>
              <Td><Badge>{o.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}</Badge></Td>
              <Td className="num">{o.item_count}</Td><Td className="num font-semibold">{formatPeso(o.total)}</Td><Td><StatusBadge status={o.status} /></Td>
              <Td><Button size="sm" variant="outline" asChild><Link to={`${base}/orders/${o.id}`}>Open</Link></Button></Td>
            </tr>
          ))}
        </Table>
      </div>
    </>
  );
}

export function OrdersPage() {
  const base = useBase();
  const { stores, storeId } = useActiveStore();
  const [tab, setTab] = useState("pending");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const statusParam = { pending: "pending", active: "confirmed,preparing,ready_for_pickup,out_for_delivery", completed: "completed", closed: "cancelled,rejected", all: "" }[tab];
  const { data, isLoading, error } = useQuery({ queryKey: ["orders", "manage", storeId, tab, q, page], queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { store_id: stores.length > 1 ? storeId : undefined, status: statusParam || undefined, q: q || undefined, page, page_size: 25 }) });
  // Counts for every tab come from one unfiltered-by-status query (same store + search).
  const counts = useQuery({ queryKey: ["orders", "manage", storeId, "counts", q], queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { store_id: stores.length > 1 ? storeId : undefined, q: q || undefined, page_size: 1 }) });
  const sc = counts.data?.status_counts;
  const n = (statuses: string) => sc ? statuses.split(",").reduce((a, k) => a + (sc[k] ?? 0), 0) : undefined;
  return (
    <div>
      <PageHeader title="Order Management" description="Accept, prepare and complete orders. New orders arrive in real time." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} items={[{ value: "pending", label: "New", count: n("pending") }, { value: "active", label: "In progress", count: n("confirmed,preparing,ready_for_pickup,out_for_delivery") }, { value: "completed", label: "Completed", count: n("completed") }, { value: "closed", label: "Cancelled / Rejected", count: n("cancelled,rejected") }, { value: "all", label: "All", count: counts.data?.total }]} />
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Order # or customer" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton /> : data?.items.length ? <><OrdersTable rows={data.items} base={base} /><Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} /></> : <EmptyState icon={ClipboardList} title={q ? "No orders match your search" : tab === "pending" ? "No new orders" : "No orders in this view"} description={tab === "pending" && !q ? "New orders appear here in real time." : undefined} />}
      </Card>
    </div>
  );
}

const ACTIONS: Record<string, { label: string; variant: "default" | "accent" | "outline" | "destructive" }> = {
  confirmed: { label: "Accept order", variant: "accent" }, preparing: { label: "Start preparing", variant: "default" },
  ready_for_pickup: { label: "Mark ready for pickup", variant: "accent" }, out_for_delivery: { label: "Mark out for delivery", variant: "accent" },
  completed: { label: "Complete order", variant: "accent" }, rejected: { label: "Reject", variant: "destructive" }, cancelled: { label: "Cancel order", variant: "outline" },
};

export function StaffOrderDetail() {
  const { me } = useAuth();
  const { id } = useParams();
  const base = useBase();
  const qc = useQueryClient();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const { data: o, isLoading, error } = useQuery({ queryKey: ["order", id], queryFn: () => get<Order>(orders(`/orders/${id}`)) });
  const m = useMutation({
    mutationFn: (v: { status: string; note?: string }) => post<Order>(orders(`/manage/orders/${id}/status`), v),
    onSuccess: (r) => { qc.setQueryData(["order", id], r); qc.invalidateQueries({ queryKey: ["orders"] }); toast.success(`Order ${r.status_label.toLowerCase()}`); setReasonFor(null); setReason(""); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (error || !o) return <ErrorState message={errorMessage(error, "Order not found")} />;
  const isAdmin = me?.user.role === "admin";
  // Admins can only cancel (the server enforces this too); preparing and handing over is the store's job.
  const allowed = (o.allowed_transitions ?? []).filter((s) => !(s === "ready_for_pickup" && o.fulfillment_type !== "pickup") && !(s === "out_for_delivery" && o.fulfillment_type !== "delivery") && (!isAdmin || s === "cancelled"));
  return (
    <div>
      <Link to={`${base}/orders`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-heading"><ArrowLeft className="h-4 w-4" />Orders</Link>
      <PageHeader title={`Order ${o.order_number}`} description={<>{o.customer_name}{o.customer_phone && <> · <a href={`tel:${o.customer_phone}`} className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"><Phone className="h-3.5 w-3.5" />{o.customer_phone}</a></>} · placed {formatDate(o.created_at, true)}</>} actions={<StatusBadge status={o.status} />} />
      {allowed.length > 0 && (
        <Card className="mb-6 flex flex-wrap items-center gap-2 border-l-4 border-l-emerald-500 p-4">
          <span className="mr-2 text-sm font-semibold text-heading">Next step{o.fulfillment_type === "delivery" ? " · Delivery" : " · Pickup"}</span>
          {allowed.sort((a, b) => (ACTIONS[a]!.variant === "destructive" || a === "cancelled" ? 1 : 0) - (ACTIONS[b]!.variant === "destructive" || b === "cancelled" ? 1 : 0)).map((s) => (
            <Button key={s} variant={ACTIONS[s]!.variant} loading={m.isPending && m.variables?.status === s} onClick={() => (s === "rejected" || s === "cancelled" ? setReasonFor(s) : m.mutate({ status: s }))}>{ACTIONS[s]!.label}</Button>
          ))}
        </Card>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader><CardTitle>Items to prepare</CardTitle><Badge tone={o.reservation_status === "reserved" ? "blue" : "gray"}>Stock {o.reservation_status}</Badge></CardHeader>
          <Table head={["Product", "SKU", "Qty", "Price", "Total"]}>
            {o.items?.map((i) => <tr key={i.id}><Td className="font-medium text-heading">{i.product_name}</Td><Td className="font-mono text-xs">{i.sku}</Td><Td className="num font-semibold">{i.quantity}</Td><Td className="num">{formatPeso(i.unit_price)}</Td><Td className="num">{formatPeso(i.line_total)}</Td></tr>)}
          </Table>
          <div className="flex justify-end gap-8 border-t border-slate-100 px-5 py-4 text-sm"><span className="text-slate-500">Delivery fee <span className="num ml-1 text-ink">{formatPeso(o.delivery_fee)}</span></span><span className="font-display font-bold text-heading">Total <span className="num ml-1">{formatPeso(o.total)}</span></span></div>
        </Card>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>{o.fulfillment_type === "delivery" ? "Delivery details" : "Pickup"}</CardTitle></CardHeader><CardContent className="space-y-2 text-sm text-slate-600">
            {o.delivery_address && <p>{o.delivery_address}</p>}{o.notes && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">Customer note: {o.notes}</p>}
            <p>Payment: {paymentLabel(o.payment?.method)} · <StatusBadge status={o.payment?.status ?? "unpaid"} /></p>
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Timeline</CardTitle></CardHeader><CardContent><OrderTimeline order={o} /></CardContent></Card>
        </div>
      </div>
      <Dialog open={!!reasonFor} onOpenChange={(v) => !v && setReasonFor(null)} title={reasonFor === "rejected" ? "Reject order" : "Cancel order"} description="Reserved stock will be released and the customer notified."
        footer={<><Button variant="outline" onClick={() => setReasonFor(null)}>Back</Button><Button variant="destructive" loading={m.isPending} onClick={() => m.mutate({ status: reasonFor!, note: reason || undefined })}>Confirm</Button></>}>
        <Field label="Reason (shown to the customer)" htmlFor="rsn"><Textarea id="rsn" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Item damaged, store closing early" /></Field>
      </Dialog>
    </div>
  );
}
