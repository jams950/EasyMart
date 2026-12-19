import { useEffect, useState } from "react";
import { cn } from "@/utils/format";

/*
 * Category illustrations: one consistent set of 3D renders (Microsoft Fluent 3D, MIT licence) stored
 * as small WebP files in /public/illustrations/3d. Each category also has its own soft accent colour.
 */
export type CategoryIcon = (p: { className?: string }) => JSX.Element;

const ART: Record<string, [string, string]> = {
  "Rice & Grains": ["rice-grains", "from-amber-50 to-orange-100"],
  "Canned Goods": ["canned-goods", "from-rose-50 to-red-100"],
  Beverages: ["beverages", "from-sky-50 to-blue-100"],
  Snacks: ["snacks", "from-orange-50 to-amber-100"],
  "Dairy & Eggs": ["dairy-eggs", "from-yellow-50 to-amber-100"],
  "Condiments & Cooking": ["condiments-cooking", "from-lime-50 to-green-100"],
  "Fresh Produce": ["fresh-produce", "from-emerald-50 to-green-100"],
  "Frozen Foods": ["frozen-foods", "from-cyan-50 to-sky-100"],
  "Personal Care": ["personal-care", "from-pink-50 to-rose-100"],
  "Household Cleaning": ["household-cleaning", "from-teal-50 to-cyan-100"],
  "Hand Tools": ["hand-tools", "from-slate-100 to-slate-200"],
  Electrical: ["electrical", "from-yellow-50 to-yellow-100"],
  Plumbing: ["plumbing", "from-red-50 to-rose-100"],
  "Paint & Supplies": ["paint-supplies", "from-violet-50 to-purple-100"],
  "School Supplies": ["school-supplies", "from-pink-50 to-fuchsia-100"],
  "Office Supplies": ["office-supplies", "from-slate-50 to-blue-100"],
  "Men's Clothing": ["mens-clothing", "from-green-50 to-emerald-100"],
  "Women's Clothing": ["womens-clothing", "from-blue-50 to-indigo-100"],
  Footwear: ["footwear", "from-violet-50 to-indigo-100"],
  Kitchenware: ["kitchenware", "from-slate-50 to-violet-100"],
  Seafood: ["seafood", "from-sky-50 to-cyan-100"],
  "Meat & Poultry": ["meat-poultry", "from-rose-50 to-orange-100"],
  "Other Grocery Products": ["other-grocery", "from-slate-50 to-sky-100"],
  "Bread & Bakery": ["other-grocery", "from-amber-50 to-orange-100"],
  "Motorcycle & Parts": ["hand-tools", "from-slate-100 to-slate-200"],
  "Mobile & Accessories": ["electrical", "from-sky-50 to-blue-100"],
};
const DEFAULT_ART: [string, string] = ["default", "from-amber-50 to-orange-100"];

export const illustration = (slug: string) => `/illustrations/3d/${slug}.webp`;
export const categoryArt = (category?: string) => illustration((ART[category ?? ""] ?? DEFAULT_ART)[0]);

const cache = new Map<string, CategoryIcon>();
/** The category's 3D illustration as a component; size it with className (e.g. "h-5 w-5"). */
export function categoryIcon(category?: string): CategoryIcon {
  const src = categoryArt(category);
  let C = cache.get(src);
  if (!C) {
    C = ({ className }) => <img src={src} alt="" aria-hidden loading="lazy" decoding="async" draggable={false} className={cn("h-5 w-5 shrink-0 object-contain", className)} />;
    cache.set(src, C);
  }
  return C;
}

/** Illustration component + accent background classes for a category (used by category tiles). */
export function categoryStyle(category?: string): [CategoryIcon, string] {
  return [categoryIcon(category), (ART[category ?? ""] ?? DEFAULT_ART)[1]];
}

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
