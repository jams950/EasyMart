import { useEffect, useState } from "react";
import { Apple, Box, Brush, Coffee, Cookie, Egg, Footprints, Hammer, Package, Paperclip, Pencil, Plug, Shirt, Snowflake, Sparkles, SprayCan, Utensils, Wheat, Wrench, ChefHat, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/format";

const ICONS: Record<string, [LucideIcon, string]> = {
  "Rice & Grains": [Wheat, "from-amber-50 to-amber-100 text-amber-700"],
  "Canned Goods": [Package, "from-red-50 to-orange-100 text-red-700"],
  Beverages: [Coffee, "from-sky-50 to-blue-100 text-blue-700"],
  Snacks: [Cookie, "from-orange-50 to-amber-100 text-orange-700"],
  "Dairy & Eggs": [Egg, "from-yellow-50 to-amber-50 text-amber-700"],
  "Condiments & Cooking": [ChefHat, "from-lime-50 to-green-100 text-green-800"],
  "Fresh Produce": [Apple, "from-emerald-50 to-green-100 text-emerald-700"],
  "Frozen Foods": [Snowflake, "from-cyan-50 to-sky-100 text-cyan-700"],
  "Personal Care": [Sparkles, "from-pink-50 to-rose-100 text-rose-700"],
  "Household Cleaning": [SprayCan, "from-teal-50 to-cyan-100 text-teal-700"],
  "Hand Tools": [Hammer, "from-slate-100 to-slate-200 text-slate-700"],
  Electrical: [Plug, "from-yellow-50 to-yellow-100 text-yellow-700"],
  Plumbing: [Wrench, "from-blue-50 to-indigo-100 text-indigo-700"],
  "Paint & Supplies": [Brush, "from-violet-50 to-purple-100 text-violet-700"],
  "School Supplies": [Pencil, "from-indigo-50 to-blue-100 text-indigo-700"],
  "Office Supplies": [Paperclip, "from-slate-50 to-blue-50 text-slate-700"],
  "Men's Clothing": [Shirt, "from-blue-50 to-slate-100 text-navy"],
  "Women's Clothing": [Shirt, "from-rose-50 to-pink-100 text-rose-700"],
  Footwear: [Footprints, "from-stone-50 to-stone-100 text-stone-700"],
  Kitchenware: [Utensils, "from-zinc-50 to-zinc-100 text-zinc-700"],
};

export function categoryIcon(category?: string) { return ICONS[category ?? ""]?.[0] ?? Box; }

/** Icon + tinted tone classes for a category (used by category tiles). */
export function categoryStyle(category?: string): [LucideIcon, string] { return ICONS[category ?? ""] ?? [Box, "from-slate-50 to-slate-100 text-slate-600"]; }

/**
 * A product's real photo, shown whole (object-fit: contain) on white. Callers give the box its
 * size (square everywhere). With no photo, or if the file fails to load, a plain
 * "Photo coming soon" box is shown: never an icon or a photo of a different product.
 */
export function ProductImage({ src, name, className, compact }: { src?: string | null; name: string; className?: string; compact?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (src && !failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-white">
        <img src={src} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} className={cn("h-full w-full object-contain", className)} />
      </div>
    );
  }
  return (
    <div role="img" aria-label={`${name}: photo coming soon`}
      className={cn("flex h-full w-full items-center justify-center bg-slate-50 text-center font-medium leading-tight text-slate-400", compact ? "p-0.5 text-[8px]" : "p-3 text-xs sm:text-sm")}>
      Photo coming soon
    </div>
  );
}
