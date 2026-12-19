import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";
import { homeFor, useAuth } from "@/contexts/AuthContext";
import { cn } from "@/utils/format";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SampleDataNotice } from "@/components/SampleDataNotice";

const NAV = [
  { to: "/", label: "Home", end: true }, { to: "/shop", label: "Shop" }, { to: "/stores", label: "Explore Stores" }, { to: "/products", label: "Products" },
  { to: "/how-it-works", label: "How It Works" }, { to: "/pricing", label: "Pricing" },
];

export function PublicLayout() {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0, behavior: "instant" }); }, [pathname]);
  return (
    <div className="flex min-h-screen flex-col bg-card">
      <SampleDataNotice />
      <header className={cn("sticky top-0 z-40 border-b bg-card/85 backdrop-blur transition-shadow", scrolled ? "border-slate-200 shadow-card" : "border-slate-200/70")}>
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Link to="/" aria-label="EasyMart home"><Logo /></Link>
          <nav className="hidden items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn(
                "relative rounded-lg px-3 py-2 text-sm font-medium transition after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:transition",
                isActive ? "text-heading after:bg-primary" : "text-slate-500 after:bg-transparent hover:bg-slate-50 hover:text-heading")}>{n.label}</NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 lg:flex">
            <ThemeToggle />
            {me ? <Button asChild><Link to={homeFor(me.user.role)}>Go to dashboard</Link></Button> : (<>
              <Button variant="ghost" asChild><Link to="/login">Login</Link></Button>
              <Button variant="accent" asChild><Link to="/register">Get Started</Link></Button>
            </>)}
          </div>
          <ThemeToggle className="ml-auto lg:hidden" />
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu">{open ? <X /> : <Menu />}</button>
        </div>
        {open && (
          <div className="border-t border-slate-100 bg-card lg:hidden">
            <div className="container-page flex flex-col gap-1 py-3">
              {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)} className={({ isActive }) => cn("rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-50", isActive ? "bg-sky-soft text-primary" : "text-slate-700")}>{n.label}</NavLink>)}
              <div className="mt-2 grid grid-cols-2 gap-2">
                {me ? <Button asChild className="col-span-2"><Link to={homeFor(me.user.role)}>Dashboard</Link></Button> : (<>
                  <Button variant="outline" asChild><Link to="/login">Login</Link></Button>
                  <Button variant="accent" asChild><Link to="/register">Get Started</Link></Button></>)}
              </div>
            </div>
          </div>
        )}
      </header>
      <main className="flex-1"><div key={pathname} className="animate-page-in"><Outlet /></div></main>
      <Footer />
    </div>
  );
}

function Footer() {
  const cols = [
    { h: "Marketplace", l: [["Explore stores", "/stores"], ["Products", "/products"], ["How it works", "/how-it-works"]] },
    { h: "For business", l: [["Register your business", "/register/business"], ["Pricing", "/pricing"], ["Business login", "/login"]] },
    { h: "Company", l: [["About EasyMart", "/about"], ["Contact", "/contact"], ["Accessibility", "/accessibility"], ["Photo credits", "/photo-credits"]] },
  ];
  return (
    <footer className="bg-navy text-white/70">
      <div className="container-page grid gap-10 py-14 md:grid-cols-5">
        <div className="md:col-span-2">
          <Logo light />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">Independent businesses stay independent. EasyMart connects their product availability and ordering in one shared platform.</p>
        </div>
        {cols.map((c) => (
          <div key={c.h}>
            <p className="text-sm font-semibold text-white">{c.h}</p>
            <ul className="mt-3 space-y-2 text-sm">{c.l.map(([t, to]) => <li key={to}><Link className="hover:text-white" to={to!}>{t}</Link></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col justify-between gap-2 py-5 text-xs text-slate-500 sm:flex-row">
          <span>© {new Date().getFullYear()} EasyMart. Demo only. Stores are not yet partners. Prices are samples.</span>
          <span>Made for local retail in Naval, Biliran</span>
        </div>
      </div>
    </footer>
  );
}
