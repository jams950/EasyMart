import * as DM from "@radix-ui/react-dropdown-menu";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { analytics, get, post } from "@/services/api";
import type { Notification } from "@/types";
import { cn, timeAgo } from "@/utils/format";

export function NotificationBell({ allHref }: { allHref: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["notifications", "bell"], queryFn: () => get<{ unread: number; items: Notification[] }>(analytics("/notifications"), { limit: 8 }), refetchInterval: 60_000 });
  const readAll = useMutation({ mutationFn: () => post(analytics("/notifications/read-all")), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  return (
    <DM.Root>
      <DM.Trigger className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-heading" aria-label="Notifications">
        <Bell className="h-5 w-5" />
        {!!data?.unread && <span className="num absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">{data.unread > 9 ? "9+" : data.unread}</span>}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[340px] rounded-xl border border-slate-200 bg-card shadow-lift animate-fade-in">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="font-display text-sm font-semibold text-heading">Notifications</p>
            {!!data?.unread && <button className="text-xs font-medium text-emerald-700 hover:underline" onClick={() => readAll.mutate()}>Mark all read</button>}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {data?.items.length ? data.items.map((n) => (
              <DM.Item key={n.id} asChild>
                <Link to={n.link ?? allHref} className={cn("block border-b border-slate-50 px-4 py-3 outline-none hover:bg-slate-50 focus:bg-slate-50", !n.is_read && "bg-emerald-50/40")}>
                  <p className="text-sm font-medium text-heading">{n.title}</p>
                  <p className="line-clamp-2 text-xs text-slate-500">{n.body}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{timeAgo(n.created_at)}</p>
                </Link>
              </DM.Item>
            )) : <p className="px-4 py-8 text-center text-sm text-slate-500">You're all caught up.</p>}
          </div>
          <DM.Item asChild><Link to={allHref} className="block px-4 py-2.5 text-center text-sm font-medium text-emerald-700 outline-none hover:bg-slate-50">View all</Link></DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
