import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ImageUp, MapPin, MapPinned, Pencil, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, del, errorMessage, get, identity, patch, post } from "@/services/api";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState, ErrorState, PageHeader, StatCard, Table, TableSkeleton, Tabs, Td } from "@/components/ui/misc";
import { Marker, useMap } from "react-leaflet";
import { BiliranMap, CATEGORIES, ClickToPlace, LogoBadge, MUNICIPALITIES, StorefrontImage, markerIcon, type DirectoryListing } from "@/components/directory/BiliranMap";

/*
 * Admin management of the Biliran business directory (identity.directory_listings).
 * Only approved listings reach the public map, and only those with coordinates get a pin.
 */

interface AdminList { items: DirectoryListing[]; review_counts: Record<string, number>; without_location: number }
interface Locations { municipalities: Record<string, string[]> }
const REVIEW_TABS = { pending: "pending", approved: "approved", rejected: "rejected", all: "" } as const;
type Tab = keyof typeof REVIEW_TABS;

const VERIFICATION = [["verified", "Verified"], ["partially_verified", "Partially verified"], ["unverified", "Unverified"], ["not_found", "Not found"]];
const OPERATING = [["operating", "Operating"], ["temporarily_closed", "Temporarily closed"], ["permanently_closed", "Permanently closed"], ["unknown", "Unknown"]];

