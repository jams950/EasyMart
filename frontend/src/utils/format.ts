import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 });
const pesoShort = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });
export const formatPeso = (n: number | string | null | undefined, short = false) =>
  n == null ? "—" : (short ? pesoShort : peso).format(Number(n));

export const formatNumber = (n: number | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("en-PH").format(n));

export function formatDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "—";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return formatDate(iso);
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function pctChange(curr: number, prev: number) {
  if (!prev) return curr ? 100 : 0;
  return ((curr - prev) / prev) * 100;
}

/** "Brand Name" unless the name already contains the brand (e.g. Coca-Cola). */
export const productTitle = (name: string, brand?: string | null) =>
  brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name;

const PAY: Record<string, string> = { cash: "Cash on Delivery", simulated_gcash: "GCash", simulated_maya: "Maya", bank_transfer: "Bank Transfer", simulated_card: "Card (sample data)", simulated_ewallet: "E-wallet (sample data)" };
export const paymentLabel = (m?: string | null) => (m ? PAY[m] ?? titleCase(m) : "—");
