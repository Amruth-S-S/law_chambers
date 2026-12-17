"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, clean, errMsg } from "@/lib/api";
import type { Client } from "@/lib/types";
import { MasterOptions } from "./MasterSelect";
import { Button, Field, Panel, useToast } from "./ui";

const FIELDS = ["name", "client_type", "contact_person", "phone", "alt_phone", "email", "address", "city", "state", "pincode", "occupation", "gstin", "pan", "aadhaar", "notes"] as const;
type F = Record<(typeof FIELDS)[number], string>;

export function ClientForm({ existing }: { existing?: Client }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<F>(() => {
    const o = {} as F;
    for (const k of FIELDS) o[k] = (existing?.[k] as string) || "";
    if (!o.client_type) o.client_type = "individual";
    if (!o.state && !existing) o.state = "Karnataka";
    return o;
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof F) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const org = f.client_type !== "individual"; // every type except "individual" is an organisation

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const saved = existing
        ? await api<Client>(`/clients/${existing.id}`, { method: "PUT", body: clean(f) })
        : await api<Client>("/clients", { body: clean(f) });
      toast(existing ? "Client updated" : "Client added");
      router.push(`/clients/${saved.id}`);
    } catch (e2) {
      setErr(errMsg(e2));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {err && <p className="rounded-md bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">{err}</p>}
      <Panel title="Client">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Client type" required hint="Add more types under Masters → Client types">
            <select className="input" value={f.client_type} onChange={set("client_type")} required>
              <MasterOptions master="client_types" current={f.client_type} />
            </select>
          </Field>
          <Field label={org ? "Organisation name" : "Full name"} required className="sm:col-span-2">
            <input className="input" value={f.name} onChange={set("name")} required />
          </Field>
          {org ? (
            <Field label="Contact person">
              <input className="input" value={f.contact_person} onChange={set("contact_person")} />
            </Field>
          ) : (
            <Field label="Occupation">
              <input className="input" value={f.occupation} onChange={set("occupation")} />
            </Field>
          )}
          <Field label="Mobile">
            <input className="input" type="tel" value={f.phone} onChange={set("phone")} />
          </Field>
          <Field label="Other phone">
            <input className="input" type="tel" value={f.alt_phone} onChange={set("alt_phone")} />
          </Field>
          <Field label="E-mail">
            <input className="input" type="email" value={f.email} onChange={set("email")} />
          </Field>
        </div>
      </Panel>
      <Panel title="Address">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Address" className="sm:col-span-3">
            <textarea className="input" rows={2} value={f.address} onChange={set("address")} />
          </Field>
          <Field label="City">
            <input className="input" value={f.city} onChange={set("city")} />
          </Field>
          <Field label="State">
            <input className="input" value={f.state} onChange={set("state")} />
          </Field>
          <Field label="PIN code">
            <input className="input num" value={f.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={10} />
          </Field>
        </div>
      </Panel>
      <Panel title="Tax and identity">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="GSTIN" hint="Printed on invoices">
            <input className="input uppercase" value={f.gstin} onChange={set("gstin")} maxLength={20} placeholder="29ABCDE1234F1Z5" />
          </Field>
          <Field label="PAN number" hint="10 characters">
            <input className="input uppercase" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} placeholder="ABCDE1234F" />
          </Field>
          <Field label="Aadhaar number" hint="12 digits">
            <input className="input num" value={f.aadhaar} onChange={(e) => setF({ ...f, aadhaar: e.target.value.replace(/[^0-9 ]/g, "") })} inputMode="numeric" maxLength={14} placeholder="1234 5678 9012" />
          </Field>
          <Field label="Notes" className="sm:col-span-3">
            <textarea className="input" rows={2} value={f.notes} onChange={set("notes")} placeholder="Referred by, preferred contact time, language…" />
          </Field>
        </div>
      </Panel>
      <div className="flex justify-end gap-2">
        <Button onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>{existing ? "Save changes" : "Add client"}</Button>
      </div>
    </form>
  );
}
