import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Cart } from "@/types";
import { formatPeso } from "@/utils/format";
import { recordPriceChange, type PriceChange } from "./livePrices";

/** One WebSocket per browser tab to the Analytics & Notification Service.
 * Everyone receives live price changes; logged-in users also get their notifications
 * (the browser sends the httpOnly auth cookie automatically). Reconnects with backoff;
 * `sessionKey` changes on login/logout so the socket reconnects with the new identity. */
export function useLiveUpdates(sessionKey: string) {
  const qc = useQueryClient();
  const retry = useRef(0);
  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: number | undefined;
    let ping: number | undefined;
    let closed = false;

    const onPrice = (p: PriceChange) => {
      recordPriceChange(p);
      for (const key of [["search"], ["listing"], ["store-listings"], ["listings"], ["cart"]]) qc.invalidateQueries({ queryKey: key });
      const inCart = qc.getQueryData<Cart>(["cart"])?.groups.some((g) => g.items.some((i) => i.store_product_id === p.listing_id));
      const viewing = new RegExp(`/products/${p.listing_id}(/|$)`).test(location.pathname);
      const text = `${p.name} at ${p.store_name}: ${formatPeso(p.old_price)} → ${formatPeso(p.new_price)}`;
      if (inCart) toast.warning("A price in your cart changed", { description: `${text}. Checkout always uses the current price.` });
      else if (viewing) toast.info("Price updated", { description: text });
    };

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/analytics/ws`);
      ws.onopen = () => { retry.current = 0; ping = window.setInterval(() => ws?.readyState === 1 && ws.send("ping"), 25000); };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === "price_changed") return onPrice(msg);
        if (msg.type !== "notification") return;
        toast(msg.title, { description: msg.body });
        qc.invalidateQueries({ queryKey: ["notifications"] });
        if (["order", "order_status", "new_order", "order_cancelled"].includes(msg.kind)) {
          qc.invalidateQueries({ queryKey: ["orders"] });
          qc.invalidateQueries({ queryKey: ["order"] });
        }
        if (msg.kind === "low_stock") qc.invalidateQueries({ queryKey: ["inventory"] });
      };
      ws.onclose = () => {
        window.clearInterval(ping);
        if (closed) return;
        timer = window.setTimeout(connect, Math.min(30000, 1000 * 2 ** retry.current++));
      };
    };
    connect();
    return () => { closed = true; window.clearTimeout(timer); window.clearInterval(ping); ws?.close(); };
  }, [sessionKey, qc]);
}
