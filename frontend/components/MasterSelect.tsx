"use client";

import { label as humanize } from "@/lib/format";
import { type MasterKey, useMaster } from "@/lib/masters";

/**
 * <option>s for a master list. `current` keeps a record's saved value selectable even if the item
 * was later made inactive or removed from the master.
 */
export function MasterOptions({ master, blank, current }: { master: MasterKey; blank?: string; current?: string | null }) {
  const items = useMaster(master);
  const missing = current && !items.some((i) => i.value === current);
  return (
    <>
      {blank !== undefined && <option value="">{blank}</option>}
      {missing && <option value={current}>{/^[a-z0-9_]+$/.test(current) ? humanize(current) : current}</option>}
      {items.map((i) => (
        <option key={i.value} value={i.value}>
          {i.label}
        </option>
      ))}
    </>
  );
}

/** Label for a stored master value (falls back to a humanised code). */
export function useMasterLabel(master: MasterKey) {
  const items = useMaster(master);
  return (value?: string | null) => (value ? items.find((i) => i.value === value)?.label || humanize(value) : "");
}
