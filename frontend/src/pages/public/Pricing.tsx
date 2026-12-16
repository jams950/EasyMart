import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { get, identity } from "@/services/api";
import type { Plan } from "@/types";
import { cn, formatPeso } from "@/utils/format";
import { SectionHead } from "./Landing";

export const usePlans = () => useQuery({ queryKey: ["plans"], queryFn: () => get<Plan[]>(identity("/plans")), staleTime: 10 * 60_000 });

export function PlanGrid({ current, onChoose, choosing }: { current?: string | null; onChoose?: (code: string) => void; choosing?: string | null }) {
  const { data, isLoading } = usePlans();
  if (isLoading) return <div className="grid grid-cols-1 gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}</div>;
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      {data?.map((p) => {
        const featured = p.code === "growth";
        const isCurrent = current === p.code;
        return (
          <div key={p.id} className={cn("relative flex flex-col rounded-2xl border bg-card p-7", featured ? "border-navy shadow-lift" : "border-slate-200 shadow-card")}>
            {featured && <span className="absolute -top-3 left-7 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white">Most popular</span>}
            <h3 className="text-lg font-bold">{p.name}</h3>
            <p className="mt-1 text-sm text-slate-500">{p.description}</p>
            <p className="mt-6"><span className="num font-display text-4xl font-extrabold text-heading">{formatPeso(p.monthly_price, true)}</span><span className="text-slate-500">/month</span></p>
            <ul className="mt-6 flex-1 space-y-3 text-sm">
              {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{f}</li>)}
            </ul>
            <div className="mt-8">
              {onChoose ? (
                <Button className="w-full" variant={isCurrent ? "outline" : featured ? "default" : "outline"} disabled={isCurrent} loading={choosing === p.code} onClick={() => onChoose(p.code)}>
                  {isCurrent ? "Current plan" : `Switch to ${p.name}`}
                </Button>
              ) : (
                <Button className="w-full" variant={featured ? "default" : "outline"} asChild><Link to={`/register/business?plan=${p.code}`}>Start with {p.name}</Link></Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Pricing() {
  return (
    <div className="container-page py-16">
      <SectionHead eyebrow="Pricing" title="Plans that grow with your business" sub="All plans include a marketplace listing and a 30-day free trial while your application is reviewed. Billing is simulated in this version." />
      <div className="mt-12"><PlanGrid /></div>
      <div className="mx-auto mt-16 max-w-3xl rounded-2xl border border-slate-200 bg-surface p-8">
        <h3 className="text-lg font-bold">Add-on services</h3>
        <div className="mt-4 grid gap-4 text-sm text-slate-600 sm:grid-cols-2">
          {[["Business onboarding", "We photograph and list your catalog for you."], ["Fulfillment service fees", "Optional delivery partners for stores without riders."], ["Premium reports", "Monthly market and pricing insights for your category."], ["Custom integrations", "Connect your POS or accounting software."]].map(([t, d]) => (
            <div key={t}><p className="font-semibold text-heading">{t}</p><p>{d}</p></div>
          ))}
        </div>
      </div>
    </div>
  );
}
