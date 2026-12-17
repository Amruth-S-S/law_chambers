"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleCheck, MessageSquareText, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmtDate, fmtDateTime, relDay } from "@/lib/format";
import type { CaseLookup, ClientLookup, Page, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { UserSelect } from "./pickers";
import { useApi, useDebounced } from "@/lib/hooks";
import { Button, Empty, ErrorNote, Field, LinkButton, Loading, Modal, PageHeader, Pagination, cx, useConfirm, useToast } from "./ui";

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
  end_at: string | null;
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
  id: number;
  name: string | null;
  remark_at: string;
  text: string;
  created_by_id: number | null;
}

/** Roles allowed to write appointment remarks (the backend checks the same). */
const REMARK_ROLES = ["admin", "advocate"];

/** Current local time as "YYYY-MM-DDTHH:MM" for datetime-local inputs. */
export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** "10:30" from "2026-12-17T10:30". */
const hhmm = (iso?: string | null) => (iso ? iso.slice(11, 16) : "");

/** "10:30 am" for display. */
function fmtTime(iso?: string | null) {
  if (!iso) return "";
  const [h, m] = iso.slice(11, 16).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/* ------------------------------------------------------------------ add / edit */
export function AppointmentModal({ open, appointment, onClose, onSaved }: {
  open: boolean;
  appointment: Appointment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [clientId, setClientId] = useState<number | null>(null);
  const [caseId, setCaseId] = useState<number | null>(null);
  const [advocateId, setAdvocateId] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [clients, setClients] = useState<ClientLookup[] | null>(null);
  const [cases, setCases] = useState<CaseLookup[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClientId(appointment?.client?.id ?? null);
    setCaseId(appointment?.case?.id ?? null);
    setAdvocateId(appointment?.assigned_to?.id ?? null);
    setDate(appointment?.appointment_at.slice(0, 10) || "");
    setStart(hhmm(appointment?.appointment_at));
    setEnd(hhmm(appointment?.end_at));
    setErr(null);
    setBusy(false);
    api<ClientLookup[]>("/clients/lookup", { query: { limit: 1000 } }).then(setClients).catch((e) => setErr(errMsg(e)));
  }, [open, appointment]);

  // the case list follows the chosen client
  useEffect(() => {
    setCases(null);
    if (!open || !clientId) return;
    api<CaseLookup[]>("/cases/lookup", { query: { client_id: clientId } }).then(setCases).catch((e) => setErr(errMsg(e)));
  }, [open, clientId]);

  const save = async () => {
    if (!clientId) return setErr("Select the client");
    if (!date) return setErr("Choose the date");
    if (!start) return setErr("Pick the start time");
    if (end && end <= start) return setErr("End time must be after the start time");
    setBusy(true);
    setErr(null);
    const body = {
      client_id: clientId,
      case_id: caseId,
      assigned_to_id: advocateId,
      appointment_at: `${date}T${start}`,
      end_at: end ? `${date}T${end}` : null,
    };
    try {
      if (appointment) await api(`/appointments/${appointment.id}`, { method: "PUT", body });
      else await api("/appointments", { body });
      toast(appointment ? "Appointment updated" : "Appointment created");
      onSaved();
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={appointment ? "Edit appointment" : "Create appointment"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>{appointment ? "Save" : "Create appointment"}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client name" required className="sm:col-span-2">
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
            {/* keep the saved client even if it falls outside the loaded list */}
            {appointment?.client && clients && !clients.some((c) => c.id === appointment.client!.id) && (
              <option value={appointment.client.id}>{appointment.client.name}</option>
            )}
            {(clients || []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>
            ))}
          </select>
        </Field>
        <Field label="Case number" className="sm:col-span-2" hint={clientId && cases && !cases.length ? "This client has no cases yet" : undefined}>
          <select className="input" value={caseId ?? ""} onChange={(e) => setCaseId(e.target.value ? Number(e.target.value) : null)} disabled={!clientId || !cases}>
            <option value="">{!clientId ? "Select a client first" : !cases ? "Loading cases…" : "Select case"}</option>
            {appointment?.case && cases && !cases.some((c) => c.id === appointment.case!.id) && clientId === appointment.client?.id && (
              <option value={appointment.case.id}>{appointment.case.case_number}</option>
            )}
            {(cases || []).map((c) => (
              <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
            ))}
          </select>
        </Field>
        <Field label="Advocate" className="sm:col-span-2" hint="Names come from Settings → Advocate and access">
          <UserSelect value={advocateId} onChange={setAdvocateId} blank="Select advocate" />
        </Field>
        <Field label="Date" required className="sm:col-span-2">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Start time" required>
          <input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="End time">
          <input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ remarks */
export function RemarksModal({ appointment, onClose, onChanged }: {
  appointment: Appointment;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { me } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const role = me?.user.role || "";
  const canAdd = REMARK_ROLES.includes(role);
  const [rows, setRows] = useState<Remark[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Remark[]>(`/appointments/${appointment.id}/remarks`).then(setRows).catch((e) => setErr(errMsg(e)));
  }, [appointment.id]);

  const add = async () => {
    if (!text.trim()) return setErr("Write the remark first");
    setBusy(true);
    setErr(null);
    try {
      const r = await api<Remark>(`/appointments/${appointment.id}/remarks`, { body: { text } });
      setRows((rs) => [...(rs || []), r]);
      setText("");
      toast("Remark added");
      onChanged();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: Remark) => {
    if (!(await ask("Delete this remark?"))) return;
    try {
      await api(`/appointments/remarks/${r.id}`, { method: "DELETE" });
      setRows((rs) => (rs || []).filter((x) => x.id !== r.id));
      toast("Remark deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  const history = [...(rows || [])].reverse(); // newest first
  const caseNo = appointment.case_number || appointment.case?.case_number;
  return (
    <Modal
      open
      wide
      title={caseNo ? `Remarks for Case: ${caseNo}` : "Remarks"}
      subtitle={`Client: ${appointment.client?.name || appointment.person_name || "—"}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {canAdd ? (
        <div className="space-y-2">
          <textarea
            className="input"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a remark: what was discussed, next steps, documents asked for…"
            aria-label="New remark"
          />
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onClick={add} loading={busy}><Plus className="size-4" aria-hidden /> Add remark</Button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-rule bg-paper px-4 py-4 text-center text-sm text-muted">Only advocates can add remarks.</div>
      )}
      {err && <p className="mt-2 text-sm text-tape" role="alert">{err}</p>}

      <hr className="my-5 border-rule" />
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">Past remarks history ({rows?.length ?? 0})</h3>
      {!rows && !err && <Loading />}
      {rows && rows.length === 0 && <p className="py-4 text-center text-sm text-muted">No remarks yet.</p>}
      <div className="max-h-[50vh] space-y-3 overflow-y-auto">
        {history.map((r) => (
          <div key={r.id} className="rounded-lg border border-rule bg-paper/60 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-md bg-navy-wash px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-navy">{r.name || "—"}</span>
              <span className="flex items-center gap-2 text-xs text-muted">
                {fmtDateTime(r.remark_at)} (Appt: {fmtDate(appointment.appointment_at)})
                {(role === "admin" || r.created_by_id === me?.user.id) && (
                  <button onClick={() => remove(r)} className="rounded p-1 text-muted hover:bg-tape-wash hover:text-tape" title="Delete remark" aria-label="Delete remark">
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </span>
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{r.text}</p>
          </div>
        ))}
      </div>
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
  const [remarksFor, setRemarksFor] = useState<Appointment | null>(null);
  const editable = can("appointments.edit");

  const complete = async (a: Appointment) => {
    if (!(await ask(`Mark this appointment with ${a.client?.name || a.person_name} as completed? It will move to Completed appointments.`, { confirmLabel: "Mark completed", danger: false }))) return;
    try {
      await api(`/appointments/${a.id}/complete`, { method: "POST" });
      toast("Moved to completed appointments");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const reopen = async (a: Appointment) => {
    if (!(await ask(`Move this appointment with ${a.client?.name || a.person_name} back to upcoming appointments?`, { confirmLabel: "Reopen", danger: false }))) return;
    try {
      await api(`/appointments/${a.id}/reopen`, { method: "POST" });
      toast("Moved back to appointments");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const remove = async (a: Appointment) => {
    if (!(await ask(`Delete this appointment with ${a.client?.name || a.person_name} and its remarks?`))) return;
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
              <th>{completed ? "Was on" : "Date and time"}</th>
              <th>Client name</th>
              <th>Case number</th>
              <th>Advocate</th>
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
                    <div className={cx("font-medium", overdue && "text-tape")}>{fmtDate(a.appointment_at)}</div>
                    <div className="text-sm text-ink-soft">{fmtTime(a.appointment_at)}{a.end_at && ` – ${fmtTime(a.end_at)}`}</div>
                    {!completed && <div className="text-xs text-muted">{overdue ? "Time passed" : relDay(a.appointment_at.slice(0, 10))}</div>}
                  </td>
                  <td>
                    {a.client ? <Link href={`/clients/${a.client.id}`} className="font-medium text-navy hover:underline">{a.client.name}</Link> : a.person_name}
                    {a.phone && <a href={`tel:${a.phone}`} className="block text-xs text-muted hover:text-navy">{a.phone}</a>}
                  </td>
                  <td className="whitespace-nowrap">
                    {a.case ? (
                      <Link href={`/cases/${a.case.id}`} className="text-navy hover:underline">{a.case_number || a.case.case_number}</Link>
                    ) : a.case_number || <span className="text-faint">—</span>}
                  </td>
                  <td>{a.assigned_to?.name || a.advocate || <span className="text-faint">—</span>}</td>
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
      {remarksFor && <RemarksModal appointment={remarksFor} onClose={() => setRemarksFor(null)} onChanged={onChanged} />}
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
      <input className="input mb-4 max-w-md" placeholder="Client, phone, case number or advocate" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search appointments" />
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
