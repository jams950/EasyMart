import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return (await api.get<Me>(identity("/me"))).data;
      } catch {
        return null;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const setMe = useCallback((me: Me) => qc.setQueryData(["me"], me), [qc]);

  const login = useCallback(async (email: string, password: string) => {
    const me = (await api.post<Me>(identity("/auth/login"), { email, password })).data;
    qc.clear();
    qc.setQueryData(["me"], me);
    return me;
  }, [qc]);

  const logout = useCallback(async () => {
    await api.post(identity("/auth/logout")).catch(() => undefined);
    qc.clear();
    qc.setQueryData(["me"], null);
  }, [qc]);

  /** Re-issue the token with fresh claims (plan change, new store, approval). */
  const refresh = useCallback(async () => {
    const me = (await api.post<Me>(identity("/auth/refresh"))).data;
    qc.setQueryData(["me"], me);
  }, [qc]);

  const value = useMemo(() => ({ me: data ?? null, loading: isLoading, login, logout, refresh, setMe }), [data, isLoading, login, logout, refresh, setMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
