/*
 * Local business and product verification. EasyMart lists only real stores located in Biliran Province,
 * with photos of the actual store and of the actual products. Admins check:
 *   Stores   – store details/location and every store photo before it is public
 *   Products – new or changed listings: photo matches the declared name, brand, variant and size
 *   Images   – shopper reports of wrong photos, listings without the seller's own photo, all store photos
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Camera, Check, Clock, Flag, ImageOff, MapPin, Package, Phone, Search, ShieldCheck, Store as StoreIcon, User, X } from "lucide-react";
import { catalog, errorMessage, get, identity, post, put } from "@/services/api";
import type { Listing, Store, StorePhoto } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatCard, Tabs } from "@/components/ui/misc";
import { ProductImage } from "@/components/ProductImage";
import { PhotoNotice, StorePhoto as StorePhotoBox, photoSource } from "@/components/shop";
import { cn, formatDate, formatNumber, formatPeso, productTitle, timeAgo } from "@/utils/format";

type Summary = { pending: number; changes_requested: number; rejected: number; open_reports: number; live_no_photo: number; live_library_photo: number; require_product_approval: boolean };
type VStore = Store & { business_status: string; is_demo: boolean; owner_email: string; contact_number: string; supporting_info: string | null; pending_photos: number; approved_photos: number };
type RListing = Listing & { business_name: string; submitted_at: string | null; is_demo_store: boolean; open_reports: number };
type Report = { id: number; reason: string; details: string | null; status: string; admin_note: string | null; created_at: string; listing: RListing | null };
type AdminPhoto = { id: number; store_id: number; store_name: string; city: string; kind: string; url: string; status: string; review_note: string | null; created_at: string };

const KIND = { profile: "Storefront", cover: "Cover", interior: "Inside", other: "Other" } as Record<string, string>;
const REASON = { wrong_product: "Different product", wrong_variant: "Wrong variant", wrong_size: "Wrong size", outdated_packaging: "Outdated packaging", unclear: "Unclear photo", other: "Other" } as Record<string, string>;

/** One dialog for every "say why" decision: rejecting a store, a photo or a listing. */
function NoteDialog({ open, title, description, confirm, destructive, loading, onClose, onConfirm, placeholder }: {
  open: boolean; title: string; description: string; confirm: string; destructive?: boolean; loading?: boolean; placeholder?: string;
  onClose: () => void; onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); setNote(""); } }} title={title} description={description}
      footer={<><Button variant="outline" onClick={() => { onClose(); setNote(""); }}>Cancel</Button>
        <Button variant={destructive ? "destructive" : "default"} loading={loading} disabled={note.trim().length < 5} onClick={() => { onConfirm(note.trim()); setNote(""); }}>{confirm}</Button></>}>
      <Field label="Message to the seller" htmlFor="vn" hint="They see this in their dashboard and notifications."><Textarea id="vn" rows={3} autoFocus value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} /></Field>
    </Dialog>
  );
}

