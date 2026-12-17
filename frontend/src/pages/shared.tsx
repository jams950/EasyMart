import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { analytics, api, del, errorMessage, get, identity, patch, post } from "@/services/api";
import type { Me, Notification, User } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { EmptyState, PageHeader, Tabs, TableSkeleton } from "@/components/ui/misc";
import { cn, formatDate, timeAgo } from "@/utils/format";
import { resetA11y, setA11y, useA11y } from "@/hooks/a11y";

export function NotificationsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const { data, isLoading } = useQuery({ queryKey: ["notifications", tab], queryFn: () => get<{ unread: number; items: Notification[] }>(analytics("/notifications"), { unread_only: tab === "unread", limit: 100 }) });
  const read = useMutation({ mutationFn: (id: number) => post(analytics(`/notifications/${id}/read`)), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const readAll = useMutation({ mutationFn: () => post(analytics("/notifications/read-all")), onSuccess: () => { qc.invalidateQueries({ queryKey: ["notifications"] }); toast.success("All notifications marked as read"); } });
  return (
    <div>
      <PageHeader title="Notifications" description="Order updates, stock alerts and account messages. New notifications arrive live." actions={<Button variant="outline" onClick={() => readAll.mutate()} disabled={!data?.unread}><CheckCheck />Mark all read</Button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} items={[{ value: "all", label: "All" }, { value: "unread", label: "Unread", count: data?.unread }]} /></div>
      <Card>
        {isLoading ? <TableSkeleton cols={2} /> : data?.items.length ? (
          <div className="divide-y divide-slate-100">
            {data.items.map((n) => (
              <div key={n.id} className={cn("flex gap-4 px-5 py-4", !n.is_read && "bg-emerald-50/40")}>
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.is_read ? "bg-transparent" : "bg-emerald-500")} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-heading">{n.title}</p>
                  <p className="text-sm text-slate-600">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-400" title={formatDate(n.created_at, true)}>{timeAgo(n.created_at)}</p>
                </div>
                <div className="flex shrink-0 items-start gap-2">
                  {n.link && <Button size="sm" variant="outline" asChild><Link to={n.link} onClick={() => !n.is_read && read.mutate(n.id)}>Open</Link></Button>}
                  {!n.is_read && <Button size="sm" variant="ghost" onClick={() => read.mutate(n.id)}>Mark read</Button>}
                </div>
              </div>
            ))}
          </div>
        ) : <EmptyState icon={Bell} title="No notifications" description="You're all caught up." />}
      </Card>
    </div>
  );
}

