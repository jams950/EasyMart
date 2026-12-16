import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, identity } from "@/services/api";
import type { Store } from "@/types";

const KEY = "ss.activeStore";

/** Business owners can manage several stores; this tracks which one is selected. */
export function useStores() {
  return useQuery({ queryKey: ["my-stores"], queryFn: () => get<Store[]>(identity("/business/stores")) });
}

export function useActiveStore() {
  const { data: stores, isLoading } = useStores();
  const [id, setId] = useState<number | null>(() => Number(localStorage.getItem(KEY)) || null);
  useEffect(() => {
    if (stores?.length && !stores.some((s) => s.id === id)) setId(stores[0]!.id);
  }, [stores, id]);
  useEffect(() => { if (id) localStorage.setItem(KEY, String(id)); }, [id]);
  const store = stores?.find((s) => s.id === id) ?? null;
  return { stores: stores ?? [], store, storeId: store?.id ?? null, setStoreId: setId, isLoading };
}
