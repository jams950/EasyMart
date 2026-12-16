import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { catalog, get } from "@/services/api";
import { cn, formatNumber } from "@/utils/format";
import { categoryStyle } from "./ProductImage";
import { Skeleton } from "./ui/misc";

export interface CategorySummary { id: number; name: string; slug: string; listing_count: number }

export const useCategorySummary = () =>
  useQuery({ queryKey: ["cat-summary"], queryFn: () => get<CategorySummary[]>(catalog("/categories/summary")), staleTime: 5 * 60_000 });

/** A category as a tile: tinted icon squircle, name and live listing count. */
export function CategoryTile({ c, to, onClick, active, compact }: { c: CategorySummary; to?: string; onClick?: () => void; active?: boolean; compact?: boolean }) {
  const [Icon, tone] = categoryStyle(c.name);
  const body = (
    <>
      <span className={cn("grid shrink-0 place-items-center rounded-2xl bg-gradient-to-br ring-1 ring-inset ring-black/5", tone, compact ? "h-12 w-12" : "h-14 w-14")}>
        <Icon className={compact ? "h-6 w-6" : "h-7 w-7"} strokeWidth={1.75} />
      </span>
      <span className="min-w-0 text-center">
        <span className={cn("block font-semibold leading-tight text-navy", compact ? "text-xs" : "text-sm")}>{c.name}</span>
        {!compact && <span className="num mt-0.5 block text-xs text-slate-500">{formatNumber(c.listing_count)} items</span>}
      </span>
    </>
  );
  const cls = cn("group flex flex-col items-center gap-2 rounded-2xl border bg-white p-3 transition hover:-translate-y-0.5 hover:shadow-lift",
    active ? "border-emerald-500 ring-1 ring-emerald-500" : "border-slate-200/80", compact ? "w-[92px] shrink-0" : "");
  return to ? <Link to={to} className={cls}>{body}</Link> : <button type="button" onClick={onClick} aria-pressed={active} className={cls}>{body}</button>;
}

/** Horizontal, swipeable strip of category tiles (marketplace and home). */
export function CategoryRail({ active, onPick, linkBase }: { active?: number | null; onPick?: (id: number | null) => void; linkBase?: string }) {
  const { data, isLoading } = useCategorySummary();
  if (isLoading) return <div className="flex gap-3 overflow-hidden">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[104px] w-[92px] shrink-0 rounded-2xl" />)}</div>;
  const cats = (data ?? []).filter((c) => c.listing_count > 0);
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] sm:mx-0 sm:px-0">
      <div className="flex gap-3">
        {cats.map((c) => linkBase
          ? <CategoryTile key={c.id} c={c} compact to={`${linkBase}?category_id=${c.id}`} />
          : <CategoryTile key={c.id} c={c} compact active={active === c.id} onClick={() => onPick?.(active === c.id ? null : c.id)} />)}
      </div>
    </div>
  );
}

export function CategoryGrid({ linkBase }: { linkBase: string }) {
  const { data, isLoading } = useCategorySummary();
  if (isLoading) return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {(data ?? []).filter((c) => c.listing_count > 0).map((c) => <CategoryTile key={c.id} c={c} to={`${linkBase}?category_id=${c.id}`} />)}
    </div>
  );
}
