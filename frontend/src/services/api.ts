import axios, { AxiosError } from "axios";

/**
 * One axios instance for every backend service. All services sit behind the same
 * origin (nginx in production, the Vite proxy in development) under /api/<service>.
 * Authentication uses the httpOnly cookie set by the Identity Service, so the token
 * is never readable from JavaScript.
 */
export const api = axios.create({ baseURL: "/api", withCredentials: true, timeout: 20000 });

export const identity = (p: string) => `/identity${p}`;
export const catalog = (p: string) => `/catalog${p}`;
export const inventory = (p: string) => `/inventory${p}`;
export const orders = (p: string) => `/orders${p}`;
export const analytics = (p: string) => `/analytics${p}`;

export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const e = err as AxiosError<{ detail?: unknown; errors?: { field: string; message: string }[] }>;
  const data = e?.response?.data;
  if (data?.errors?.length) return data.errors.map((x) => `${x.field ? x.field + ": " : ""}${x.message}`).join(" · ");
  const d = data?.detail as unknown;
  if (typeof d === "string") return d;
  if (d && typeof d === "object" && "message" in d) return String((d as { message: string }).message);
  if (e?.response?.status === 503) return "A service is temporarily unavailable. Please retry in a moment.";
  // The Vite dev proxy / nginx answers 500/502/504 with no JSON body when the backend
  // service behind it isn't running.
  if (e?.response && e.response.status >= 500 && !d)
    return "The StockSync server isn't responding. Make sure the backend services are running (see README → Local development).";
  if (e?.code === "ERR_NETWORK") return "Cannot reach StockSync. Check your connection.";
  return fallback;
}

export const get = async <T,>(url: string, params?: object) => (await api.get<T>(url, { params })).data;
export const post = async <T,>(url: string, body?: unknown) => (await api.post<T>(url, body)).data;
export const patch = async <T,>(url: string, body?: unknown) => (await api.patch<T>(url, body)).data;
export const put = async <T,>(url: string, body?: unknown) => (await api.put<T>(url, body)).data;
export const del = async <T,>(url: string) => (await api.delete<T>(url)).data;
