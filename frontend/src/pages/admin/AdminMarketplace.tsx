import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, ClipboardList, Package, Pencil, Plus, Search, Tags, Trash2 } from "lucide-react";
import { catalog, del, errorMessage, get, identity, inventory, orders, patch, post } from "@/services/api";
import type { InventoryItem, Listing, Order, Paged, Store } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Pagination, StatCard, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { ProductImage, categoryStyle } from "@/components/ProductImage";
import { useCategorySummary, type CategorySummary } from "@/components/CategoryTiles";
import { OrdersTable } from "@/pages/business/BusinessCore";
import { cn, formatNumber, formatPeso, productTitle, timeAgo } from "@/utils/format";

/*
 * Platform-wide marketplace views for administrators. They use the same store-scoped APIs as the
 * business dashboard; the servers allow the admin role on every store (and deny customers).
 */

/** Real (non-benchmark) stores, for the store pickers. */
function useAllStores() {
  return useQuery({ queryKey: ["admin-stores", ""], queryFn: () => get<Store[]>(identity("/admin/stores")), staleTime: 60_000 });
}

/** Store picker that remembers the choice in the URL-free component state and defaults to the first store. */
function useStorePick() {
  const { data: stores, isLoading } = useAllStores();
  const real = (stores ?? []).filter((s) => s.city !== "Benchmark City");
  const [storeId, setStoreId] = useState<number | null>(null);
  useEffect(() => { if (!storeId && real.length) setStoreId(real[0].id); }, [real.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const picker = (
    <Select className="w-full sm:w-72" value={storeId ?? ""} onChange={(e) => setStoreId(Number(e.target.value))} aria-label="Store">
      {real.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.city}</option>)}
    </Select>
  );
  return { storeId, picker, loading: isLoading, store: real.find((s) => s.id === storeId) };
}

export function AdminProducts() {
  const { storeId, picker, store } = useStorePick();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"active" | "archived">("active");
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-listings", storeId, status, q], enabled: !!storeId, placeholderData: keepPreviousData,
    queryFn: () => get<Listing[]>(catalog("/manage/listings"), { store_id: storeId, status, q: q || undefined }),
  });
  return (
    <div>
      <PageHeader title="Manage Products" description="Every product listed by a store. Stores manage their own prices and stock; this is the platform-wide view." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {picker}
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search product or SKU" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" /></div>
        <Tabs value={status} onChange={setStatus} items={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} />
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading || !storeId ? <TableSkeleton /> : data?.length ? (
          <Table head={["Product", "Category", "SKU", "Price", "Stock", "Updated"]}>
            {data.map((l) => (
              <tr key={l.listing_id} className="hover:bg-slate-50/60">
                <Td><div className="flex items-center gap-3"><div className="aspect-square h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><ProductImage src={l.image_url} name={productTitle(l.name, l.brand)} compact /></div><div className="min-w-0"><p className="truncate font-medium text-heading">{productTitle(l.name, l.brand)}</p><p className="text-xs text-slate-500">{l.unit}</p></div></div></Td>
                <Td className="text-slate-600">{l.category}</Td><Td className="font-mono text-xs text-slate-600">{l.sku}</Td>
                <Td className="num font-semibold">{formatPeso(l.price)}</Td>
                <Td><div className="flex items-center gap-2"><StatusBadge status={l.stock_status} /><span className="num text-xs text-slate-500">{l.available_quantity}</span></div></Td>
                <Td className="whitespace-nowrap text-xs text-slate-500">{timeAgo(l.inventory_updated_at)}</Td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState icon={Package} title={q ? "No products match your search" : `${store?.name ?? "This store"} has no ${status} products`} />}
      </Card>
    </div>
  );
}

export function AdminCategories() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useCategorySummary();
  // null = closed, 0 = adding, otherwise the id of the category being edited
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [removing, setRemoving] = useState<CategorySummary | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["cat-summary"] }); qc.invalidateQueries({ queryKey: ["categories"] }); };
  const openForm = (c?: CategorySummary) => { setEditing(c?.id ?? 0); setName(c?.name ?? ""); setDescription(c?.description ?? ""); };
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: description.trim() || null };
      return editing ? patch(catalog(`/categories/${editing}`), body) : post(catalog("/categories"), body);
    },
    onSuccess: () => { refresh(); toast.success(editing ? "Category updated" : "Category added"); setEditing(null); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => del(catalog(`/categories/${id}`)),
    onSuccess: () => { refresh(); toast.success("Category removed"); setRemoving(null); },
    onError: (e) => { toast.error(errorMessage(e)); setRemoving(null); },
  });
  return (
    <div>
      <PageHeader title="Manage Categories" description="Categories shoppers browse by. Stores pick one of these for every product."
        actions={<Button onClick={() => openForm()}><Plus />Add category</Button>} />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Card><TableSkeleton /></Card> : data?.length ? (
        <Card>
          <Table head={["Category", "Slug", "Listings", ""]}>
            {data.map((c) => {
              const [Icon, tone] = categoryStyle(c.name);
              return (
                <tr key={c.id}>
                  <Td><div className="flex items-center gap-3"><span className={cn("grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br", tone)}><Icon className="h-7 w-7" /></span><span className="font-medium text-heading">{c.name}</span></div></Td>
                  <Td className="font-mono text-xs text-slate-500">{c.slug}</Td>
                  <Td className="num">{formatNumber(c.listing_count)}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => openForm(c)} aria-label={`Edit ${c.name}`}><Pencil />Edit</Button>
                    <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setRemoving(c)} aria-label={`Remove ${c.name}`}><Trash2 />Remove</Button>
                  </Td>
                </tr>
              );
            })}
          </Table>
        </Card>
      ) : <Card><EmptyState icon={Tags} title="No categories yet" /></Card>}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} title={editing ? "Edit category" : "Add category"}
        description={editing ? "Products keep their category; only the name and description change." : "It becomes available to every store right away."}
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={save.isPending} disabled={name.trim().length < 2} onClick={() => save.mutate()}>{editing ? "Save changes" : "Add category"}</Button></>}>
        <div className="space-y-4">
          <Field label="Name" htmlFor="cat-name"><Input id="cat-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Baby Products" /></Field>
          <Field label="Description (optional)" htmlFor="cat-desc"><Textarea id="cat-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Remove category?"
        description={removing?.listing_count ? `${removing.name} still has ${formatNumber(removing.listing_count)} products. Move them to another category first.` : `${removing?.name ?? ""} will no longer be offered to stores.`}
        footer={<><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="destructive" loading={remove.isPending} disabled={!!removing?.listing_count} onClick={() => removing && remove.mutate(removing.id)}>Remove</Button></>} />
    </div>
  );
}