export function AdminDirectory() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("pending");
  const [q, setQ] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [category, setCategory] = useState("");
  const [loc, setLoc] = useState("");
  const [editing, setEditing] = useState<DirectoryListing | "new" | null>(null);
  const [reviewing, setReviewing] = useState<{ x: DirectoryListing; action: "approve" | "reject" | "reopen" } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["directory", "admin", tab, q, municipality, category, loc], placeholderData: keepPreviousData,
    queryFn: () => get<AdminList>(identity("/admin/directory"), {
      review_status: REVIEW_TABS[tab] || undefined, q: q.trim() || undefined, municipality: municipality || undefined,
      category: category || undefined, has_location: loc === "" ? undefined : loc === "yes",
    }),
  });
  const rc = data?.review_counts ?? {};
  const total = Object.values(rc).reduce((a, b) => a + b, 0);

  return (
    <div>
      <PageHeader title="Business Directory" description="Local businesses shown on the public Store Map. Approve a listing to publish it; it gets a map pin only once its exact location is placed."
        actions={<Button onClick={() => setEditing("new")}><Plus />Add business</Button>} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Waiting for review" value={data ? rc.pending ?? 0 : "…"} />
        <StatCard label="Published" value={data ? rc.approved ?? 0 : "…"} hint="approved listings" />
        <StatCard label="Rejected" value={data ? rc.rejected ?? 0 : "…"} />
        <StatCard label="No location yet" value={data?.without_location ?? "…"} hint="no map pin" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} items={[
          { value: "pending", label: "Pending", count: data ? rc.pending ?? 0 : undefined }, { value: "approved", label: "Approved", count: data ? rc.approved ?? 0 : undefined },
          { value: "rejected", label: "Rejected", count: data ? rc.rejected ?? 0 : undefined }, { value: "all", label: "All", count: data ? total : undefined }]} />
      </div>
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or address" className="pl-9" aria-label="Search" />
        </div>
        <Select value={municipality} onChange={(e) => setMunicipality(e.target.value)} aria-label="Municipality">
          <option value="">All municipalities</option>{MUNICIPALITIES.map((m) => <option key={m}>{m}</option>)}
        </Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
        <Select value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location">
          <option value="">With or without location</option><option value="yes">Has map location</option><option value="no">No location yet</option>
        </Select>
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? <TableSkeleton rows={8} cols={6} /> : !data?.items.length ? (
        <EmptyState icon={MapPinned} title="No listings here" description="Change the filters, or add a business." />
      ) : (
        <Table head={["Business", "Municipality", "Status", "Location", "Source", ""]}>
          {data.items.map((x) => (
            <tr key={x.id} className="align-top">
              <Td>
                <div className="flex items-center gap-3">
                  <LogoBadge listing={x} className="h-9 w-9 shrink-0 text-xs" />
                  <div className="min-w-0">
                    <p className="font-semibold text-heading">{x.name}</p>
                    <p className="text-xs text-slate-500">{x.category_label}{x.linked_store ? ` · linked to ${x.linked_store.name}` : ""}</p>
                  </div>
                </div>
              </Td>
              <Td><p>{x.municipality}</p><p className="text-xs text-slate-500">{x.barangay ? `Brgy. ${x.barangay}` : "Barangay not set"}</p></Td>
              <Td><div className="flex flex-col items-start gap-1"><StatusBadge status={x.review_status ?? "pending"} /><StatusBadge status={x.verification_status} /><StatusBadge status={x.operating_status} /></div></Td>
              <Td>{x.latitude != null ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><MapPin className="h-3.5 w-3.5" />{x.latitude.toFixed(5)}, {x.longitude!.toFixed(5)}</span> : <span className="text-xs text-slate-500">Not placed</span>}</Td>
              <Td className="text-xs text-slate-500">{x.source === "osm" ? "OpenStreetMap" : x.source === "research_list" ? "Research list" : "Added by admin"}{x.source_ref ? <><br />{x.source_ref}</> : null}</Td>
              <Td>
                <div className="flex flex-wrap justify-end gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setEditing(x)}><Pencil />Edit</Button>
                  {x.review_status !== "approved" && <Button size="sm" onClick={() => setReviewing({ x, action: "approve" })}><Check />Approve</Button>}
                  {x.review_status === "pending" && <Button size="sm" variant="outline" onClick={() => setReviewing({ x, action: "reject" })}><X />Reject</Button>}
                  {x.review_status !== "pending" && <Button size="sm" variant="ghost" onClick={() => setReviewing({ x, action: "reopen" })}><RotateCcw />Reopen</Button>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      {editing && <ListingDialog listing={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => qc.invalidateQueries({ queryKey: ["directory"] })} />}
      {reviewing && <ReviewDialog {...reviewing} onClose={() => setReviewing(null)} onDone={() => qc.invalidateQueries({ queryKey: ["directory"] })} />}
    </div>
  );
}

function ReviewDialog({ x, action, onClose, onDone }: { x: DirectoryListing; action: "approve" | "reject" | "reopen"; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const m = useMutation({
    mutationFn: () => post(identity(`/admin/directory/${x.id}/review`), { action, note: note.trim() || undefined }),
    onSuccess: () => { toast.success(action === "approve" ? "Listing published" : action === "reject" ? "Listing rejected" : "Listing back in review"); onDone(); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const title = action === "approve" ? `Publish ${x.name}?` : action === "reject" ? `Reject ${x.name}?` : `Send ${x.name} back to review?`;
  const desc = action === "approve"
    ? x.latitude != null ? "It will appear on the public Store Map with a pin at its saved location." : "It will appear in the public list without a map pin until you place its location."
    : action === "reject" ? "It will not appear publicly." : "It will be hidden from the public map until approved again.";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title} description={desc}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant={action === "reject" ? "destructive" : "default"} disabled={m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Saving…" : action === "approve" ? "Publish" : action === "reject" ? "Reject" : "Reopen"}</Button></>}>
      <Field label="Note (optional)" hint="Saved in the listing's remarks and the audit log."><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} /></Field>
    </Dialog>
  );
}

type Form = {
  name: string; also_known_as: string; category: string; municipality: string; barangay: string; address: string;
  latitude: string; longitude: string; verification_status: string; image_verification_status: string; operating_status: string;
  logo_source_url: string; storefront_source_url: string; linked_store_id: string; remarks: string;
};
const blank: Form = { name: "", also_known_as: "", category: "grocery", municipality: "Naval", barangay: "", address: "", latitude: "", longitude: "", verification_status: "unverified", image_verification_status: "not_found", operating_status: "unknown", logo_source_url: "", storefront_source_url: "", linked_store_id: "", remarks: "" };
const toForm = (x: DirectoryListing): Form => ({
  name: x.name, also_known_as: x.also_known_as ?? "", category: x.category, municipality: x.municipality, barangay: x.barangay ?? "", address: x.address,
  latitude: x.latitude?.toFixed(7) ?? "", longitude: x.longitude?.toFixed(7) ?? "", verification_status: x.verification_status, image_verification_status: x.image_verification_status,
  operating_status: x.operating_status, logo_source_url: x.logo_source_url ?? "", storefront_source_url: x.storefront_source_url ?? "",
  linked_store_id: x.linked_store_id != null ? String(x.linked_store_id) : x.linked_store ? String(x.linked_store.id) : "", remarks: x.remarks ?? "",
});

function ListingDialog({ listing, onClose, onSaved }: { listing: DirectoryListing | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Form>(listing ? toForm(listing) : blank);
  const [current, setCurrent] = useState<DirectoryListing | null>(listing);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const { data: locs } = useQuery({ queryKey: ["directory-locations"], queryFn: () => get<Locations>(identity("/directory/locations")), staleTime: Infinity });
  const barangays = locs?.municipalities[f.municipality] ?? [];
  useEffect(() => { if (f.barangay && locs && !barangays.includes(f.barangay)) set("barangay", ""); }, [f.municipality]); // eslint-disable-line react-hooks/exhaustive-deps

  const lat = f.latitude ? Number(f.latitude) : null, lng = f.longitude ? Number(f.longitude) : null;
  const point = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  const place = (a: number, b: number) => setF((p) => ({ ...p, latitude: a.toFixed(7), longitude: b.toFixed(7) }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name, also_known_as: f.also_known_as || null, category: f.category, municipality: f.municipality, barangay: f.barangay || null, address: f.address,
        latitude: f.latitude || null, longitude: f.longitude || null, verification_status: f.verification_status, image_verification_status: f.image_verification_status,
        operating_status: f.operating_status, logo_source_url: f.logo_source_url || null, storefront_source_url: f.storefront_source_url || null,
        linked_store_id: f.linked_store_id ? Number(f.linked_store_id) : null, remarks: f.remarks || null,
      };
      return current ? patch<DirectoryListing>(identity(`/admin/directory/${current.id}`), body) : post<DirectoryListing>(identity("/admin/directory"), body);
    },
    onSuccess: (x) => { toast.success(current ? "Listing saved" : "Business added. It waits for review before it is published."); setCurrent(x); setF(toForm(x)); onSaved(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: "logo" | "storefront"; file: File }) => { const fd = new FormData(); fd.append("file", file); return (await api.post<DirectoryListing>(identity(`/admin/directory/${current!.id}/${kind}`), fd)).data; },
    onSuccess: (x) => { setCurrent(x); onSaved(); toast.success("Image uploaded"); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (kind: "logo" | "storefront") => del<DirectoryListing>(identity(`/admin/directory/${current!.id}/${kind}`)),
    onSuccess: (x) => { setCurrent(x); onSaved(); toast.success("Image removed"); }, onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" title={current ? `Edit ${current.name}` : "Add a business"}
      description="Only enter details you have confirmed. Leave the location empty rather than guessing; the listing simply has no pin until it is placed."
      footer={<><Button variant="outline" onClick={onClose}>Close</Button><Button disabled={save.isPending || !f.name.trim() || !f.address.trim()} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : current ? "Save changes" : "Add business"}</Button></>}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="grid content-start gap-3 sm:grid-cols-2">
          <Field label="Business name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={150} /></Field>
          <Field label="Also known as" className="sm:col-span-2"><Input value={f.also_known_as} onChange={(e) => set("also_known_as", e.target.value)} maxLength={150} /></Field>
          <Field label="Category"><Select value={f.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
          <Field label="Municipality"><Select value={f.municipality} onChange={(e) => set("municipality", e.target.value)}>{MUNICIPALITIES.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Barangay" className="sm:col-span-2"><Select value={f.barangay} onChange={(e) => set("barangay", e.target.value)}><option value="">Not set</option>{barangays.map((b) => <option key={b}>{b}</option>)}</Select></Field>
          <Field label="Complete address" className="sm:col-span-2"><Input value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={300} /></Field>
          <Field label="Business verification"><Select value={f.verification_status} onChange={(e) => set("verification_status", e.target.value)}>{VERIFICATION.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Image verification"><Select value={f.image_verification_status} onChange={(e) => set("image_verification_status", e.target.value)}>{VERIFICATION.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Operating status"><Select value={f.operating_status} onChange={(e) => set("operating_status", e.target.value)}>{OPERATING.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Linked EasyMart store ID" hint="Only if the business sells on EasyMart."><Input value={f.linked_store_id} onChange={(e) => set("linked_store_id", e.target.value.replace(/\D/g, ""))} inputMode="numeric" /></Field>
          <Field label="Logo source URL" className="sm:col-span-2"><Input value={f.logo_source_url} onChange={(e) => set("logo_source_url", e.target.value)} placeholder="Where the logo came from / permission" /></Field>
          <Field label="Storefront photo source URL" className="sm:col-span-2"><Input value={f.storefront_source_url} onChange={(e) => set("storefront_source_url", e.target.value)} /></Field>
          <Field label="Remarks" className="sm:col-span-2"><Textarea value={f.remarks} onChange={(e) => set("remarks", e.target.value)} rows={3} maxLength={2000} /></Field>
        </div>

        <div className="space-y-3">
          <div>
            <p className="mb-1 text-sm font-medium text-heading">Exact location</p>
            <p className="mb-2 text-xs text-slate-500">Click the map at the store's entrance, or drag the pin. Zoom in close first.</p>
            <div className="h-72 overflow-hidden rounded-xl border border-slate-200">
              <BiliranMap listings={[]} me={null} focusSelected={false}>
                <ClickToPlace onPick={place} />
                {point && <Marker position={[point.lat, point.lng]} draggable icon={markerIcon(f.category, true)}
                  eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); place(p.lat, p.lng); } }} />}
                <FlyToPoint point={point} />
              </BiliranMap>
            </div>
            <div className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2">
              <Input value={f.latitude} onChange={(e) => set("latitude", e.target.value)} placeholder="Latitude" aria-label="Latitude" inputMode="decimal" />
              <Input value={f.longitude} onChange={(e) => set("longitude", e.target.value)} placeholder="Longitude" aria-label="Longitude" inputMode="decimal" />
              <Button variant="ghost" size="icon" title="Clear location" aria-label="Clear location" onClick={() => setF((p) => ({ ...p, latitude: "", longitude: "" }))}><Trash2 /></Button>
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-heading">Logo and storefront photo</p>
            {!current ? <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Save the business first, then upload images.</p> : (
              <div className="grid grid-cols-2 gap-3">
                {(["logo", "storefront"] as const).map((kind) => {
                  const has = kind === "logo" ? current.logo_url : current.storefront_url;
                  return (
                    <div key={kind} className="space-y-2">
                      {kind === "logo" ? <LogoBadge listing={current} className="h-24 w-full text-2xl" /> : <StorefrontImage listing={current} className="h-24 w-full rounded-lg" />}
                      <div className="flex gap-1.5">
                        <label className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50">
                          <ImageUp className="h-3.5 w-3.5" />{has ? "Replace" : "Upload"} {kind === "logo" ? "logo" : "photo"}
                          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={upload.isPending}
                            onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate({ kind, file }); e.target.value = ""; }} />
                        </label>
                        {has && <Button size="sm" variant="ghost" aria-label={`Remove ${kind}`} onClick={() => remove.mutate(kind)}><Trash2 /></Button>}
                      </div>
                    </div>
                  );
                })}
                <p className="col-span-2 text-[11px] text-slate-500">Upload only images the business provided or allowed. Record where each came from above.</p>
              </div>
            )}
          </div>
          {current?.review_status && <p className="text-xs text-slate-500">Review status: <StatusBadge status={current.review_status} /></p>}
        </div>
      </div>
    </Dialog>
  );
}

function FlyToPoint({ point }: { point: { lat: number; lng: number } | null }) {
  const map = useMap();
  const [done, setDone] = useState(false);
  useEffect(() => { if (point && !done) { map.setView([point.lat, point.lng], 17); setDone(true); } }, [map, point, done]);
  return null;
}
