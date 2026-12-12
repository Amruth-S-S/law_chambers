"use client";

import { useState } from "react";
import { api, errMsg } from "@/lib/api";
import type { MasterInfo, MasterItem } from "@/lib/masters";
import { Button, Checkbox, Field, Modal, useToast } from "./ui";

type Form = { label: string; value: string; sort_order: string; is_active: boolean };

/** Add (item = null) or edit one item of a master. */
export function MasterItemModal({ info, item, nextOrder, onClose, onSaved }: {
  info: MasterInfo;
  item: MasterItem | null; // null = add
  nextOrder: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState<Form>(() => ({
    label: item?.label || "",
    value: item?.value || "",
    sort_order: String(item ? item.sort_order : nextOrder),
    is_active: item ? item.is_active : true,
  }));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isCode = info.kind === "code";

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!f.label.trim()) return setErr("Enter a name");
    setBusy(true);
    setErr(null);
    const body = { label: f.label, value: isCode && !item ? f.value || null : undefined, sort_order: Number(f.sort_order) || 0, is_active: f.is_active };
    try {
      if (item) await api(`/masters/${info.key}/${item.id}`, { method: "PUT", body });
      else await api(`/masters/${info.key}`, { body });
      toast(item ? "Saved" : `Added to ${info.label}`);
      onSaved();
    } catch (e2) {
      setErr(errMsg(e2));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={item ? `Edit ${item.label}` : `Add to ${info.label}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save()} loading={busy}>{item ? "Save" : "Add"}</Button>
        </>
      }
    >
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2"
          hint={!isCode && item && item.used_count > 0 ? `Renaming also updates the ${item.used_count} record(s) that use it.` : undefined}>
          <input className="input" value={f.label} maxLength={isCode ? 200 : info.max_length} onChange={(e) => setF({ ...f, label: e.target.value })} required />
        </Field>
        {isCode && (
          <Field label="Code" hint={item ? "Stored in records, so it cannot be changed." : "Optional. Made from the name if left blank."}>
            <input className="input font-mono text-sm" value={f.value} maxLength={info.max_length} readOnly={!!item}
              onChange={(e) => setF({ ...f, value: e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, "_") })} placeholder="e.g. demand_draft" />
          </Field>
        )}
        <Field label="Display order" hint="Lower numbers show first">
          <input className="input num" type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Checkbox checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })}>Active (shown in dropdowns)</Checkbox>
        </div>
        {err && <p className="text-sm text-tape sm:col-span-2" role="alert">{err}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