const ORDER_TABS = { all: "", active: "pending,confirmed,preparing,ready_for_pickup,out_for_delivery", completed: "completed", closed: "cancelled,rejected" } as const;

export function AdminOrders() {
  const [tab, setTab] = useState<keyof typeof ORDER_TABS>("active");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useQuery({
    queryKey: ["orders", "admin", tab, q, page], placeholderData: keepPreviousData,
    queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { status: ORDER_TABS[tab] || undefined, q: q || undefined, page, page_size: 25 }),
  });
  const counts = useQuery({ queryKey: ["orders", "admin", "counts", q], queryFn: () => get<Paged<Order> & { status_counts: Record<string, number> }>(orders("/manage/orders"), { q: q || undefined, page_size: 1 }) });
  const sc = counts.data?.status_counts;
  const n = (k: keyof typeof ORDER_TABS) => (sc ? (k === "all" ? counts.data!.total : ORDER_TABS[k].split(",").reduce((a, s) => a + (sc[s] ?? 0), 0)) : undefined);
  return (
    <div>
      <PageHeader title="Manage Orders" description="Orders from every store. Stores accept and fulfil them; administrators can open any order and cancel it if needed." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} items={[{ value: "active", label: "Active", count: n("active") }, { value: "completed", label: "Completed", count: n("completed") }, { value: "closed", label: "Cancelled / Rejected", count: n("closed") }, { value: "all", label: "All", count: n("all") }]} />
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Order # or customer" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search orders" /></div>
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading ? <TableSkeleton /> : data?.items.length
          ? <><OrdersTable rows={data.items} base="/admin" showStore /><Pagination page={page} pageSize={data.page_size} total={data.total} onPage={setPage} /></>
          : <EmptyState icon={ClipboardList} title="No orders in this view" />}
      </Card>
    </div>
  );
}

export function AdminInventory() {
  const { storeId, picker } = useStorePick();
  const [q, setQ] = useState("");
  const [low, setLow] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["inventory", "admin", storeId, q, low], enabled: !!storeId, placeholderData: keepPreviousData,
    queryFn: () => get<InventoryItem[]>(inventory("/inventory"), { store_id: storeId, q: q || undefined, low_only: low }),
  });
  const lowCount = data?.filter((i) => i.is_low_stock).length ?? 0;
  const totals = data?.reduce((a, i) => ({ avail: a.avail + i.available_quantity, res: a.res + i.reserved_quantity }), { avail: 0, res: 0 });
  return (
    <div>
      <PageHeader title="Inventory Management" description="Live stock for any store: available to sell, and reserved for orders in progress. Stores make their own adjustments." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {picker}
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search product or SKU" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search inventory" /></div>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={low} onChange={(e) => setLow(e.target.checked)} />Low stock only</label>
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="SKUs" value={formatNumber(data?.length)} icon={Package} loading={isLoading} />
        <StatCard label="Units available" value={formatNumber(totals?.avail)} icon={Boxes} loading={isLoading} />
        <StatCard label="Low or out of stock" value={formatNumber(lowCount)} icon={ClipboardList} loading={isLoading} />
      </div>
      <Card>
        {error ? <div className="p-5"><ErrorState message={errorMessage(error)} /></div> : isLoading || !storeId ? <TableSkeleton /> : data?.length ? (
          <Table head={["Product", "SKU", "Available", "Reserved", "On hand", "Alert at", "Updated"]}>
            {data.map((i) => (
              <tr key={i.id} className={cn(i.is_low_stock && "bg-amber-50/40")}>
                <Td className="font-medium text-heading">{i.product_name}{i.is_low_stock && <Badge tone={i.available_quantity === 0 ? "red" : "amber"} className="ml-2">{i.available_quantity === 0 ? "Out" : "Low"}</Badge>}</Td>
                <Td className="font-mono text-xs text-slate-600">{i.sku}</Td>
                <Td className="num font-semibold">{i.available_quantity}</Td><Td className="num text-blue-700">{i.reserved_quantity}</Td><Td className="num text-slate-600">{i.on_hand}</Td>
                <Td className="num text-slate-500">{i.low_stock_threshold}</Td><Td className="whitespace-nowrap text-xs text-slate-500">{timeAgo(i.updated_at)}</Td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState icon={Boxes} title="No inventory records" />}
      </Card>
    </div>
  );
}