export function AdminVerification() {
  const [sp, setSp] = useSearchParams();
  const tab = (["stores", "products", "images"].includes(sp.get("tab") ?? "") ? sp.get("tab") : "stores") as "stores" | "products" | "images";
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ["verify-summary"], queryFn: () => get<Summary>(catalog("/manage/review/summary")) });
  const pendingStores = useQuery({ queryKey: ["verify-stores", "pending"], queryFn: () => get<VStore[]>(identity("/admin/verification/stores"), { status: "pending" }) });
  const photoStores = useQuery({ queryKey: ["verify-stores", "photos"], queryFn: () => get<VStore[]>(identity("/admin/verification/stores"), { status: "photos" }) });
  const toggle = useMutation({
    mutationFn: (on: boolean) => put(identity("/admin/settings/verification"), { require_product_approval: on }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["verify-summary"] }); toast.success("Setting saved"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const s = summary.data;
  const storeWork = (pendingStores.data?.length ?? 0) + (photoStores.data?.length ?? 0);
  return (
    <div>
      <PageHeader title="Verification" description="Only real Biliran businesses, with photos of the actual store and of the actual products, appear to customers." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Stores to check" value={formatNumber(storeWork)} icon={StoreIcon} loading={pendingStores.isLoading || photoStores.isLoading} hint="details or new photos" />
        <StatCard label="Products to check" value={formatNumber(s?.pending ?? 0)} icon={Package} loading={summary.isLoading} hint={s ? `${s.changes_requested} waiting on sellers` : undefined} />
        <StatCard label="Photo reports" value={formatNumber(s?.open_reports ?? 0)} icon={Flag} loading={summary.isLoading} hint="from shoppers" />
        <StatCard label="Live without own photo" value={formatNumber((s?.live_no_photo ?? 0) + (s?.live_library_photo ?? 0))} icon={ImageOff} loading={summary.isLoading} hint={s ? `${s.live_library_photo} reference · ${s.live_no_photo} none` : undefined} />
      </div>
      {s && (
        <label className="mt-4 flex items-start gap-3 rounded-xl border border-slate-200 bg-card p-4 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={s.require_product_approval} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
          <span><b className="text-heading">Require product approval</b><span className="block text-slate-500">New products, and products whose name, brand, variant, size or photo change, stay hidden until approved here. Turn off only if you trust every seller's photos.</span></span>
        </label>
      )}
      <div className="mt-6">
        <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} items={[
          { value: "stores", label: `Stores${storeWork ? ` (${storeWork})` : ""}` },
          { value: "products", label: `Products${s?.pending ? ` (${s.pending})` : ""}` },
          { value: "images", label: `Images${s?.open_reports ? ` (${s.open_reports})` : ""}` },
        ]} />
      </div>
      <div className="mt-5">{tab === "stores" ? <StoresTab /> : tab === "products" ? <ProductsTab /> : <ImagesTab />}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ stores */

function StoresTab() {
  const [filter, setFilter] = useState<"pending" | "photos" | "missing_photo" | "all">("pending");
  const { data, isLoading, error } = useQuery({ queryKey: ["verify-stores", filter], queryFn: () => get<VStore[]>(identity("/admin/verification/stores"), { status: filter }) });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="w-auto" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Which stores">
          <option value="pending">Store details to verify</option>
          <option value="photos">Store photos to verify</option>
          <option value="missing_photo">Real stores without a verified photo</option>
          <option value="all">All stores</option>
        </Select>
        <p className="text-sm text-slate-500">New business applications are approved in <Link to="/admin/applications" className="font-medium text-primary hover:underline">Applications</Link>; approving one also verifies its first store.</p>
      </div>
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-64 rounded-xl" /> : data?.length
        ? <div className="space-y-4">{data.map((st) => <StoreReviewCard key={st.id} s={st} />)}</div>
        : <Card><EmptyState icon={ShieldCheck} title="Nothing to verify here" description="New stores and store photos appear here as sellers submit them." /></Card>}
    </div>
  );
}

