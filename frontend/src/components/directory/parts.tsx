/** Light, map-free pieces of the Biliran directory, shared by the Store Map and the Store Directory. */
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

