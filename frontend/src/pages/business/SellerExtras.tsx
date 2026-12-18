import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileSpreadsheet, ImagePlus, MessageSquareReply, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { api, catalog, del, errorMessage, get, orders, patch, post } from "@/services/api";
import type { Banner, Review } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { Stars } from "@/components/shop";
import { cn, formatDate, formatNumber, formatPeso, timeAgo } from "@/utils/format";
import { downloadXlsx } from "@/utils/xlsx";

/* ================================================================== seller: reviews */

export function SellerReviews() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["manage-reviews"], queryFn: () => get<Review[]>(orders("/manage/reviews")) });
  const [replying, setReplying] = useState<Review | null>(null);
  const [text, setText] = useState("");
  const reply = useMutation({
    mutationFn: () => post(orders(`/manage/reviews/${replying!.id}/reply`), { reply: text.trim() }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["manage-reviews"] }); setReplying(null); toast.success("Reply posted. The customer has been notified."); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const avg = data?.length ? data.reduce((n, r) => n + r.rating, 0) / data.length : 0;
  return (
    <div>
      <PageHeader title="Customer Reviews" description="Ratings from customers who received your products. Reply to thank them or resolve a concern."
        actions={data?.length ? <span className="flex items-center gap-2 rounded-xl border border-slate-200 bg-card px-3 py-2 text-sm"><Stars value={avg} /><b className="num">{avg.toFixed(1)}</b><span className="text-slate-500">from {data.length}</span></span> : undefined} />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-48 rounded-xl" /> : data?.length ? (
        <Card className="divide-y divide-slate-100">
          {data.map((r) => (
            <div key={r.id} className="p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars value={r.rating} />
                <p className="text-sm font-semibold text-heading">{r.product_name}</p>
                <span className="text-xs text-slate-400">{r.customer_name} · {r.store_name} · {timeAgo(r.created_at)}</span>
                {!r.seller_reply && <Badge tone="amber" className="ml-auto">Needs reply</Badge>}
              </div>
              {r.comment ? <p className="mt-2 text-sm text-slate-700">{r.comment}</p> : <p className="mt-2 text-sm italic text-slate-400">No written comment</p>}
              {r.seller_reply && <p className="mt-2 flex gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600"><MessageSquareReply className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{r.seller_reply}</p>}
              <Button size="sm" variant="link" className="mt-1 h-auto px-0" onClick={() => { setReplying(r); setText(r.seller_reply ?? ""); }}>{r.seller_reply ? "Edit reply" : "Reply"}</Button>
            </div>
          ))}
        </Card>
      ) : <Card><EmptyState icon={MessageSquareReply} title="No reviews yet" description="Customers can rate items after their order is completed." /></Card>}
      <Dialog open={!!replying} onOpenChange={(o) => !o && setReplying(null)} title="Reply to review" description={replying?.product_name}
        footer={<><Button variant="outline" onClick={() => setReplying(null)}>Cancel</Button><Button disabled={!text.trim()} loading={reply.isPending} onClick={() => reply.mutate()}>Post reply</Button></>}>
        <Field label="Your reply (shown publicly under the review)" htmlFor="rep"><Textarea id="rep" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </Dialog>
    </div>
  );
}

/* ================================================================== reports (admin + seller) */

type Report = { title: string; columns: string[]; rows: (string | number)[][] };
const KIND_LABEL: Record<string, string> = { sales: "Sales", stores: "Seller performance", customers: "Customer activity", products: "Product performance", orders: "Order statistics", payments: "Payment transactions" };

