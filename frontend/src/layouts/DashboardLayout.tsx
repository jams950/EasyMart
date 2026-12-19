import { useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import * as DM from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Globe, LogOut, Menu, Settings, ShoppingCart, Store as StoreIcon, User, X, type LucideIcon } from "lucide-react";
import { errorMessage, get, orders } from "@/services/api";
import { ConfirmDialog } from "@/components/ui/dialog";
import type { Cart } from "@/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useCartBump } from "@/components/CartFeedback";
import { Logo } from "@/components/ui/logo";
import { NotificationBell } from "@/components/NotificationBell";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { MobileTabBar, type Tab } from "@/components/MobileTabBar";
import { cn, initials } from "@/utils/format";
import { SampleDataNotice } from "@/components/SampleDataNotice";

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean }
export interface NavSection { title?: string; items: NavItem[] }

export function DashboardLayout({ sections, base, banner, topRight, settingsHref, profileHref, mobileTabs }: { sections: NavSection[]; base: string; banner?: ReactNode; topRight?: ReactNode; settingsHref: string; profileHref?: string; mobileTabs?: Tab[] }) {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const doLogout = async () => {
    setLeaving(true);
    try { await logout(); setConfirmOut(false); nav("/login", { replace: true }); toast.success("You have been logged out."); }
    catch (e) { toast.error(errorMessage(e, "Couldn't log out. Check your connection and try again.")); }
    finally { setLeaving(false); }
  };
  const roleLabel = { admin: "Administrator", owner: "Business Owner", employee: "Employee", customer: "Customer" }[me!.user.role];

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5"><Link to="/"><Logo /></Link></div>
      {me?.business_name && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 dark:border-transparent">
          <StoreIcon className="h-4 w-4 text-emerald-700" />
          <span className="truncate text-sm font-medium text-heading">{me.business_name}</span>
          {me.plan && <Badge tone="green" className="ml-auto uppercase">{me.plan}</Badge>}
        </div>
      )}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {sections.map((s, i) => (
          <div key={i}>
            {s.title && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s.title}</p>}
            <div className="space-y-0.5">
              {s.items.map((it) => (
                <NavLink key={it.to} to={it.to} end={it.end ?? it.to === base} onClick={() => setOpen(false)}
                  className={({ isActive }) => cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150", isActive ? "bg-primary text-primary-fg shadow-sm" : "text-slate-600 hover:bg-emerald-50 hover:text-emerald-800")}>
                  <it.icon className="h-4 w-4 shrink-0" />{it.label}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-slate-100 p-3 text-[11px] text-slate-400">EasyMart v1.0 · simulated payments</div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200/80 bg-card lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-overlay-in bg-navy-950/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-slide-in-left bg-card shadow-lift">{sidebar}
            <button className="absolute right-3 top-4 rounded-md p-1.5 text-slate-500" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <SampleDataNotice />
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-card/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-2 text-slate-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="flex flex-1 items-center gap-3">{topRight}</div>
          <ThemeToggle />
          {me!.user.role === "customer" && <HeaderCart />}
          <NotificationBell allHref={`${base}/notifications`} />
          <DM.Root>
            <DM.Trigger className="flex items-center gap-2 rounded-lg p-1 pr-2 transition-colors hover:bg-slate-100 data-[state=open]:bg-slate-100">
              {me!.user.avatar_url ? <img src={me!.user.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" /> : <span className="grid h-8 w-8 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">{initials(me!.user.full_name)}</span>}
              <span className="hidden text-left sm:block"><span className="block text-sm font-medium leading-tight text-heading">{me!.user.full_name}</span><span className="block text-[11px] leading-tight text-slate-500">{roleLabel}</span></span>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={8} className="z-50 w-56 origin-top-right rounded-xl border border-slate-200 bg-card p-1 shadow-lift animate-fade-in">
                <div className="px-3 py-2 text-xs text-slate-500">{me!.user.email}</div>
                {profileHref && <DM.Item asChild><Link to={profileHref} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm outline-none hover:bg-slate-50 focus:bg-slate-50"><User className="h-4 w-4" />My Profile</Link></DM.Item>}
                <DM.Item asChild><Link to={settingsHref} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm outline-none hover:bg-slate-50 focus:bg-slate-50"><Settings className="h-4 w-4" />Account Settings</Link></DM.Item>
                <DM.Item asChild><Link to="/" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm outline-none hover:bg-slate-50 focus:bg-slate-50"><Globe className="h-4 w-4" />Public website</Link></DM.Item>
                <DM.Separator className="my-1 h-px bg-slate-100" />
                <DM.Item onSelect={() => setConfirmOut(true)} className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm text-red-600 outline-none hover:bg-red-50 focus:bg-red-50"><LogOut className="h-4 w-4" />Log out</DM.Item>
              </DM.Content>
            </DM.Portal>
          </DM.Root>
        </header>
        {banner}
        {/* Keyed by path so every page change fades in, not only the first load. */}
        <main className={cn("mx-auto max-w-7xl p-4 sm:p-6 lg:p-8", mobileTabs && "pb-28 lg:pb-8")}><div key={pathname} className="animate-page-in"><Outlet /></div></main>
        {mobileTabs && <MobileTabBar tabs={mobileTabs} />}
        <ConfirmDialog open={confirmOut} onOpenChange={(o) => !leaving && setConfirmOut(o)} title="Log out?" description="Are you sure you want to log out?"
          confirmLabel="Log out" destructive loading={leaving} onConfirm={doLogout} />
      </div>
    </div>
  );
}

/** Cart icon with a live item count. It is the landing spot for the add-to-cart animation (data-cart-target). */
function HeaderCart() {
  const { data } = useQuery({ queryKey: ["cart"], queryFn: () => get<Cart>(orders("/cart")) });
  const bump = useCartBump();
  const n = data?.item_count ?? 0;
  return (
    <Link to="/app/cart" data-cart-target className="relative hidden h-9 w-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-heading lg:grid"
      aria-label={`Shopping cart, ${n} item${n === 1 ? "" : "s"}`}>
      <ShoppingCart className="h-[18px] w-[18px]" />
      {n > 0 && <span key={bump} className="num absolute -right-1 -top-1 grid h-[18px] min-w-[18px] animate-bump place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white ring-2 ring-card">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}
