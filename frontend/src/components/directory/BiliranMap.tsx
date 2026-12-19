/**
 * Shared pieces of the Biliran store map: category markers, logo and photo placeholders,
 * and a Leaflet map over OpenStreetMap tiles (attribution kept, as the tile usage policy requires).
 */
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { cn } from "@/utils/format";
import { categoryIcon, type DirectoryListing } from "./parts";

export * from "./parts";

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

function FitTo({ points, focus }: { points: [number, number][]; focus: [number, number] | null }) {
  const map = useMap();
  const key = points.map((p) => p.join()).join("|");
  useEffect(() => {
    if (focus) return;
    map.invalidateSize(); // the container may have been sized after the map was created (lazy load, modal)
    if (points.length === 0) map.fitBounds(BILIRAN_BOUNDS, { padding: [12, 12] });
    else if (points.length === 1) map.setView(points[0], 16);
    else map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 16 });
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
    <MapContainer bounds={BILIRAN_BOUNDS} scrollWheelZoom zoomSnap={0.5} zoomDelta={0.5} wheelPxPerZoomLevel={120} className={cn("h-full w-full", className)} aria-label="Map of Biliran Province">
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