export function AvatarCard() {
  const { me, setMe } = useAuth();
  const done = (u: User) => setMe({ ...me!, user: { ...me!.user, avatar_url: u.avatar_url } });
  const up = useMutation({
    mutationFn: async (file: File) => { const fd = new FormData(); fd.append("file", file); return (await api.post<User>(identity("/me/avatar"), fd)).data; },
    onSuccess: (u) => { done(u); toast.success("Profile photo updated"); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const rm = useMutation({ mutationFn: () => del<User>(identity("/me/avatar")), onSuccess: (u) => { done(u); toast.success("Profile photo removed"); }, onError: (e) => toast.error(errorMessage(e)) });
  const url = me!.user.avatar_url;
  return (
    <Card>
      <CardHeader><div><CardTitle>Profile photo</CardTitle><CardDescription>JPG, PNG or WebP, up to 2 MB.</CardDescription></div></CardHeader>
      <CardContent className="flex items-center gap-4">
        {url ? <img src={url} alt="Your profile photo" className="h-16 w-16 rounded-full object-cover ring-2 ring-border" />
          : <span className="grid h-16 w-16 place-items-center rounded-full bg-navy text-lg font-bold text-white">{me!.user.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>}
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-surface focus-within:ring-2 focus-within:ring-primary">
            {up.isPending ? "Uploading…" : url ? "Change photo" : "Upload photo"}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={up.isPending}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = ""; }} />
          </label>
          {url && <Button variant="ghost" size="sm" loading={rm.isPending} onClick={() => rm.mutate()}>Remove</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

export function ProfileForm({ showAddress }: { showAddress?: boolean }) {
  const { me, setMe } = useAuth();
  const [f, setF] = useState({ full_name: me!.user.full_name, phone: me!.user.phone ?? "", default_address: me!.customer?.default_address ?? "", city: me!.customer?.city ?? "" });
  const m = useMutation({ mutationFn: () => patch<Me>(identity("/me"), f), onSuccess: (r) => { setMe(r); toast.success("Profile updated"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <Card>
      <CardHeader><div><CardTitle>Personal information</CardTitle><CardDescription>Used on your orders and receipts.</CardDescription></div></CardHeader>
      <CardContent>
        <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Field label="Full name" htmlFor="pf-name"><Input id="pf-name" required minLength={2} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Email" htmlFor="pf-email" hint="Contact support to change your email"><Input id="pf-email" value={me!.user.email} disabled /></Field>
          <Field label="Mobile number" htmlFor="pf-phone"><Input id="pf-phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          {showAddress && <>
            <Field label="City" htmlFor="pf-city"><Input id="pf-city" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            <Field label="Default delivery address" htmlFor="pf-addr" className="sm:col-span-2"><Input id="pf-addr" value={f.default_address} onChange={(e) => setF({ ...f, default_address: e.target.value })} /></Field>
          </>}
          <div className="sm:col-span-2"><Button type="submit" loading={m.isPending}>Save changes</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

export function PasswordForm() {
  const [f, setF] = useState({ current_password: "", new_password: "", confirm: "" });
  const m = useMutation({
    mutationFn: () => post(identity("/me/password"), { current_password: f.current_password, new_password: f.new_password }),
    onSuccess: () => { toast.success("Password changed"); setF({ current_password: "", new_password: "", confirm: "" }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const mismatch = f.confirm.length > 0 && f.confirm !== f.new_password;
  return (
    <Card>
      <CardHeader><div><CardTitle>Password</CardTitle><CardDescription>Use at least 8 characters with letters and numbers.</CardDescription></div></CardHeader>
      <CardContent>
        <form className="grid max-w-md gap-4" onSubmit={(e) => { e.preventDefault(); if (!mismatch) m.mutate(); }}>
          <Field label="Current password" htmlFor="pw-c"><Input id="pw-c" type="password" required autoComplete="current-password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} /></Field>
          <Field label="New password" htmlFor="pw-n"><Input id="pw-n" type="password" required minLength={8} autoComplete="new-password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} /></Field>
          <Field label="Confirm new password" htmlFor="pw-r" error={mismatch ? "Passwords do not match" : undefined}><Input id="pw-r" type="password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
          <div><Button type="submit" loading={m.isPending} disabled={mismatch}>Update password</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

export function AccountSettingsPage({ showAddress }: { showAddress?: boolean }) {
  return (
    <div className="space-y-6">
      <PageHeader title="Account Settings" description="Manage your profile and security." />
      <AvatarCard />
      <ProfileForm showAddress={showAddress} />
      <AccessibilitySettings />
      <PasswordForm />
    </div>
  );
}

function Switch({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition", checked ? "bg-emerald-500" : "bg-slate-300")}>
      <span className={cn("inline-block h-5 w-5 rounded-full bg-card shadow transition", checked ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

export function AccessibilitySettings() {
  const p = useA11y();
  const rows: { key: "darkMode" | "highContrast" | "reduceMotion" | "biggerTargets"; title: string; desc: string }[] = [
    { key: "darkMode", title: "Dark mode", desc: "Black background with green highlights. Easier on the eyes at night." },
    { key: "highContrast", title: "High contrast", desc: "Darker text and borders, underlined links and a stronger focus outline." },
    { key: "reduceMotion", title: "Reduce motion", desc: "Turns off animations and transitions." },
    { key: "biggerTargets", title: "Bigger buttons", desc: "Larger buttons, fields and checkboxes that are easier to tap." },
  ];
  return (
    <Card>
      <CardHeader><div><CardTitle>Display &amp; accessibility</CardTitle><CardDescription>Saved on this device and applied to every page.</CardDescription></div>
        <Button variant="ghost" size="sm" onClick={resetA11y}>Reset</Button></CardHeader>
      <CardContent className="space-y-6">
        <div>
          <p className="text-sm font-medium text-heading">Text size</p>
          <div className="mt-2 grid max-w-md grid-cols-3 gap-2" role="radiogroup" aria-label="Text size">
            {([["normal", "Normal", "text-sm"], ["large", "Large", "text-base"], ["xlarge", "Extra large", "text-lg"]] as const).map(([v, l, size]) => (
              <button key={v} type="button" role="radio" aria-checked={p.textSize === v} onClick={() => setA11y({ textSize: v })}
                className={cn("rounded-xl border px-3 py-3 text-center transition", p.textSize === v ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500" : "border-slate-200 hover:border-slate-300")}>
                <span className={cn("block font-display font-bold text-heading", size)}>Aa</span>
                <span className="block text-xs text-slate-600">{l}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-4 p-4">
              <div className="flex-1"><label htmlFor={`a11y-${r.key}`} className="font-medium text-heading">{r.title}</label><p className="text-sm text-slate-500">{r.desc}</p></div>
              <Switch id={`a11y-${r.key}`} label={r.title} checked={p[r.key]} onChange={(v) => setA11y({ [r.key]: v })} />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function AccessibilityPage({ standalone }: { standalone?: boolean }) {
  return (
    <div className={cn(standalone && "container-page max-w-3xl py-12")}>
      <PageHeader title="Display & Accessibility" description="Make StockSync easier to read and use. Your choices apply to every page on this device." />
      <AccessibilitySettings />
    </div>
  );
}
