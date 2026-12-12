"use client";

import { useEffect, useState } from "react";
import { api, clean, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Hearing } from "@/lib/types";
import { CASE_STATUSES } from "@/lib/types";
import { CasePicker, type CaseRef } from "./pickers";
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

/** Schedule a hearing (optionally for a fixed case). */
export function AddHearingModal({ open, caseRef, defaultDate, onClose, onSaved }: {
  open: boolean;
  caseRef?: CaseRef | null;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [kase, setKase] = useState<CaseRef | null>(caseRef || null);
  const [f, setF] = useState({ hearing_date: defaultDate || "", hearing_time: "", purpose: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setKase(caseRef || null);
      setF({ hearing_date: defaultDate || "", hearing_time: "", purpose: "" });
      setErr(null);
    }
  }, [open, caseRef, defaultDate]);

  const save = async () => {
    if (!kase) return setErr("Choose a case");
    setBusy(true);
    setErr(null);
    try {
      await api("/hearings", { body: clean({ case_id: kase.id, ...f }) });
      toast("Hearing scheduled");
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
      title="Schedule hearing"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Schedule</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!caseRef && (
          <Field label="Case" required className="sm:col-span-2">
            <CasePicker value={kase} onChange={setKase} />
          </Field>
        )}
        <Field label="Date" required>
          <input className="input" type="date" value={f.hearing_date} onChange={(e) => setF({ ...f, hearing_date: e.target.value })} />
        </Field>
        <Field label="Time" hint="Optional, e.g. 11:00 AM">
          <input className="input" value={f.hearing_time} onChange={(e) => setF({ ...f, hearing_time: e.target.value })} />
        </Field>
        <Field label="Purpose" className="sm:col-span-2">
          <select className="input" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
            <MasterOptions master="hearing_purposes" blank="Choose purpose" current={f.purpose} />
          </select>
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}
