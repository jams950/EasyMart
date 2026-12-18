import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, identity } from "@/services/api";
import type { Me, Role } from "@/types";

interface AuthCtx {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Me>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setMe: (me: Me) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function homeFor(role: Role) {
  return { admin: "/admin", owner: "/business", employee: "/staff", customer: "/app" }[role];
}

/** Which role an in-app path belongs to (null = public page). Used to ignore a `next` link meant for another role. */
export function roleForPath(path: string): Role | null {
  if (path.startsWith("/admin")) return "admin";
  if (path.startsWith("/business")) return "owner";
  if (path.startsWith("/staff")) return "employee";
  if (path.startsWith("/app")) return "customer";
  return null;
}

/**
 * Where to send a user after login (or when a logged-in user opens /login).
 * `next` is followed only when it is inside this role's own area. A public page left in `next`
 * (the homepage, a product page) never wins over the dashboard, except that a customer who was
 * looking at a product or store is taken to the same product or store inside their dashboard.
 */
export function destinationFor(role: Role, next: string | null): string {
  const home = homeFor(role);
  if (!next || !next.startsWith("/") || next.startsWith("//")) return home;
  const owner = roleForPath(next);
  if (owner === role) return next;
  if (owner === null && role === "customer") {
    const m = next.match(/^\/(products|stores)\/(\d+)/);
    if (m) return `/app/${m[1]}/${m[2]}`;
  }
  return home;
}

/*
 * Session rules
 *  - The session is an httpOnly cookie; the server is the only source of truth for who is logged in.
 *  - Logout ends the session on the server (the token is deny-listed) and then wipes every cached
 *    query, so nothing from the previous account can be shown again.
 *  - Device data tied to an account (the selected store) is cleared on every login and logout.
 *  - Other open tabs are told about logins and logouts, and any tab re-checks the session when it
 *    becomes visible or is restored from the back/forward cache, so two tabs never act as different users.
 */
const CHANNEL = "ss-auth";
/** Messages carry the sending tab's id: a BroadcastChannel also hears messages sent from its own tab. */
const TAB_ID = Math.random().toString(36).slice(2);
/**
 * Set when this tab logs out on purpose, cleared by the next login. Clearing the session makes the
 * dashboard's route guard redirect before the logout handler can, and the guard would add
 * ?next=<the page you left>. After a deliberate logout that link is wrong (the next person to log in may
 * be someone else), so the guard sends plain /login instead.
 */
let loggedOutOnPurpose = false;
export const wasLoggedOutOnPurpose = () => loggedOutOnPurpose;
const ACCOUNT_KEYS = ["ss.activeStore", "ss.recent"];
const clearAccountStorage = () => ACCOUNT_KEYS.forEach((k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } });

function announce(type: "login" | "logout", userId?: number) {
  try { const ch = new BroadcastChannel(CHANNEL); ch.postMessage({ type, userId, tab: TAB_ID }); ch.close(); } catch { /* old browsers */ }
}

/**
 * Drop every cached query that belongs to an account, but keep the ["me"] query itself.
 * queryClient.clear() would also delete ["me"]: AuthProvider's useQuery stays subscribed to the deleted
 * query, so it keeps reporting the old value (null) and the route guards bounce a freshly logged-in
 * user back to /login. This was the cause of "login sends me back instead of to my dashboard".
 */
function forgetAccountData(qc: QueryClient, me: Me | null) {
  qc.cancelQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  qc.getMutationCache().clear();
  clearAccountStorage();
  qc.setQueryData(["me"], me);
}

async function fetchMe(): Promise<Me | null> {
  try {
    return (await api.get<Me>(identity("/me"), { headers: { "Cache-Control": "no-cache" } })).data;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 5 * 60_000, retry: false });

  const setMe = useCallback((me: Me) => qc.setQueryData(["me"], me), [qc]);

  /** Forget everything cached for the current account and load whoever the server says is logged in now. */
  const resync = useCallback(async () => {
    const current = qc.getQueryData<Me | null>(["me"]);
    const stamp = qc.getQueryState(["me"])?.dataUpdatedAt;
    const fresh = await fetchMe();
    // A login or logout in this tab finished while we were asking: its answer is newer than ours.
    if (qc.getQueryState(["me"])?.dataUpdatedAt !== stamp) return;
    if ((current?.user.id ?? null) !== (fresh?.user.id ?? null)) forgetAccountData(qc, fresh);
    else qc.setQueryData(["me"], fresh);
  }, [qc]);

  const login = useCallback(async (email: string, password: string) => {
    const me = (await api.post<Me>(identity("/auth/login"), { email, password })).data;
    loggedOutOnPurpose = false;
    forgetAccountData(qc, me);
    announce("login", me.user.id);
    return me;
  }, [qc]);

  const logout = useCallback(async () => {
    // If the server can't be reached the session is still alive there, so say so instead of
    // pretending: otherwise the next page load would quietly bring the old account back.
    await api.post(identity("/auth/logout"));
    loggedOutOnPurpose = true;
    forgetAccountData(qc, null);
    announce("logout");
  }, [qc]);

  /** Re-issue the token with fresh claims (plan change, new store, approval). */
  const refresh = useCallback(async () => {
    const me = (await api.post<Me>(identity("/auth/refresh"))).data;
    qc.setQueryData(["me"], me);
  }, [qc]);

  useEffect(() => {
    // Another tab logged in or out.
    let ch: BroadcastChannel | undefined;
    try { ch = new BroadcastChannel(CHANNEL); ch.onmessage = (e: MessageEvent<{ tab?: string }>) => { if (e.data?.tab !== TAB_ID) void resync(); }; } catch { /* ignore */ }
    // Back to this tab, or this page restored from the back/forward cache after a logout.
    const onVisible = () => { if (document.visibilityState === "visible") void resync(); };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void resync(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onShow);
    // A request rejected because the session ended (logged out elsewhere, expired): drop the stale user.
    const id = api.interceptors.response.use(undefined, (err) => {
      const url: string = err?.config?.url ?? "";
      if (err?.response?.status === 401 && !url.includes("/auth/") && !url.endsWith("/me") && qc.getQueryData(["me"])) {
        forgetAccountData(qc, null);
      }
      return Promise.reject(err);
    });
    return () => {
      ch?.close();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
      api.interceptors.response.eject(id);
    };
  }, [qc, resync]);

  const value = useMemo(() => ({ me: data ?? null, loading: isLoading, login, logout, refresh, setMe }), [data, isLoading, login, logout, refresh, setMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
