"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Me, Settings } from "@/lib/types";

interface AuthState {
  me: Me | null;
  settings: Settings;
  can: (perm: string) => boolean;
  /** Whether the admin has given this user the menu (see Settings -> Menu access). */
  canMenu: (key: string) => boolean;
  reload: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  setMe: (me: Me) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [settings, setSettings] = useState<Settings>({});

  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>("/auth/me"));
    } catch {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
  }, []);

  const reloadSettings = useCallback(async () => {
    try {
      setSettings(await api<Settings>("/settings"));
    } catch {
      /* settings are cosmetic here */
    }
  }, []);

  useEffect(() => {
    reload();
    reloadSettings();
  }, [reload, reloadSettings]);

  const can = useCallback((perm: string) => !!me?.permissions.includes(perm), [me]);
  const canMenu = useCallback((key: string) => !me?.menus || me.menus.includes(key), [me]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  }, []);

  return <Ctx.Provider value={{ me, settings, can, canMenu, reload, reloadSettings, setMe, logout }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
