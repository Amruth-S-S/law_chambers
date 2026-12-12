"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { api, clean, errMsg } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtINR, label } from "@/lib/format";
import type { DocRequest, Meeting, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { UploadModal } from "./documents";
import { CasePicker, type CaseRef } from "./pickers";
import { MasterOptions } from "./MasterSelect";
import { Badge, Button, Empty, Field, Modal, StatusBadge, cx, useConfirm, useToast } from "./ui";

function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/* ------------------------------------------------------------------ meetings */
export function MeetingModal({ open, client, meeting, onClose, onSaved }: {
  open: boolean;
  client: Ref;
  meeting?: Meeting | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({ meeting_at: "", mode: "in_person", subject: "", notes: "", follow_up_date: "", consultation_fee: "" });
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF({
      meeting_at: meeting?.meeting_at?.slice(0, 16) || nowLocal(), mode: meeting?.mode || "in_person",
      subject: meeting?.subject || "", notes: meeting?.notes || "", follow_up_date: meeting?.follow_up_date || "",
      consultation_fee: meeting?.consultation_fee != null ? String(meeting.consultation_fee) : "",
    });
    setKase(meeting?.case_id ? { id: meeting.case_id, case_number: meeting.case_number || "" } : null);
    setErr(null);
  }, [open, meeting]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    const body = clean({ ...f, case_id: kase?.id ?? null, consultation_fee: f.consultation_fee ? Number(f.consultation_fee) : null });
    try {
      if (meeting) await api(`/meetings/${meeting.id}`, { method: "PUT", body });
      else await api(`/clients/${client.id}/meetings`, { body });
      toast(meeting ? "Meeting updated" : "Meeting recorded");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={meeting ? "Edit meeting" : "Record meeting or consultation"} onClose={onClose} wide footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy}>Save meeting</Button>
      </>
    }>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Subject" required className="sm:col-span-3">
          <input className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. First consultation on property dispute" />
        </Field>
        <Field label="When" required>
          <input className="input" type="datetime-local" value={f.meeting_at} onChange={(e) => setF({ ...f, meeting_at: e.target.value })} />
        </Field>
        <Field label="How">
          <select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            <MasterOptions master="meeting_modes" current={f.mode} />
          </select>
        </Field>
        <Field label="Consultation fee (₹)">
          <input className="input num" type="number" min={0} step="0.01" value={f.consultation_fee} onChange={(e) => setF({ ...f, consultation_fee: e.target.value })} />
        </Field>
        <Field label="Notes" className="sm:col-span-3">
          <textarea className="input" rows={5} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Facts narrated, documents shown, advice given, instructions received" />
        </Field>
        <Field label="Related case" className="sm:col-span-2">
          <CasePicker value={kase} onChange={setKase} clientId={client.id} />
        </Field>
        <Field label="Follow up on">
          <input className="input" type="date" value={f.follow_up_date} onChange={(e) => setF({ ...f, follow_up_date: e.target.value })} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function MeetingList({ meetings, client, onChanged }: { meetings: Meeting[]; client: Ref; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [editing, setEditing] = useState<Meeting | null>(null);
  const remove = async (m: Meeting) => {
    if (!(await ask(`Delete the meeting "${m.subject}"?`))) return;
    try {
      await api(`/meetings/${m.id}`, { method: "DELETE" });
      toast("Meeting deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  if (!meetings.length) return <Empty title="No meetings recorded" />;
  return (
    <>
      <ul className="divide-y divide-rule">
        {meetings.map((m) => (
          <li key={m.id} className="flex gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{m.subject}</span>
                <Badge>{m.mode === "in_person" ? "In person" : label(m.mode)}</Badge>
                {m.case_id && <Link href={`/cases/${m.case_id}`} className="text-xs text-navy hover:underline">{m.case_number}</Link>}
              </div>
              <div className="text-xs text-muted">
                {fmtDateTime(m.meeting_at)}
                {m.created_by && <>, {m.created_by.name}</>}
                {m.consultation_fee != null && <>, fee {fmtINR(m.consultation_fee)}</>}
                {m.follow_up_date && <>, follow up {fmtDate(m.follow_up_date)}</>}
              </div>
              {m.notes && <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-soft">{m.notes}</p>}
            </div>
            {can("clients.edit") && (
              <div className="flex shrink-0 gap-0.5 self-start">
                <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" onClick={() => setEditing(m)} aria-label="Edit meeting"><Pencil className="size-4" /></button>
                <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(m)} aria-label="Delete meeting"><Trash2 className="size-4" /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <MeetingModal open={!!editing} client={client} meeting={editing} onClose={() => setEditing(null)} onSaved={onChanged} />
    </>
  );
}

/* ------------------------------------------------------------------ documents awaited from the client */
export function DocRequestModal({ open, client, onClose, onSaved }: { open: boolean; client: Ref; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ document_name: "", description: "", due_date: "" });
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setF({ document_name: "", description: "", due_date: "" });
      setKase(null);
      setErr(null);
    }
  }, [open]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/clients/${client.id}/document-requests`, { body: clean({ ...f, case_id: kase?.id ?? null }) });
      toast("Added to awaited documents");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} title="Document needed from client" onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy}>Add</Button>
      </>
    }>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Document" required className="sm:col-span-2">
          <input className="input" value={f.document_name} onChange={(e) => setF({ ...f, document_name: e.target.value })} placeholder="e.g. Original sale deed, Aadhaar copy, bank statement" />
        </Field>
        <Field label="Needed by">
          <input className="input" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
        </Field>
        <Field label="For case">
          <CasePicker value={kase} onChange={setKase} clientId={client.id} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function DocRequestList({ requests, onChanged, showClient = false }: { requests: DocRequest[]; onChanged: () => void; showClient?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [receiving, setReceiving] = useState<DocRequest | null>(null);

  const setStatus = async (r: DocRequest, status: string) => {
    try {
      await api(`/document-requests/${r.id}`, { method: "PUT", body: clean({ case_id: r.case_id, document_name: r.document_name, description: r.description, due_date: r.due_date, status }) });
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const remove = async (r: DocRequest) => {
    if (!(await ask(`Remove "${r.document_name}" from the list?`, { confirmLabel: "Remove" }))) return;
    try {
      await api(`/document-requests/${r.id}`, { method: "DELETE" });
      toast("Removed from the list");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!requests.length) return <Empty title="Nothing awaited from clients" />;
  return (
    <>
      <ul className="divide-y divide-rule">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cx("text-sm", r.status === "pending" ? "font-medium text-ink" : "text-muted")}>{r.document_name}</span>
                <StatusBadge status={r.status} overdue={r.is_overdue} />
              </div>
              <div className="text-xs text-muted">
                {showClient && <Link href={`/clients/${r.client_id}`} className="text-navy hover:underline">{r.client_name}</Link>}
                {showClient && (r.case_number || r.due_date) && ", "}
                {r.case_number && <Link href={`/cases/${r.case_id}`} className="hover:underline">{r.case_number}</Link>}
                {r.case_number && r.due_date && ", "}
                {r.status === "received" ? `received ${fmtDate(r.received_on)}` : r.due_date && `needed by ${fmtDate(r.due_date)}`}
              </div>
              {r.description && <p className="text-sm text-ink-soft">{r.description}</p>}
            </div>
            {can("clients.edit") && (
              <div className="flex shrink-0 items-center gap-1">
                {r.status === "pending" ? (
                  <>
                    {can("documents.edit") && <Button size="sm" onClick={() => setReceiving(r)}>Received, upload</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setStatus(r, "received")}>Mark received</Button>
                    <Button size="sm" variant="ghost" onClick={() => setStatus(r, "waived")}>Not needed</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setStatus(r, "pending")}>Reopen</Button>
                )}
                <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(r)} aria-label="Remove"><Trash2 className="size-4" /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <UploadModal
        open={!!receiving}
        requestId={receiving?.id}
        defaultTitle={receiving?.document_name}
        client={receiving ? { id: receiving.client_id, name: receiving.client_name || "" } : null}
        caseRef={receiving?.case_id ? { id: receiving.case_id, case_number: receiving.case_number || "" } : null}
        onClose={() => setReceiving(null)}
        onSaved={onChanged}
      />
    </>
  );
}
