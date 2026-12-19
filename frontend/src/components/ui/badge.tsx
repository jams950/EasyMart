import type { HTMLAttributes } from "react";
import { cn, titleCase } from "@/utils/format";

const tones = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  navy: "bg-primary text-primary-fg ring-primary",
};
export type Tone = keyof typeof tones;

export const Badge = ({ tone = "gray", className, ...p }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) => (
  <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)} {...p} />
);

const STATUS_TONES: Record<string, Tone> = {
  // Orders: active = blue, processing = purple, ready / on the way = orange, completed = green, cancelled / rejected = red.
  pending: "blue", confirmed: "blue", preparing: "violet", ready_for_pickup: "amber", out_for_delivery: "amber",
  completed: "green", cancelled: "red", rejected: "red",
  approved: "green", suspended: "red", active: "green", inactive: "gray", trial: "blue", past_due: "amber",
  disabled: "gray", in_stock: "green", low_stock: "amber", out_of_stock: "red", unavailable: "gray", archived: "gray",
  changes_requested: "amber",
  reserved: "blue", released: "gray", committed: "green", expired: "gray", failed: "red",
  simulated_paid: "green", unpaid: "amber", refunded_simulated: "gray", void: "gray",
  paid: "green", awaiting_payment: "amber", pending_verification: "violet", payment_rejected: "red", refund_pending: "amber",
  // Business directory
  verified: "green", partially_verified: "blue", unverified: "gray", not_found: "red",
  operating: "green", temporarily_closed: "amber", permanently_closed: "red", unknown: "gray",
};

const LABELS: Record<string, string> = { in_stock: "Available", low_stock: "Low stock", out_of_stock: "Out of stock", unavailable: "Temporarily unavailable", changes_requested: "New photo needed", simulated_paid: "Paid (sample data)", refunded_simulated: "Refunded (sample data)", void: "Not paid · order closed",
  paid: "Paid", awaiting_payment: "Awaiting payment", pending_verification: "Checking payment", payment_rejected: "Payment not found",
  refund_pending: "Refund due", unpaid: "Pay on delivery", expired: "Expired",
  verified: "Verified", partially_verified: "Partially verified", unverified: "Unverified", not_found: "Not found",
  operating: "Operating", temporarily_closed: "Temporarily closed", permanently_closed: "Permanently closed", unknown: "Status unknown" };

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = STATUS_TONES[status] ?? "gray";
  return (
    <Badge tone={tone} className={className}>
      <span className={cn("h-1.5 w-1.5 rounded-full", { gray: "bg-slate-400", green: "bg-emerald-500", blue: "bg-blue-500", amber: "bg-amber-500", red: "bg-red-500", violet: "bg-violet-500", navy: "bg-card" }[tone])} />
      {LABELS[status] ?? titleCase(status)}
    </Badge>
  );
}
