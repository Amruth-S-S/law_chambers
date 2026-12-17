"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

/** Keys of the user-managed dropdown lists (see backend services/masters.py). */
export type MasterKey =
  | "client_types" | "courts" | "judges" | "case_types" | "case_stages" | "hearing_purposes" | "party_types" | "document_categories"
  | "template_categories" | "task_categories" | "meeting_modes" | "payment_modes" | "expense_categories";

export type MasterOption = { value: string; label: string };
export type MasterOptions = Record<MasterKey, MasterOption[]>;

export type MasterInfo = {
  key: MasterKey; label: string; description: string; kind: "text" | "code"; max_length: number; count: number;
};

export type MasterItem = MasterOption & { id: number; sort_order: number; is_active: boolean; used_count: number };

/** Sidebar / overview order. Labels mirror the backend so the menu renders without a request. */
export const MASTER_MENU: { key: MasterKey; label: string }[] = [
  { key: "client_types", label: "Client types" },
  { key: "courts", label: "Courts" },
  { key: "judges", label: "Judges" },
  { key: "case_types", label: "Case types" },
  { key: "case_stages", label: "Case stages" },
  { key: "hearing_purposes", label: "Hearing purposes" },
  { key: "party_types", label: "Party sides" },
  { key: "document_categories", label: "Document types" },
  { key: "template_categories", label: "Template types" },
  { key: "task_categories", label: "Task types" },
  { key: "meeting_modes", label: "Meeting modes" },
  { key: "payment_modes", label: "Payment modes" },
  { key: "expense_categories", label: "Expense categories" },
];

// One shared fetch for every dropdown on the page; refreshed after a master is edited.
let cache: MasterOptions | null = null;
let inflight: Promise<MasterOptions> | null = null;
const listeners = new Set<(o: MasterOptions) => void>();

function load(): Promise<MasterOptions> {
  if (!inflight) {
    inflight = api<MasterOptions>("/masters/options")
      .then((o) => {
        cache = o;
        listeners.forEach((fn) => fn(o));
        return o;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Call after adding/editing/deleting master items so open dropdowns pick up the change. */
export function invalidateMasters() {
  cache = null;
  load().catch(() => {});
}

export function useMasterOptions(): MasterOptions | null {
  const [opts, setOpts] = useState<MasterOptions | null>(cache);
  useEffect(() => {
    listeners.add(setOpts);
    if (cache) setOpts(cache);
    else load().catch(() => {});
    return () => {
      listeners.delete(setOpts);
    };
  }, []);
  return opts;
}

export function useMaster(key: MasterKey): MasterOption[] {
  return useMasterOptions()?.[key] || [];
}
