import { NavLink, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { get, orders } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import type { Cart } from "@/types";
import { cn } from "@/utils/format";
import { useCartBump } from "./CartFeedback";

export interface Tab { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: "cart" }

/** App-style bottom navigation on phones and tablets (hidden on desktop). */
export function MobileTabBar({ tabs }: { tabs: Tab[] }) {
  const { me } = useAuth();
  const { pathname } = useLocation();
  const wantsCart = me?.user.role === "customer" && tabs.some((t) => t.badge === "cart");
  const { data: cart } = useQuery({ queryKey: ["cart"], enabled: wantsCart, queryFn: () => get<Cart>(orders("/cart")) });
  const bump = useCartBump();
  if (pathname.startsWith("/app/checkout")) return null; // checkout has its own bottom action bar
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-card/95 backdrop-blur lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <ul className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((t) => {
          const count = t.badge === "cart" ? cart?.item_count ?? 0 : 0;
          return (
            <li key={t.to}>
              <NavLink to={t.to} end={t.end} className={({ isActive }) => cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium", isActive ? "text-heading" : "text-slate-500")}>
                {({ isActive }) => (<>
                  <span data-cart-target={t.badge === "cart" ? "" : undefined} className={cn("grid h-8 w-12 place-items-center rounded-full transition", isActive && "bg-navy-50 text-heading dark:bg-emerald-100 dark:text-emerald-800")}><t.icon className="h-5 w-5" /></span>
                  {t.label}
                  {count > 0 && <span key={bump} className="num animate-bump absolute right-[calc(50%-22px)] top-1 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">{count > 99 ? "99+" : count}</span>}
                </>)}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
