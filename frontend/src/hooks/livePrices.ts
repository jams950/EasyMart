import { useSyncExternalStore } from "react";

/** Recently changed prices (pushed over the WebSocket), so cards can show "was ₱X". */
export interface PriceChange { listing_id: number; name: string; store_name: string; old_price: string; new_price: string; changed_at: string }

let changes: Record<number, PriceChange> = {};
const listeners = new Set<() => void>();

export function recordPriceChange(c: PriceChange) {
  changes = { ...changes, [c.listing_id]: c };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function usePriceChange(listingId: number): PriceChange | undefined {
  return useSyncExternalStore(subscribe, () => changes[listingId]);
}
