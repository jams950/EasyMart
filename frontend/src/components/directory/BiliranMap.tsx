/**
 * Shared pieces of the Biliran store map: category markers, logo and photo placeholders,
 * and a Leaflet map over OpenStreetMap tiles (attribution kept, as the tile usage policy requires).
 */
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { Building2, Hammer, ImageOff, MapPin, Pill, ShoppingBag, ShoppingBasket, ShoppingCart, Store, Tag, Tent, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/format";

export interface DirectoryListing {
  id: number; name: string; also_known_as: string | null; category: string; category_label: string;
  municipality: string; barangay: string | null; address: string; latitude: number | null; longitude: number | null;
  logo_url: string | null; storefront_url: string | null; logo_source_url: string | null; storefront_source_url: string | null;
  verification_status: string; image_verification_status: string; operating_status: string;
  source: string; source_ref: string | null; linked_store: { id: number; name: string } | null; updated_at: string;
  // admin only
  review_status?: string; remarks?: string | null; linked_store_id?: number | null;
}

export const MUNICIPALITIES = ["Naval", "Almeria", "Biliran", "Cabucgayan", "Caibiran", "Culaba", "Kawayan", "Maripipi"];

export const CATEGORIES: { value: string; label: string; icon: LucideIcon }[] = [
  { value: "mall", label: "Malls & Department Stores", icon: ShoppingBag },
  { value: "supermarket", label: "Supermarkets", icon: ShoppingCart },
  { value: "grocery", label: "Grocery & Sari-sari Stores", icon: ShoppingBasket },
  { value: "public_market", label: "Public Markets", icon: Tent },
  { value: "pharmacy", label: "Pharmacies & Drugstores", icon: Pill },
  { value: "hardware", label: "Hardware", icon: Hammer },
  { value: "construction", label: "Construction Supplies", icon: Building2 },
  { value: "general_merchandise", label: "General Merchandise", icon: Store },
  { value: "other", label: "Other Local Businesses", icon: Tag },
];
export const categoryIcon = (c: string): LucideIcon => CATEGORIES.find((x) => x.value === c)?.icon ?? MapPin;

/** Whole province in view: Biliran island and Maripipi. */
export const BILIRAN_BOUNDS = L.latLngBounds([11.42, 124.25], [11.82, 124.66]);

const iconCache = new Map<string, L.DivIcon>();
export function markerIcon(category: string, selected: boolean): L.DivIcon {
  const key = `${category}:${selected}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const Icon = categoryIcon(category);
    const size = selected ? 40 : 32;
    const svg = renderToStaticMarkup(<Icon width={selected ? 20 : 16} height={selected ? 20 : 16} strokeWidth={2.25} color="#fff" aria-hidden />);
    icon = L.divIcon({
      className: "easymart-marker",
      html: `<span class="em-pin${selected ? " em-pin--on" : ""}" style="width:${size}px;height:${size}px">${svg}</span>`,
      iconSize: [size, size], iconAnchor: [size / 2, size], popupAnchor: [0, -size + 4],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

export const userIcon = L.divIcon({ className: "easymart-marker", html: '<span class="em-me" aria-label="Your location"></span>', iconSize: [18, 18], iconAnchor: [9, 9] });

export const directionsUrl = (x: { latitude: number | null; longitude: number | null }, from?: { lat: number; lng: number } | null) =>
  `https://www.google.com/maps/dir/?api=1&destination=${x.latitude},${x.longitude}${from ? `&origin=${from.lat},${from.lng}` : ""}`;

/** Great-circle distance in kilometres (haversine). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const formatKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`);

/** Text placeholder used until a real logo is uploaded with permission. */
export function LogoBadge({ listing, className }: { listing: Pick<DirectoryListing, "name" | "logo_url">; className?: string }) {
  if (listing.logo_url) return <img src={listing.logo_url} alt={`${listing.name} logo`} className={cn("rounded-lg border border-slate-200 bg-white object-contain", className)} />;
  const initials = listing.name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className={cn("grid place-items-center rounded-lg bg-emerald-50 font-display font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200", className)} title="Logo not available" aria-label={`${listing.name} (no logo yet)`}>
      {initials || "?"}
    </span>
  );
}

/** Neutral placeholder; never a stock photo standing in for the real store. */
export function StorefrontImage({ listing, className }: { listing: Pick<DirectoryListing, "name" | "storefront_url">; className?: string }) {
  if (listing.storefront_url) return <img src={listing.storefront_url} alt={`${listing.name} storefront`} className={cn("object-cover", className)} loading="lazy" />;
  return (
    <div className={cn("grid place-items-center bg-slate-100 text-slate-400", className)}>
      <span className="flex flex-col items-center gap-1 text-xs"><ImageOff className="h-5 w-5" aria-hidden />Storefront photo not available</span>
    </div>
  );
}

function FitTo({ points, focus }: { points: [number, number][]; focus: [number, number] | null }) {
  const map = useMap();
  const key = points.map((p) => p.join()).join("|");
  useEffect(() => {
    if (focus) return;
    if (points.length === 0) map.fitBounds(BILIRAN_BOUNDS, { padding: [12, 12] });
    else if (points.length === 1) map.setView(points[0], 16);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { if (focus) map.flyTo(focus, Math.max(map.getZoom(), 16), { duration: 0.6 }); }, [focus, map]);
  return null;
}

export function ClickToPlace({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

export function BiliranMap({ listings, selectedId, onSelect, popup, me, children, className, focusSelected = true }: {
  listings: DirectoryListing[]; selectedId?: number | null; onSelect?: (id: number) => void;
  popup?: (x: DirectoryListing) => ReactNode; me?: { lat: number; lng: number } | null; children?: ReactNode;
  className?: string; focusSelected?: boolean;
}) {
  const pinned = useMemo(() => listings.filter((x) => x.latitude != null && x.longitude != null), [listings]);
  const points = useMemo(() => [...pinned.map((x) => [x.latitude!, x.longitude!] as [number, number]), ...(me ? [[me.lat, me.lng] as [number, number]] : [])], [pinned, me]);
  const sel = pinned.find((x) => x.id === selectedId);
  const markers = useRef(new Map<number, L.Marker>());
  useEffect(() => { if (sel) markers.current.get(sel.id)?.openPopup(); }, [sel]);
  return (
    <MapContainer bounds={BILIRAN_BOUNDS} scrollWheelZoom className={cn("h-full w-full", className)} aria-label="Map of Biliran Province">
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' />
      <FitTo points={points} focus={focusSelected && sel ? [sel.latitude!, sel.longitude!] : null} />
      {pinned.map((x) => (
        <Marker key={x.id} position={[x.latitude!, x.longitude!]} icon={markerIcon(x.category, x.id === selectedId)}
          zIndexOffset={x.id === selectedId ? 1000 : 0} title={x.name} alt={x.name}
          ref={(m) => { if (m) markers.current.set(x.id, m); else markers.current.delete(x.id); }}
          eventHandlers={{ click: () => onSelect?.(x.id) }}>
          {popup && <Popup minWidth={240} maxWidth={280}>{popup(x)}</Popup>}
        </Marker>
      ))}
      {me && <Marker position={[me.lat, me.lng]} icon={userIcon} title="Your location"><Popup>Your location</Popup></Marker>}
      {children}
    </MapContainer>
  );
}