function StoreReviewCard({ s }: { s: VStore }) {
  const qc = useQueryClient();
  const [rejectStore, setRejectStore] = useState(false);
  const [rejectPhoto, setRejectPhoto] = useState<StorePhoto | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ["verify-stores"] }); qc.invalidateQueries({ queryKey: ["admin-photos"] }); };
  const review = useMutation({
    mutationFn: ({ action, note }: { action: "approve" | "reject"; note?: string }) => post(identity(`/admin/stores/${s.id}/review`), { action, note: note ?? null }),
    onSuccess: (_, v) => { done(); setRejectStore(false); toast.success(v.action === "approve" ? `${s.name} verified` : "Seller asked to correct the store details"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const photo = useMutation({
    mutationFn: ({ id, action, note }: { id: number; action: "approve" | "reject"; note?: string }) => post(identity(`/admin/store-photos/${id}/review`), { action, note: note ?? null }),
    onSuccess: (_, v) => { done(); setRejectPhoto(null); toast.success(v.action === "approve" ? "Photo approved" : "Photo rejected"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rs = s.review_status ?? "approved";
  return (
    <Card className="overflow-hidden">
      <div className="grid gap-0 md:grid-cols-[220px_1fr]">
        <div className="h-40 md:h-full"><StorePhotoBox url={s.photo_url} name={s.name} /></div>
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-heading">{s.name}
                {s.is_demo && <Badge tone="gray">Demo record · hidden</Badge>}
                <Badge tone={rs === "approved" ? "green" : rs === "rejected" ? "red" : "amber"}>{rs === "approved" ? "Details verified" : rs === "rejected" ? "Details rejected" : "Details to verify"}</Badge>
                <StatusBadge status={s.business_status} />
              </p>
              <p className="text-sm text-slate-500">{s.business_name} · {s.business_category}</p>
            </div>
            {rs !== "approved" && <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setRejectStore(true)}><X />Reject</Button>
              <Button size="sm" loading={review.isPending && review.variables?.action === "approve"} onClick={() => review.mutate({ action: "approve" })}><Check />Verify store</Button>
            </div>}
            {rs === "approved" && <Button size="sm" variant="outline" onClick={() => setRejectStore(true)}>Ask for corrections</Button>}
          </div>
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><div><dd className="font-medium text-heading">{[s.street, s.barangay && `Brgy. ${s.barangay}`, s.city].filter(Boolean).join(", ")}{!s.barangay && <Badge tone="amber" className="ml-1">No barangay</Badge>}</dd><dd className="text-xs text-slate-500">{s.address}</dd></div></div>
            <div className="flex gap-2"><User className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><dd>{s.owner_name} · <span className="text-slate-500">{s.owner_email}</span></dd></div>
            <div className="flex gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><dd>{s.phone ?? s.contact_number}</dd></div>
            <div className="flex gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><dd>{s.opening_hours ?? "No hours given"}</dd></div>
            {s.supporting_info && <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Supporting information</dt><dd>{s.supporting_info}</dd></div>}
            {s.business_description && <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Description</dt><dd className="text-slate-600">{s.business_description}</dd></div>}
          </dl>
          {s.review_note && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-800">Last feedback: {s.review_note}</p>}
          <div className="mt-4 border-t border-slate-100 pt-4">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-heading"><Camera className="h-4 w-4 text-primary" />Store photos <span className="font-normal text-slate-500">· check they show this store at this address, not stock or internet photos</span></p>
            {s.photos?.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {s.photos.map((p) => (
                  <li key={p.id} className={cn("overflow-hidden rounded-lg border", p.status === "pending" ? "border-amber-300" : "border-slate-200")}>
                    <a href={p.url} target="_blank" rel="noreferrer" className="block h-28"><img src={p.url} alt={`${KIND[p.kind]} photo of ${s.name}`} className="h-full w-full object-cover" /></a>
                    <div className="space-y-1.5 p-2 text-xs">
                      <div className="flex items-center justify-between"><span className="font-medium">{KIND[p.kind]}</span><Badge tone={p.status === "approved" ? "green" : p.status === "rejected" ? "red" : "amber"}>{p.status}</Badge></div>
                      <p className="text-slate-500">{timeAgo(p.created_at)}</p>
                      {p.review_note && <p className="text-red-700">{p.review_note}</p>}
                      <div className="flex gap-1">
                        {p.status !== "approved" && <Button size="sm" className="h-7 flex-1 px-2 text-xs" loading={photo.isPending && photo.variables?.id === p.id && photo.variables.action === "approve"} onClick={() => photo.mutate({ id: p.id, action: "approve" })}>Approve</Button>}
                        {p.status !== "rejected" && <Button size="sm" variant="outline" className="h-7 flex-1 px-2 text-xs" onClick={() => setRejectPhoto(p)}>Reject</Button>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-amber-800">No store photos uploaded. Customers see "Awaiting photo verification".</p>}
          </div>
        </div>
      </div>
      <NoteDialog open={rejectStore} title={`Store details: ${s.name}`} description="The store is hidden from customers until the seller corrects it and you verify it."
        confirm="Send to seller" destructive loading={review.isPending} placeholder="e.g. The barangay doesn't match the address. Please give the complete address with purok."
        onClose={() => setRejectStore(false)} onConfirm={(note) => review.mutate({ action: "reject", note })} />
      <NoteDialog open={!!rejectPhoto} title="Reject store photo" description="Say why so the seller can upload the right photo."
        confirm="Reject photo" destructive loading={photo.isPending} placeholder="e.g. This looks like a stock photo, not your store. Upload a photo of your storefront with its signage."
        onClose={() => setRejectPhoto(null)} onConfirm={(note) => rejectPhoto && photo.mutate({ id: rejectPhoto.id, action: "reject", note })} />
    </Card>
  );
}

/* ------------------------------------------------------------------ products */

function ProductsTab({ initial }: { initial?: { status?: string; photo?: string } }) {
  const [status, setStatus] = useState(initial?.status ?? "pending");
  const [photo, setPhoto] = useState(initial?.photo ?? "");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useQuery({
    queryKey: ["verify-listings", status, photo, q, page], placeholderData: keepPreviousData,
    queryFn: () => get<{ items: RListing[]; total: number; page: number; page_size: number }>(catalog("/manage/review/listings"), { status, photo: photo || undefined, q: q || undefined, page }),
  });
  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-[220px_220px_1fr]">
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Review status">
          <option value="pending">Waiting for review</option>
          <option value="changes_requested">New photo requested</option>
          <option value="rejected">Rejected</option>
          <option value="approved">Approved (live)</option>
        </Select>
        <Select value={photo} onChange={(e) => { setPhoto(e.target.value); setPage(1); }} aria-label="Photo">
          <option value="">Any photo</option>
          <option value="seller">Seller's own photo</option>
          <option value="library">Reference (library) photo</option>
          <option value="none">No photo</option>
        </Select>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Product, brand or store" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
      </div>
      {error ? <ErrorState message={errorMessage(error)} /> : isLoading ? <Skeleton className="h-64 rounded-xl" /> : data?.items.length ? (
        <>
          <p className="num mb-3 text-sm text-slate-500"><b className="text-heading">{formatNumber(data.total)}</b> products</p>
          <div className="space-y-3">{data.items.map((l) => <ListingReviewCard key={l.listing_id} l={l} />)}</div>
          <div className="mt-4"><Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} /></div>
        </>
      ) : <Card><EmptyState icon={Package} title={status === "pending" ? "No products waiting for review" : "No products match"} /></Card>}
    </div>
  );
}

function ListingReviewCard({ l }: { l: RListing }) {
  const qc = useQueryClient();
  const [ask, setAsk] = useState<"reject" | "request_photo" | null>(null);
  const [shot, setShot] = useState(0);
  const act = useMutation({
    mutationFn: ({ action, note }: { action: string; note?: string }) => post(catalog(`/manage/review/listings/${l.listing_id}`), { action, note: note ?? null }),
    onSuccess: (_, v) => { qc.invalidateQueries({ queryKey: ["verify-listings"] }); qc.invalidateQueries({ queryKey: ["verify-summary"] }); setAsk(null);
      toast.success(v.action === "approve" ? "Approved: now visible to customers" : v.action === "reject" ? "Rejected" : "Seller asked for a new photo"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const gallery = [l.image_url, ...(l.images ?? []).map((g) => g.url)].filter(Boolean) as string[];
  const title = productTitle(l.name, l.brand);
  return (
    <Card className="p-4">
      <div className="grid gap-4 md:grid-cols-[200px_1fr_auto]">
        <div>
          <a href={gallery[shot] ?? undefined} target="_blank" rel="noreferrer" className="relative block aspect-square overflow-hidden rounded-xl border border-slate-200 bg-white">
            <ProductImage src={gallery[shot] ?? null} name={title} />
            <PhotoNotice url={gallery[shot]} className="absolute bottom-2 left-2" />
          </a>
          {gallery.length > 1 && <div className="mt-2 flex gap-1.5 overflow-x-auto">{gallery.map((g, i) => (
            <button key={g} type="button" onClick={() => setShot(i)} aria-label={`Photo ${i + 1}`} className={cn("h-11 w-11 shrink-0 overflow-hidden rounded-md border-2", i === shot ? "border-primary" : "border-slate-200")}><ProductImage src={g} name={title} compact /></button>
          ))}</div>}
        </div>
        <div className="min-w-0 text-sm">
          <p className="text-lg font-semibold text-heading">{title}{l.variant ? <span className="text-slate-500"> · {l.variant}</span> : null}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {[["Brand", l.brand], ["Variant", l.variant], ["Size / weight", l.unit], ["Category", l.category], ["Price", formatPeso(l.price)], ["Stock", `${l.available_quantity}`]].map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className={cn("font-medium", v ? "text-heading" : "text-amber-700")}>{v || "Not given"}</dd></div>
            ))}
          </dl>
          {l.description ? <p className="mt-2 line-clamp-3 text-slate-600">{l.description}</p> : <p className="mt-2 text-amber-700">No description</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500"><StoreIcon className="h-3.5 w-3.5" />{l.store_name} · {l.business_name} · {l.city}
            {l.is_demo_store && <Badge tone="gray">Demo store</Badge>}
            {l.submitted_at && <span>· submitted {timeAgo(l.submitted_at)}</span>}
            {l.reviewed_at && <span>· reviewed {formatDate(l.reviewed_at)}</span>}</p>
          {l.open_reports > 0 && <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-xs font-medium text-red-700"><Flag className="h-3.5 w-3.5" />{l.open_reports} open photo report{l.open_reports > 1 ? "s" : ""}</p>}
          {l.review_note && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">Feedback sent: {l.review_note}</p>}
          {photoSource(l.image_url) !== "seller" && <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-800"><AlertTriangle className="h-3.5 w-3.5" />{l.image_url ? "Uses a reference photo, not the seller's own." : "No photo uploaded."}</p>}
        </div>
        <div className="flex flex-row gap-2 md:w-44 md:flex-col">
          {l.review_status !== "approved" && <Button size="sm" loading={act.isPending && act.variables?.action === "approve"} onClick={() => act.mutate({ action: "approve" })}><Check />Approve</Button>}
          <Button size="sm" variant="outline" onClick={() => setAsk("request_photo")}><Camera />Request photo</Button>
          {l.review_status !== "rejected" && <Button size="sm" variant="outline" className="text-red-600" onClick={() => setAsk("reject")}><X />Reject</Button>}
        </div>
      </div>
      <NoteDialog open={!!ask} title={ask === "reject" ? "Reject this product" : "Request a corrected photo"}
        description={ask === "reject" ? "The product is hidden from customers. Explain what is wrong." : "The product is hidden until the seller uploads a photo of the actual item and you approve it."}
        confirm={ask === "reject" ? "Reject" : "Send request"} destructive={ask === "reject"} loading={act.isPending}
        placeholder="e.g. The photo shows Pancit Canton Chilimansi; this listing is Original. Upload a photo of the Original packet."
        onClose={() => setAsk(null)} onConfirm={(note) => ask && act.mutate({ action: ask, note })} />
    </Card>
  );
}

/* ------------------------------------------------------------------ images */

function ImagesTab() {
  const [view, setView] = useState<"reports" | "store_photos" | "missing">("reports");
  return (
    <div>
      <div className="mb-4"><Tabs value={view} onChange={setView} items={[{ value: "reports", label: "Reported photos" }, { value: "missing", label: "Missing own photo" }, { value: "store_photos", label: "All store photos" }]} /></div>
      {view === "reports" ? <ReportsList /> : view === "missing" ? <MissingPhotos /> : <AllStorePhotos />}
    </div>
  );
}

function ReportsList() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("open");
  const [asking, setAsking] = useState<Report | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ["photo-reports", status], queryFn: () => get<Report[]>(catalog("/manage/photo-reports"), { status }) });
  const act = useMutation({
    mutationFn: ({ id, action, note }: { id: number; action: string; note?: string }) => post(catalog(`/manage/photo-reports/${id}`), { action, note: note ?? null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["photo-reports"] }); qc.invalidateQueries({ queryKey: ["verify-summary"] }); setAsking(null); toast.success("Report handled"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div>
      <Select className="mb-4 w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Report status"><option value="open">Open</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option></Select>
      {isLoading ? <Skeleton className="h-40 rounded-xl" /> : data?.length ? (
        <div className="space-y-3">{data.map((r) => (
          <Card key={r.id} className="flex flex-col gap-4 p-4 sm:flex-row">
            <div className="aspect-square h-28 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white"><ProductImage src={r.listing?.image_url ?? null} name={r.listing?.name ?? "Product"} compact /></div>
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold text-heading">{r.listing ? `${productTitle(r.listing.name, r.listing.brand)}${r.listing.variant ? ` · ${r.listing.variant}` : ""}` : "Product removed"}</p>
              <p className="text-xs text-slate-500">{r.listing?.store_name} · {r.listing?.unit} · reported {timeAgo(r.created_at)}</p>
              <p className="mt-2"><Badge tone="red">{REASON[r.reason] ?? r.reason}</Badge></p>
              {r.details && <p className="mt-1 text-slate-600">“{r.details}”</p>}
              {r.admin_note && <p className="mt-1 text-xs text-slate-500">Admin note: {r.admin_note}</p>}
            </div>
            {r.status === "open" && <div className="flex flex-row gap-2 sm:w-44 sm:flex-col">
              {r.listing && <Button size="sm" onClick={() => setAsking(r)}><Camera />Request photo</Button>}
              <Button size="sm" variant="outline" loading={act.isPending && act.variables?.id === r.id && act.variables.action === "resolve"} onClick={() => act.mutate({ id: r.id, action: "resolve", note: "Checked: photo is correct" })}>Photo is correct</Button>
              <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: r.id, action: "dismiss" })}>Dismiss</Button>
            </div>}
          </Card>
        ))}</div>
      ) : <Card><EmptyState icon={Flag} title="No reports" description="When shoppers flag a photo that doesn't match its product, it shows up here." /></Card>}
      <NoteDialog open={!!asking} title="Ask the seller for a correct photo" description="The product is hidden until the seller uploads a photo of the actual item and you approve it."
        confirm="Send request" loading={act.isPending} placeholder="e.g. A shopper reports the photo shows a different size. Upload a photo of the 155 g can."
        onClose={() => setAsking(null)} onConfirm={(note) => asking && act.mutate({ id: asking.id, action: "request_photo", note })} />
    </div>
  );
}

function MissingPhotos() {
  return (
    <div>
      <Card className="mb-4 p-4 text-sm text-slate-600">Live products that use a bundled reference photo or no photo at all. Customers see them labelled “Reference photo” or “Photo pending”. Ask sellers to upload a photo of the actual item; replacing a seller's photo yourself is not offered, so every photo stays traceable to the store that sells the product.</Card>
      <ProductsTab initial={{ status: "approved", photo: "library" }} />
    </div>
  );
}

function AllStorePhotos() {
  const [status, setStatus] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["admin-photos", status], queryFn: () => get<AdminPhoto[]>(identity("/admin/store-photos"), { status: status || undefined }) });
  return (
    <div>
      <Select className="mb-4 w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Photo status"><option value="">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></Select>
      {isLoading ? <Skeleton className="h-40 rounded-xl" /> : data?.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{data.map((p) => (
          <li key={p.id}><Card className="overflow-hidden">
            <a href={p.url} target="_blank" rel="noreferrer" className="block h-28"><img src={p.url} alt={`${p.store_name} ${KIND[p.kind]} photo`} className="h-full w-full object-cover" loading="lazy" /></a>
            <CardContent className="space-y-1 p-2 text-xs"><p className="truncate font-medium text-heading">{p.store_name}</p><p className="text-slate-500">{KIND[p.kind]} · {p.city}</p>
              <Badge tone={p.status === "approved" ? "green" : p.status === "rejected" ? "red" : "amber"}>{p.status}</Badge></CardContent>
          </Card></li>
        ))}</ul>
      ) : <Card><EmptyState icon={Camera} title="No store photos uploaded yet" description="Sellers upload them in Store Profile; they appear here and under Stores for review." /></Card>}
    </div>
  );
}