export function ReportsView({ kinds, scopeLabel }: { kinds: string[]; scopeLabel: string }) {
  const [kind, setKind] = useState(kinds[0]);
  const [days, setDays] = useState(30);
  const [group, setGroup] = useState("day");
  const { data, isLoading, error, isFetching } = useQuery({ queryKey: ["report", kind, days, group], queryFn: () => get<Report>(orders("/manage/reports"), { kind, days, group }) });
  const money = (c: string) => c.includes("(PHP)");
  const totals = data ? data.columns.map((c, i) => (money(c) || ["Orders", "Completed", "Units sold", "Cancelled / rejected"].includes(c)) && data.rows.length ? data.rows.reduce((n, r) => n + (Number(r[i]) || 0), 0) : null) : [];
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `stockSync-${kind}-${days}d-${stamp}`;
  return (
    <div>
      <PageHeader title="Reports" description={`Built from real order records (${scopeLabel}). Revenue counts completed orders only.`}
        actions={<div className="no-print flex gap-2">
          <Button variant="outline" disabled={!data?.rows.length} onClick={() => data && downloadXlsx(fileBase, KIND_LABEL[kind], data.columns, data.rows)}><FileSpreadsheet />Excel</Button>
          <Button variant="outline" disabled={!data?.rows.length} onClick={() => window.print()}><Printer />PDF</Button>
        </div>} />
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={kind} onChange={setKind} items={kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        <Select className="h-9 w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"], [365, "Last 12 months"], [1825, "Last 5 years"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        {kind === "sales" && <Select className="h-9 w-auto" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group by">
          <option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option><option value="year">Yearly</option></Select>}
      </div>
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-64 rounded-xl" /> : (
        <Card className={cn("print-area overflow-hidden", isFetching && "opacity-70")}>
          <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-heading">{data!.title}</h2><p className="text-xs text-slate-500">{scopeLabel} · {days === 1 ? "today" : `last ${days} days`} · generated {formatDate(new Date().toISOString(), true)}</p></div>
          {data!.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{data!.columns.map((c) => <th key={c} className={cn("px-4 py-2.5 font-semibold", typeof data!.rows[0]?.[data!.columns.indexOf(c)] === "number" && "text-right")}>{c}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data!.rows.map((r, i) => <tr key={i} className="hover:bg-slate-50/60">{r.map((v, j) => <td key={j} className={cn("px-4 py-2", typeof v === "number" && "num text-right")}>{typeof v === "number" ? (money(data!.columns[j]) ? formatPeso(v) : formatNumber(v)) : v}</td>)}</tr>)}
                </tbody>
                {totals.some((t) => t !== null) && <tfoot className="border-t-2 border-slate-200 font-semibold"><tr>{totals.map((t, j) => <td key={j} className={cn("px-4 py-2.5", t !== null && "num text-right")}>{j === 0 ? "Total" : t === null ? "" : money(data!.columns[j]) ? formatPeso(t) : formatNumber(t)}</td>)}</tr></tfoot>}
              </table>
            </div>
          ) : <EmptyState icon={Download} title="No records in this period" description="Try a longer period." />}
        </Card>
      )}
    </div>
  );
}

export const AdminReports = () => <ReportsView kinds={["sales", "stores", "products", "customers", "orders", "payments"]} scopeLabel="whole marketplace" />;
export const SellerSalesReports = () => <ReportsView kinds={["sales", "products", "customers", "orders", "payments", "stores"]} scopeLabel="your business" />;

/* ================================================================== admin: promo banners */

const TONE_LABEL: Record<Banner["tone"], string> = { navy: "Dark green", cyan: "Teal", amber: "Amber (sale)", green: "Green", coral: "Coral" };
const TONE_BG: Record<Banner["tone"], string> = { navy: "bg-navy", cyan: "bg-[#0D9488]", amber: "bg-amber-400", green: "bg-[#059669]", coral: "bg-coral" };
type BannerForm = { title: string; subtitle: string; link_url: string; cta_label: string; tone: Banner["tone"]; position: number; is_active: boolean; starts_at: string; ends_at: string };
const blank: BannerForm = { title: "", subtitle: "", link_url: "/app/marketplace?on_sale=true", cta_label: "Shop now", tone: "navy", position: 0, is_active: true, starts_at: "", ends_at: "" };
const toLocal = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");

