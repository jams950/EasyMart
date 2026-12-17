import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { catalog, get } from "@/services/api";
import { cn, formatNumber } from "@/utils/format";
import { categoryStyle } from "./ProductImage";
import { Skeleton } from "./ui/misc";

export interface CategorySummary { id: number; name: string; slug: string; description?: string | null; listing_count: number }

export const useCategorySummary = () =>
  useQuery({ queryKey: ["cat-summary"], queryFn: () => get<CategorySummary[]>(catalog("/categories/summary")), staleTime: 5 * 60_000 });

/** A category as a tile: 3D illustration on a soft accent backdrop, name and live product count. */
export function CategoryTile({ c, to, onClick, active, compact }: { c: CategorySummary; to?: string; onClick?: () => void; active?: boolean; compact?: boolean }) {
  const [Art, tone] = categoryStyle(c.name);
  const body = (
    <>
      <span className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br", tone, compact ? "h-14 w-14" : "h-20 w-20")}>
        <span className="absolute inset-x-2 bottom-1.5 h-2 rounded-full bg-black/10 blur-[3px]" aria-hidden />
        <Art className={cn("relative transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:scale-110", compact ? "h-10 w-10" : "h-14 w-14")} />
      </span>
      <span className="min-w-0 text-center">
        <span className={cn("block font-semibold leading-tight text-heading", compact ? "text-xs" : "text-sm")}>{c.name}</span>
        <span className={cn("num mt-0.5 block text-slate-500", compact ? "text-[10px]" : "text-xs")}>{formatNumber(c.listing_count)} products</span>
      </span>
    </>
  );
  const cls = cn("group flex flex-col items-center gap-2 rounded-2xl border bg-card p-3 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lift focus-visible:-translate-y-1",
    active ? "border-primary ring-2 ring-primary/40" : "border-slate-200/80 hover:border-slate-300", compact ? "w-[104px] shrink-0" : "");
  return to
    ? <Link to={to} className={cls} aria-label={`${c.name}, ${c.listing_count} products`}>{body}</Link>
    : <button type="button" onClick={onClick} aria-pressed={active} className={cls} aria-label={`${c.name}, ${c.listing_count} products`}>{body}</button>;
}

/** Horizontal, swipeable strip of category tiles (marketplace and home). */
export function CategoryRail({ active, onPick, linkBase }: { active?: number | null; onPick?: (id: number | null) => void; linkBase?: string }) {
  const { data, isLoading } = useCategorySummary();
  if (isLoading) return <div className="flex gap-3 overflow-hidden">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[128px] w-[104px] shrink-0 rounded-2xl" />)}</div>;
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
  if (isLoading) return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}</div>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {(data ?? []).filter((c) => c.listing_count > 0).map((c) => <CategoryTile key={c.id} c={c} to={`${linkBase}?category_id=${c.id}`} />)}
    </div>
  );
}
