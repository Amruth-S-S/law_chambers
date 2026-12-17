"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, clean, errMsg } from "@/lib/api";
import type { CaseDetail, Party, Ref } from "@/lib/types";
import { CASE_STATUSES, PRIORITIES } from "@/lib/types";
import { MasterOptions } from "./MasterSelect";
import { ClientMultiPicker, UserSelect } from "./pickers";
import { Button, Checkbox, Field, Options, Panel, useToast } from "./ui";

type FormState = {
  case_number: string; case_year: string; case_type: string; title: string; court_name: string; court_location: string;
  court_hall: string; judge: string; cnr_number: string; filing_date: string; efiling_date: string; client_role: string; status: string;
  stage: string; priority: string; opposing_counsel: string; description: string; disposal_date: string;
  disposal_nature: string; assigned_to_id: number | null; next_hearing_date: string; next_hearing_purpose: string;
};

function initial(c?: CaseDetail): FormState {
  return {
    case_number: c?.case_number || "", case_year: c?.case_year ? String(c.case_year) : String(new Date().getFullYear()),
    case_type: c?.case_type || "", title: c?.title || "", court_name: c?.court_name || "",
    court_location: c?.court_location || "", court_hall: c?.court_hall || "", judge: c?.judge || "",
    cnr_number: c?.cnr_number || "", filing_date: c?.filing_date || "", efiling_date: c?.efiling_date || "", client_role: c?.client_role || "",
    status: c?.status || "active", stage: c?.stage || "", priority: c?.priority || "normal",
    opposing_counsel: c?.opposing_counsel || "", description: c?.description || "",
    disposal_date: c?.disposal_date || "", disposal_nature: c?.disposal_nature || "",
    assigned_to_id: c?.assigned_to?.id ?? null, next_hearing_date: "", next_hearing_purpose: "",
  };
}

const blankParty = (type = "petitioner"): Party => ({ party_type: type, name: "", advocate_name: "", is_our_client: false });