export function AdminBanners() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["manage-banners"], queryFn: () => get<Banner[]>(catalog("/manage/banners")) });
  const [editing, setEditing] = useState<Banner | "new" | null>(null);
  const [f, setF] = useState<BannerForm>(blank);
  const [file, setFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState<Banner | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["manage-banners"] }); qc.invalidateQueries({ queryKey: ["banners"] }); };
  const open = (b: Banner | "new") => { setEditing(b); setFile(null); setF(b === "new" ? blank : { title: b.title, subtitle: b.subtitle ?? "", link_url: b.link_url ?? "", cta_label: b.cta_label ?? "", tone: b.tone, position: b.position, is_active: b.is_active, starts_at: toLocal(b.starts_at), ends_at: toLocal(b.ends_at) }); };
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...f, subtitle: f.subtitle || null, link_url: f.link_url || null, cta_label: f.cta_label || null, starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null, ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null };
      const b = editing === "new" ? await post<Banner>(catalog("/manage/banners"), body) : await patch<Banner>(catalog(`/manage/banners/${(editing as Banner).id}`), body);
      if (file) { const fd = new FormData(); fd.append("file", file); await api.post(catalog(`/manage/banners/${b.id}/image`), fd); }
      return b;
    },
    onSuccess: () => { refresh(); setEditing(null); toast.success("Banner saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const toggle = useMutation({ mutationFn: (b: Banner) => patch(catalog(`/manage/banners/${b.id}`), { is_active: !b.is_active }), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (id: number) => del(catalog(`/manage/banners/${id}`)), onSuccess: () => { refresh(); setRemoving(null); toast.success("Banner deleted"); } });
  const now = Date.now();
  const live = (b: Banner) => b.is_active && (!b.starts_at || Date.parse(b.starts_at) <= now) && (!b.ends_at || Date.parse(b.ends_at) > now);
  return (
    <div>
      <PageHeader title="Promo Banners" description="Slides in the homepage carousel. Schedule them with start and end dates; the homepage shows a welcome slide when none are live." actions={<Button onClick={() => open("new")}><Plus />New banner</Button>} />
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-40 rounded-xl" /> : data?.length ? (
        <div className="grid gap-4 md:grid-cols-2">{data.map((b) => (
          <Card key={b.id} className="overflow-hidden">
            <div className={cn("relative flex h-32 items-end p-4 text-white", TONE_BG[b.tone])}>
              {b.image_url && <img src={b.image_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />}
              <div className="relative"><p className="text-lg font-bold drop-shadow">{b.title}</p>{b.subtitle && <p className="text-sm drop-shadow">{b.subtitle}</p>}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2 p-4 text-xs text-slate-500">
              <Badge tone={live(b) ? "green" : "gray"}>{live(b) ? "Live" : b.is_active ? "Scheduled / ended" : "Hidden"}</Badge>
              <span>Order {b.position}</span>{b.link_url && <span className="truncate">→ {b.link_url}</span>}
              {(b.starts_at || b.ends_at) && <span>{b.starts_at ? formatDate(b.starts_at) : "now"} – {b.ends_at ? formatDate(b.ends_at) : "no end"}</span>}
              <div className="ml-auto flex gap-1">
                <Button size="sm" variant="outline" onClick={() => toggle.mutate(b)}>{b.is_active ? "Hide" : "Show"}</Button>
                <Button size="icon" variant="ghost" onClick={() => open(b)} aria-label={`Edit ${b.title}`}><Pencil /></Button>
                <Button size="icon" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setRemoving(b)} aria-label={`Delete ${b.title}`}><Trash2 /></Button>
              </div>
            </div>
          </Card>))}</div>
      ) : <Card><EmptyState icon={ImagePlus} title="No banners yet" description="Create one to promote a sale, a new store, or a seasonal collection." action={<Button onClick={() => open("new")}><Plus />New banner</Button>} /></Card>}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing === "new" ? "New banner" : "Edit banner"} size="lg"
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save banner</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" htmlFor="b-t" className="sm:col-span-2"><Input id="b-t" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Back-to-school deals in Naval" /></Field>
          <Field label="Subtitle" htmlFor="b-s" className="sm:col-span-2"><Input id="b-s" maxLength={255} value={f.subtitle} onChange={(e) => setF({ ...f, subtitle: e.target.value })} /></Field>
          <Field label="Button link (a page on EasyMart)" htmlFor="b-l" hint="Starts with /, e.g. /app/marketplace?category_id=3"><Input id="b-l" value={f.link_url} onChange={(e) => setF({ ...f, link_url: e.target.value })} /></Field>
          <Field label="Button text" htmlFor="b-c"><Input id="b-c" maxLength={40} value={f.cta_label} onChange={(e) => setF({ ...f, cta_label: e.target.value })} /></Field>
          <Field label="Colour" htmlFor="b-tone"><Select id="b-tone" value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value as Banner["tone"] })}>{Object.entries(TONE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Order (lower shows first)" htmlFor="b-p"><Input id="b-p" type="number" min={0} max={100} value={f.position} onChange={(e) => setF({ ...f, position: Number(e.target.value) })} /></Field>
          <Field label="Starts (optional)" htmlFor="b-st"><Input id="b-st" type="datetime-local" value={f.starts_at} onChange={(e) => setF({ ...f, starts_at: e.target.value })} /></Field>
          <Field label="Ends (optional)" htmlFor="b-en"><Input id="b-en" type="datetime-local" value={f.ends_at} onChange={(e) => setF({ ...f, ends_at: e.target.value })} /></Field>
          <Field label="Background image (optional, PNG/JPEG/WebP, max 2 MB)" htmlFor="b-img" className="sm:col-span-2"><Input id="b-img" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />Visible on the homepage</label>
        </div>
      </Dialog>
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Delete this banner?" description={removing?.title ?? ""} confirmLabel="Delete" destructive loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
    </div>
  );
}
