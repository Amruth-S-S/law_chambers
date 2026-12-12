"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleCheck, MessageSquareText, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { api, clean, errMsg } from "@/lib/api";
import { fmtDateTime, relDay } from "@/lib/format";
import type { Page, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { MasterOptions, useMasterLabel } from "./MasterSelect";
import { CasePicker, ClientPicker, UserSelect, type CaseRef } from "./pickers";
import { useApi, useDebounced } from "@/lib/hooks";
import { Badge, Button, Empty, ErrorNote, Field, LinkButton, Loading, Modal, PageHeader, Pagination, cx, useConfirm, useToast } from "./ui";

export interface Appointment {
  id: number;
  title: string;
  person_name: string | null;
  phone: string | null;
  client: Ref | null;
  case: { id: number; case_number: string; title: string } | null;
  case_number: string | null;
  advocate: string | null;
  appointment_at: string;
  mode: string;
  location: string | null;
  notes: string | null;
  status: "scheduled" | "completed";
  completed_at: string | null;
  assigned_to: Ref | null;
  remark_count: number;
  last_remark: string | null;
}

export interface Remark {
  id?: number;
  name: string;
  remark_at: string;
  text: string;
}

/** Current local time as "YYYY-MM-DDTHH:MM" for datetime-local inputs. */
export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/* ------------------------------------------------------------------ add / edit */
export function AppointmentModal({ open, appointment, onClose, onSaved }: {
  open: boolean;
  appointment: Appointment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const blank = () => ({
    title: appointment?.title || "",
    person_name: appointment?.person_name || "",
    phone: appointment?.phone || "",
    case_number: appointment?.case_number || "",
    advocate: appointment?.advocate || "",
    appointment_at: appointment?.appointment_at?.slice(0, 16) || nowLocal(),
    mode: appointment?.mode || "in_person",
    location: appointment?.location || "",
    notes: appointment?.notes || "",
  });
  const [f, setF] = useState(blank);
  const [client, setClient] = useState<Ref | null>(null);
  const [caseRef, setCaseRef] = useState<CaseRef | null>(null);
  const [assignee, setAssignee] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(blank());
    setClient(appointment?.client || null);
    setCaseRef(appointment?.case || null);
    setAssignee(appointment?.assigned_to?.id ?? null);
    setErr(null);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, appointment]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!f.title.trim()) return setErr("Enter what the appointment is about");
    if (!client && !f.person_name.trim()) return setErr("Choose a client or enter the visitor's name");
    if (!f.appointment_at) return setErr("Choose the date and time");
    setBusy(true);
    setErr(null);
    const body = { ...clean(f), client_id: client?.id ?? null, case_id: caseRef?.id ?? null, assigned_to_id: assignee };
    try {
      if (appointment) await api(`/appointments/${appointment.id}`, { method: "PUT", body });
      else await api("/appointments", { body });
      toast(appointment ? "Appointment updated" : "Appointment added");
      onSaved();
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      wide
      title={appointment ? "Edit appointment" : "New appointment"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>{appointment ? "Save" : "Add appointment"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Purpose" required className="sm:col-span-2">
          <input className="input" value={f.title} onChange={set("title")} placeholder="e.g. First consultation, Document signing" />
        </Field>
        <Field label="Client" hint="Pick a saved client, or fill the visitor's name below">
          <ClientPicker value={client} onChange={setClient} />
        </Field>
        <Field label="Case (optional)" hint="Picking a case fills the case number">
          <CasePicker
            value={caseRef}
            onChange={(c) => {
              setCaseRef(c);
              if (c) setF((cur) => ({ ...cur, case_number: c.case_number }));
            }}
            clientId={client?.id}
          />
        </Field>
        <Field label="Case number">
          <input className="input" value={f.case_number} onChange={set("case_number")} placeholder="e.g. O.S. 1234/2025" />
        </Field>
        <Field label="Advocate" hint="Missing a name? Add it under Masters → Advocates">
          <select className="input" value={f.advocate} onChange={set("advocate")}>
            <MasterOptions master="advocates" blank="Choose advocate" current={f.advocate} />
          </select>
        </Field>
        <Field label="Visitor name" required={!client}>
          <input className="input" value={f.person_name} onChange={set("person_name")} placeholder={client ? "Optional" : "Name of the person"} />
        </Field>
        <Field label="Phone">
          <input className="input" type="tel" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Date and time" required>
          <input className="input" type="datetime-local" value={f.appointment_at} onChange={set("appointment_at")} />
        </Field>
        <Field label="How">
          <select className="input" value={f.mode} onChange={set("mode")}>
            <MasterOptions master="meeting_modes" current={f.mode} />
          </select>
        </Field>
        <Field label="Place">
          <input className="input" value={f.location} onChange={set("location")} placeholder="e.g. Chamber, Court canteen" />
        </Field>
        <Field label="With">
          <UserSelect value={assignee} onChange={setAssignee} blank="Anyone" />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea className="input" rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ remarks */
export function RemarksModal({ appointment, onClose, onSaved }: {
  appointment: Appointment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { me, can } = useAuth();
  const toast = useToast();
  const editable = can("appointments.edit");
  const myName = me?.user.name || "";
  const newRemark = (): Remark => ({ name: myName, remark_at: nowLocal(), text: "" });
  const [rows, setRows] = useState<Remark[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Remark[]>(`/appointments/${appointment.id}/remarks`)
      .then((r) => setRows(r.length ? r : editable ? [newRemark()] : []))
      .catch((e) => setErr(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointment.id]);

  const setRow = (i: number, patch: Partial<Remark>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!rows) return;
    const filled = rows.filter((r) => r.text.trim());
    if (rows.some((r) => !r.text.trim() && (r.id || r.name !== myName))) {
      return setErr("Write the remark in every box, or remove the empty ones");
    }
    setBusy(true);
    setErr(null);
    try {
      await api(`/appointments/${appointment.id}/remarks`, {
        method: "PUT",
        body: { remarks: filled.map((r) => ({ name: r.name || null, remark_at: r.remark_at || null, text: r.text })) },
      });
      toast(`Remarks saved (${filled.length})`);
      onSaved();
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };

  const who = appointment.client?.name || appointment.person_name;
  return (
    <Modal
      open
      wide
      title="Remarks"
      onClose={onClose}
      footer={
        editable ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={save} loading={busy} disabled={!rows}>Save remarks</Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="mb-4 rounded-md bg-paper px-3 py-2 text-sm">
        <div className="font-medium">{appointment.title}</div>
        <div className="text-muted">{who} · {fmtDateTime(appointment.appointment_at)}</div>
      </div>
      {!rows && !err && <Loading />}
      {rows && rows.length === 0 && <p className="py-4 text-center text-sm text-muted">No remarks yet.</p>}
      {rows && (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="relative rounded-lg border border-rule p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">Remark {i + 1}</span>
                {editable && (
                  <button
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    className="rounded p-1 text-muted hover:bg-tape-wash hover:text-tape"
                    aria-label={`Remove remark ${i + 1}`}
                    title="Remove"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name">
                  <input className="input" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} readOnly={!editable} placeholder="Who is writing this" />
                </Field>
                <Field label="Date and time">
                  <input className="input" type="datetime-local" value={r.remark_at.slice(0, 16)} onChange={(e) => setRow(i, { remark_at: e.target.value })} readOnly={!editable} />
                </Field>
                <Field label="Remark" required className="sm:col-span-2">
                  <textarea className="input" rows={3} value={r.text} onChange={(e) => setRow(i, { text: e.target.value })} readOnly={!editable} placeholder="What was discussed, next steps, documents asked for…" />
                </Field>
              </div>
            </div>
          ))}
          {editable && (
            <Button size="sm" variant="ghost" onClick={() => setRows([...rows, newRemark()])}>
              <Plus className="size-4" aria-hidden /> Add remark
            </Button>
          )}
        </div>
      )}
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ table */
export function AppointmentTable({ items, completed, onEdit, onChanged }: {
  items: Appointment[];
  completed?: boolean;
  onEdit: (a: Appointment) => void;
  onChanged: () => void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const modeLabel = useMasterLabel("meeting_modes");
  const [remarksFor, setRemarksFor] = useState<Appointment | null>(null);
  const editable = can("appointments.edit");

  const complete = async (a: Appointment) => {
    if (!(await ask(`Mark "${a.title}" as completed? It will move to Completed appointments.`, { confirmLabel: "Mark completed", danger: false }))) return;
    try {
      await api(`/appointments/${a.id}/complete`, { method: "POST" });
      toast("Moved to completed appointments");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const reopen = async (a: Appointment) => {
    if (!(await ask(`Move "${a.title}" back to upcoming appointments?`, { confirmLabel: "Reopen", danger: false }))) return;
    try {
      await api(`/appointments/${a.id}/reopen`, { method: "POST" });
      toast("Moved back to appointments");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const remove = async (a: Appointment) => {
    if (!(await ask(`Delete the appointment "${a.title}" and its remarks?`))) return;
    try {
      await api(`/appointments/${a.id}`, { method: "DELETE" });
      toast("Appointment deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!items.length) {
    return <Empty title={completed ? "No completed appointments" : "No upcoming appointments"}>{completed ? "Appointments you mark as completed appear here." : "Add an appointment to see it here."}</Empty>;
  }

  return (
    <>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{completed ? "Was on" : "When"}</th>
              <th>Purpose</th>
              <th>With</th>
              <th>How / where</th>
              {completed && <th>Completed</th>}
              <th>Remarks</th>
              <th className="w-40 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => {
              const overdue = !completed && a.appointment_at < nowLocal();
              return (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">
                    <div className={cx("font-medium", overdue && "text-tape")}>{fmtDateTime(a.appointment_at)}</div>
                    {!completed && <div className="text-xs text-muted">{overdue ? "Time passed" : relDay(a.appointment_at.slice(0, 10))}</div>}
                  </td>
                  <td>
                    <div className="font-medium">{a.title}</div>
                    {a.case ? (
                      <Link href={`/cases/${a.case.id}`} className="text-xs text-navy hover:underline">{a.case_number || a.case.case_number}</Link>
                    ) : a.case_number && <div className="text-xs text-ink-soft">{a.case_number}</div>}
                    {a.notes && <div className="line-clamp-1 text-xs text-muted">{a.notes}</div>}
                  </td>
                  <td>
                    {a.client ? <Link href={`/clients/${a.client.id}`} className="text-navy hover:underline">{a.client.name}</Link> : a.person_name}
                    {a.client && a.person_name && <div className="text-xs text-muted">{a.person_name}</div>}
                    {a.phone && <a href={`tel:${a.phone}`} className="block text-xs text-muted hover:text-navy">{a.phone}</a>}
                    {a.advocate && <div className="text-xs text-ink-soft">Adv: {a.advocate}</div>}
                    {a.assigned_to && <div className="text-xs text-faint">Meets {a.assigned_to.name}</div>}
                  </td>
                  <td className="text-sm">
                    <Badge>{modeLabel(a.mode)}</Badge>
                    {a.location && <div className="mt-1 text-xs text-muted">{a.location}</div>}
                  </td>
                  {completed && <td className="whitespace-nowrap text-sm">{fmtDateTime(a.completed_at)}</td>}
                  <td>
                    <button
                      onClick={() => setRemarksFor(a)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-2.5 py-1 text-sm text-navy hover:border-navy hover:bg-navy-wash"
                    >
                      <MessageSquareText className="size-4" aria-hidden />
                      Remarks{a.remark_count > 0 && <span className="rounded-full bg-navy px-1.5 text-[0.7rem] font-semibold text-white num">{a.remark_count}</span>}
                    </button>
                    {a.last_remark && <div className="mt-1 line-clamp-1 max-w-[220px] text-xs text-muted">{a.last_remark}</div>}
                  </td>
                  <td>
                    {editable && (
                      <div className="flex justify-end gap-1">
                        {completed ? (
                          <button onClick={() => reopen(a)} className="rounded p-1.5 text-muted hover:bg-amber-wash hover:text-amber" title="Move back to appointments" aria-label="Reopen">
                            <RotateCcw className="size-4" />
                          </button>
                        ) : (
                          <button onClick={() => complete(a)} className="rounded p-1.5 text-muted hover:bg-ledger-wash hover:text-ledger" title="Mark completed" aria-label="Mark completed">
                            <CircleCheck className="size-4" />
                          </button>
                        )}
                        <button onClick={() => onEdit(a)} className="rounded p-1.5 text-muted hover:bg-navy-wash hover:text-navy" title="Edit" aria-label="Edit">
                          <Pencil className="size-4" />
                        </button>
                        <button onClick={() => remove(a)} className="rounded p-1.5 text-muted hover:bg-tape-wash hover:text-tape" title="Delete" aria-label="Delete">
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {remarksFor && (
        <RemarksModal
          appointment={remarksFor}
          onClose={() => setRemarksFor(null)}
          onSaved={() => {
            setRemarksFor(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ screen */

export function AppointmentsScreen({ completed }: { completed?: boolean }) {
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const { data, error, loading, reload } = useApi<Page<Appointment>>("/appointments", {
    status: completed ? "completed" : "scheduled", q: dq, page, page_size: 25,
  });
  const [modal, setModal] = useState<{ appt: Appointment | null } | null>(null);

  return (
    <>
      <PageHeader
        title={completed ? "Completed appointments" : "Appointments"}
        subtitle={data ? `${data.total} ${completed ? "completed" : "upcoming"}` : undefined}
        actions={
          <>
            <LinkButton href={completed ? "/appointments" : "/completed-appointments"}>
              {completed ? "Upcoming appointments" : "Completed appointments"}
            </LinkButton>
            {!completed && can("appointments.edit") && (
              <Button variant="primary" onClick={() => setModal({ appt: null })}><Plus className="size-4" aria-hidden /> Add appointment</Button>
            )}
          </>
        }
      />
      <input className="input mb-4 max-w-md" placeholder="Purpose, name, phone, case number or advocate" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search appointments" />
      <div className="overflow-hidden card">
        {error && <div className="p-4"><ErrorNote message={error} onRetry={reload} /></div>}
        {loading && !data && <Loading />}
        {data && <AppointmentTable items={data.items} completed={completed} onEdit={(a) => setModal({ appt: a })} onChanged={reload} />}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </div>
      <AppointmentModal
        open={!!modal}
        appointment={modal?.appt || null}
        onClose={() => setModal(null)}
        onSaved={() => {
          setModal(null);
          reload();
        }}
      />
    </>
  );
}