export function CaseForm({ existing, presetClient }: { existing?: CaseDetail; presetClient?: Ref | null }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<FormState>(() => initial(existing));
  const [parties, setParties] = useState<Party[]>(
    existing?.parties.length ? existing.parties : [blankParty("petitioner"), blankParty("respondent")],
  );
  const [clients, setClients] = useState<Ref[]>(existing?.clients || (presetClient ? [presetClient] : []));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const setParty = (i: number, patch: Partial<Party>) => setParties(parties.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const body = {
      ...clean(f),
      case_year: f.case_year ? Number(f.case_year) : null,
      client_ids: clients.map((c) => c.id),
      parties: parties.filter((p) => p.name.trim()).map((p) => clean({ ...p, id: undefined })),
    };
    if (existing) {
      delete (body as Record<string, unknown>).next_hearing_date;
      delete (body as Record<string, unknown>).next_hearing_purpose;
    }
    try {
      const saved = existing
        ? await api<CaseDetail>(`/cases/${existing.id}`, { method: "PUT", body })
        : await api<CaseDetail>("/cases", { body });
      toast(existing ? "Case updated" : "Case registered");
      router.push(`/cases/${saved.id}`);
    } catch (e2) {
      setErr(errMsg(e2));
      setBusy(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const closed = f.status === "disposed" || f.status === "closed";

  return (
    <form onSubmit={submit} className="space-y-5">
      {err && <p className="rounded-md bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">{err}</p>}

      <Panel title="Court and case number">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Case number" required hint="As in the court records, e.g. O.S. 1234/2025">
            <input className="input" value={f.case_number} onChange={set("case_number")} required />
          </Field>
          <Field label="Year">
            <input className="input num" type="number" min={1900} max={2200} value={f.case_year} onChange={set("case_year")} />
          </Field>
          <Field label="Case type" className="lg:col-span-2">
            <select className="input" value={f.case_type} onChange={set("case_type")}>
              <MasterOptions master="case_types" blank="Choose case type" current={f.case_type} />
            </select>
          </Field>
          <Field label="Court" required className="sm:col-span-2" hint="Missing a court? Add it under Masters → Courts">
            <select className="input" value={f.court_name} onChange={set("court_name")} required>
              <MasterOptions master="courts" blank="Choose court" current={f.court_name} />
            </select>
          </Field>
          <Field label="Court hall">
            <input className="input" value={f.court_hall} onChange={set("court_hall")} placeholder="e.g. CCH-10" />
          </Field>
          <Field label="Place / district">
            <input className="input" value={f.court_location} onChange={set("court_location")} />
          </Field>
          <Field label="Judge / bench">
            <input className="input" value={f.judge} onChange={set("judge")} />
          </Field>
          <Field label="CNR number" hint="16-character eCourts number">
            <input className="input uppercase" value={f.cnr_number} onChange={set("cnr_number")} maxLength={30} />
          </Field>
          <Field label="Filing date">
            <input className="input" type="date" value={f.filing_date} onChange={set("filing_date")} />
          </Field>
          <Field label="E-filing date">
            <input className="input" type="date" value={f.efiling_date} onChange={set("efiling_date")} />
          </Field>
        </div>
      </Panel>

      <Panel title="Parties">
        <div className="space-y-3">
          {parties.map((p, i) => (
            <div key={i} className="grid items-end gap-3 rounded-md border border-rule p-3 sm:grid-cols-[150px_1fr_1fr_auto]">
              <Field label="Side">
                <select className="input" value={p.party_type} onChange={(e) => setParty(i, { party_type: e.target.value })}>
                  <MasterOptions master="party_types" current={p.party_type} />
                </select>
              </Field>
              <Field label="Name">
                <input className="input" value={p.name} onChange={(e) => setParty(i, { name: e.target.value })} />
              </Field>
              <Field label="Their advocate">
                <input className="input" value={p.advocate_name || ""} onChange={(e) => setParty(i, { advocate_name: e.target.value })} />
              </Field>
              <div className="flex items-center gap-3 pb-2">
                <Checkbox checked={p.is_our_client} onChange={(v) => setParty(i, { is_our_client: v })}>Our client</Checkbox>
                <button type="button" onClick={() => setParties(parties.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:text-tape" aria-label="Remove party">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
          <Button size="sm" variant="ghost" onClick={() => setParties([...parties, blankParty("respondent")])}>
            <Plus className="size-4" aria-hidden /> Add party
          </Button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Cause title" hint="Leave blank to build it from the parties (A vs B & Ors.)">
            <input className="input" value={f.title} onChange={set("title")} />
          </Field>
          <Field label="Opposite counsel">
            <input className="input" value={f.opposing_counsel} onChange={set("opposing_counsel")} />
          </Field>
        </div>
      </Panel>

      <Panel title="Our client">
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <Field label="Clients in this case" hint="A case can have more than one client">
            <ClientMultiPicker value={clients} onChange={setClients} />
          </Field>
          <Field label="We appear for the">
            <select className="input" value={f.client_role} onChange={set("client_role")}>
              <MasterOptions master="party_types" blank="Choose side" current={f.client_role} />
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title="Status and handling">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Status">
            <select className="input" value={f.status} onChange={set("status")}>
              <Options values={CASE_STATUSES} />
            </select>
          </Field>
          <Field label="Stage">
            <select className="input" value={f.stage} onChange={set("stage")}>
              <MasterOptions master="case_stages" blank="Choose stage" current={f.stage} />
            </select>
          </Field>
          <Field label="Priority">
            <select className="input" value={f.priority} onChange={set("priority")}>
              <Options values={PRIORITIES} />
            </select>
          </Field>
          <Field label="Advocate">
            <UserSelect value={f.assigned_to_id} onChange={(v) => setF({ ...f, assigned_to_id: v })} blank="Select advocate" />
          </Field>
          {closed && (
            <>
              <Field label="Disposal date">
                <input className="input" type="date" value={f.disposal_date} onChange={set("disposal_date")} />
              </Field>
              <Field label="Result" className="sm:col-span-2 lg:col-span-3">
                <input className="input" value={f.disposal_nature} onChange={set("disposal_nature")} placeholder="e.g. Decreed with costs, Dismissed, Compromised" />
              </Field>
            </>
          )}
          <Field label="Case summary" className="sm:col-span-2 lg:col-span-4">
            <textarea className="input" rows={3} value={f.description} onChange={set("description")} placeholder="Facts, reliefs sought, important dates" />
          </Field>
        </div>
      </Panel>

      {!existing && (
        <Panel title="Next hearing">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date">
              <input className="input" type="date" value={f.next_hearing_date} onChange={set("next_hearing_date")} />
            </Field>
            <Field label="Purpose">
              <select className="input" value={f.next_hearing_purpose} onChange={set("next_hearing_purpose")}>
                <MasterOptions master="hearing_purposes" blank="Choose purpose" current={f.next_hearing_purpose} />
              </select>
            </Field>
          </div>
        </Panel>
      )}

      <div className="flex justify-end gap-2">
        <Button onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>{existing ? "Save changes" : "Register case"}</Button>
      </div>
    </form>
  );
}
