"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg, qs } from "./api";

type Query = Record<string, string | number | boolean | null | undefined>;

/** Fetch JSON from the API; refetches when path/query change. Pass path=null to skip. */
export function useApi<T>(path: string | null, query?: Query) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const key = path ? path + qs(query) : null;
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!key) return;
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api<T>(key);
      if (mine === seq.current) setData(res);
    } catch (e) {
      if (mine === seq.current) setError(errMsg(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

/** Debounce a changing value (e.g. a search box). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
