"use client";

import { useEffect, useState } from "react";
import { api, clean, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { CaseDetail, CaseLookup, ClientLookup, Hearing } from "@/lib/types";
import { CASE_STATUSES } from "@/lib/types";
import { UserSelect, type CaseRef } from "./pickers";
import { MasterOptions } from "./MasterSelect";
import { Button, Field, Modal, Options, useToast } from "./ui";

/** Record what happened at a hearing and schedule the next date. */
export function RecordHearingModal({ hearing, onClose, onSaved }: {
  hearing: Hearing | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({ status: "adjourned", outcome: "", next_hearing_date: "", next_purpose: "", case_stage: "", case_status: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (hearing)
      setF({ status: "adjourned", outcome: hearing.outcome || "", next_hearing_date: "", next_purpose: hearing.purpose || "",
        case_stage: hearing.case.stage || "", case_status: "" });
    setErr(null);
  }, [hearing]);

  if (!hearing) return null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/hearings/${hearing.id}/record`, { body: clean(f) });
      toast(f.next_hearing_date ? `Saved. Next date ${fmtDate(f.next_hearing_date)}` : "Hearing updated");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title="Record hearing"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Save hearing</Button>
        </>
      }
    >
      <div className="mb-4 rounded-md bg-paper px-3 py-2 text-sm">
        <div className="font-medium">{hearing.case.case_number}</div>
        <div className="text-muted">{hearing.case.title}</div>
        <div className="text-muted">{fmtDate(hearing.hearing_date, { weekday: "short" })}, {hearing.case.court_name}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What happened" required>
          <select className="input" value={f.status} onChange={set("status")}>
            <option value="adjourned">Adjourned</option>
            <option value="held">Heard / proceeded</option>
            <option value="cancelled">Not taken up / cancelled</option>
          </select>
        </Field>
        <Field label="Case stage now">
          <select className="input" value={f.case_stage} onChange={set("case_stage")}>
            <MasterOptions master="case_stages" blank="Keep current stage" current={f.case_stage} />
          </select>
        </Field>
        <Field label="Proceedings / order" className="sm:col-span-2">
          <textarea className="input" rows={3} value={f.outcome} onChange={set("outcome")} placeholder="Brief note of what happened in court" />
        </Field>
        <Field label="Next hearing date">
          <input className="input" type="date" value={f.next_hearing_date} min={hearing.hearing_date} onChange={set("next_hearing_date")} />
        </Field>
        <Field label="Next date is for">
          <select className="input" value={f.next_purpose} onChange={set("next_purpose")}>
            <MasterOptions master="hearing_purposes" blank="Choose purpose" current={f.next_purpose} />
          </select>
        </Field>
        <Field label="Change case status" hint="Leave as is unless the case was disposed, stayed, etc." className="sm:col-span-2">
          <select className="input" value={f.case_status} onChange={set("case_status")}>
            <Options values={CASE_STATUSES} blank="Keep current status" />
          </select>
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

/** Create a hearing: client → case → advocate, court (from the case), judge, date and purpose. */
export function AddHearingModal({ open, caseRef, defaultDate, onClose, onSaved }: {
  open: boolean;
  caseRef?: CaseRef | null;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [clientId, setClientId] = useState<number | null>(null);
  const [caseId, setCaseId] = useState<number | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [advocateId, setAdvocateId] = useState<number | null>(null);
  const [f, setF] = useState({ judge: "", hearing_date: "", purpose: "" });
  const [clients, setClients] = useState<ClientLookup[] | null>(null);
  const [cases, setCases] = useState<CaseLookup[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fixed = !!caseRef; // opened from a case page: client and case are already known

  useEffect(() => {
    if (!open) return;
    setClientId(null);
    setCaseId(caseRef?.id ?? null);
    setDetail(null);
    setAdvocateId(null);
    setF({ judge: "", hearing_date: defaultDate || "", purpose: "" });
    setErr(null);
    setBusy(false);
    if (!caseRef) api<ClientLookup[]>("/clients/lookup", { query: { limit: 1000 } }).then(setClients).catch((e) => setErr(errMsg(e)));
  }, [open, caseRef, defaultDate]);

  // cases of the chosen client
  useEffect(() => {
    setCases(null);
    if (!open || fixed || !clientId) return;
    api<CaseLookup[]>("/cases/lookup", { query: { client_id: clientId } }).then(setCases).catch((e) => setErr(errMsg(e)));
  }, [open, fixed, clientId]);

  // the chosen case fills court, judge and advocate
  useEffect(() => {
    setDetail(null);
    if (!open || !caseId) return;
    api<CaseDetail>(`/cases/${caseId}`)
      .then((c) => {
        setDetail(c);
        setAdvocateId(c.assigned_to?.id ?? null);
        setF((cur) => ({ ...cur, judge: c.judge || "" }));
      })
      .catch((e) => setErr(errMsg(e)));
  }, [open, caseId]);

  const save = async () => {
    if (!caseId) return setErr(fixed ? "Case not loaded" : clientId ? "Select the case" : "Select the client");
    if (!f.hearing_date) return setErr("Choose the hearing date");
    setBusy(true);
    setErr(null);
    try {
      await api("/hearings", {
        body: { case_id: caseId, advocate_id: advocateId, judge: f.judge || null, hearing_date: f.hearing_date, purpose: f.purpose || null },
      });
      toast("Hearing created");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Create hearing"
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Create hearing</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client name" required={!fixed}>
          {fixed ? (
            <input className="input" value={detail ? detail.clients.map((c) => c.name).join(", ") || "—" : "…"} readOnly disabled />
          ) : (
            <select
              className="input"
              value={clientId ?? ""}
              onChange={(e) => {
                setClientId(e.target.value ? Number(e.target.value) : null);
                setCaseId(null);
              }}
              disabled={!clients}
            >
              <option value="">{clients ? "Select client" : "Loading clients…"}</option>
              {(clients || []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Case number" required={!fixed} hint={!fixed && clientId && cases && !cases.length ? "This client has no cases yet" : undefined}>
          {fixed ? (
            <input className="input" value={caseRef!.case_number} readOnly disabled />
          ) : (
            <select className="input" value={caseId ?? ""} onChange={(e) => setCaseId(e.target.value ? Number(e.target.value) : null)} disabled={!clientId || !cases}>
              <option value="">{!clientId ? "Select a client first" : !cases ? "Loading cases…" : "Select case"}</option>
              {(cases || []).map((c) => (
                <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Advocate">
          <UserSelect value={advocateId} onChange={setAdvocateId} blank="Select advocate" />
        </Field>
        <Field label="Court name" hint="Comes from the case">
          <input className="input" value={detail?.court_name || "—"} readOnly disabled />
        </Field>
        <Field label="Judge name" hint="Missing a judge? Add it under Masters → Judges">
          <select className="input" value={f.judge} onChange={(e) => setF({ ...f, judge: e.target.value })}>
            <MasterOptions master="judges" blank="Select judge" current={f.judge} />
          </select>
        </Field>
        <Field label="Hearing date" required>
          <input className="input" type="date" value={f.hearing_date} onChange={(e) => setF({ ...f, hearing_date: e.target.value })} />
        </Field>
        <Field label="Purpose of hearing" className="sm:col-span-2">
          <select className="input" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
            <MasterOptions master="hearing_purposes" blank="Select purpose" current={f.purpose} />
          </select>
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}
