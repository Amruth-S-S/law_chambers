"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarPlus, FilePlus2, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ExpenseModal, ExpenseTable, InvoiceTable, PaymentModal, PaymentTable } from "@/components/billing";
import { DocumentTable, UploadButton } from "@/components/documents";
import { AddHearingModal, RecordHearingModal } from "@/components/hearing";
import { TaskList, TaskModal } from "@/components/tasks";
import {
  Badge, Button, Empty, ErrorNote, KeyValue, LinkButton, Loading, PageHeader, Panel, PriorityMark, StatusBadge, Tabs, cx, useConfirm, useToast,
} from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtINR, label, relDay } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { CaseDetail, DocumentItem, Draft, Expense, Hearing, Invoice, Note, Page, Payment, Task } from "@/lib/types";

function HearingsTab({ c }: { c: CaseDetail }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const { data, reload } = useApi<Hearing[]>("/hearings", { case_id: c.id });
  const [recording, setRecording] = useState<Hearing | null>(null);
  const [adding, setAdding] = useState(false);
  const ref = { id: c.id, case_number: c.case_number, title: c.title };

  const remove = async (h: Hearing) => {
    if (!(await ask(`Delete the hearing on ${fmtDate(h.hearing_date)}?`))) return;
    try {
      await api(`/hearings/${h.id}`, { method: "DELETE" });
      toast("Hearing deleted");
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  return (
    <Panel title="Hearing history" flush actions={can("hearings.edit") && (
      <Button size="sm" variant="primary" onClick={() => setAdding(true)}><CalendarPlus className="size-4" aria-hidden /> Schedule hearing</Button>
    )}>
      {!data ? <Loading /> : data.length === 0 ? <Empty title="No hearings recorded" /> : (
        <ol className="divide-y divide-rule">
          {data.map((h) => (
            <li key={h.id} className="grid gap-x-5 px-4 py-3 sm:grid-cols-[150px_1fr_auto]">
              <div>
                <div className="font-medium num">{fmtDate(h.hearing_date, { weekday: "short" })}</div>
                <div className="text-xs text-muted">{relDay(h.hearing_date)}{h.hearing_time && ` ${h.hearing_time}`}</div>
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-ink">{h.purpose || "Hearing"}</span>
                  <StatusBadge status={h.status} />
                </div>
                {h.outcome && <p className="mt-1 text-sm text-ink-soft">{h.outcome}</p>}
              </div>
              {can("hearings.edit") && (
                <div className="mt-2 flex items-start gap-1 sm:mt-0">
                  {h.status === "scheduled" && <Button size="sm" onClick={() => setRecording(h)}>Record outcome</Button>}
                  <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(h)} aria-label="Delete hearing">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <RecordHearingModal hearing={recording} onClose={() => setRecording(null)} onSaved={() => { reload(); window.dispatchEvent(new Event("case-changed")); }} />
      <AddHearingModal open={adding} caseRef={ref} onClose={() => setAdding(false)} onSaved={() => { reload(); window.dispatchEvent(new Event("case-changed")); }} />
    </Panel>
  );
}

function NotesTab({ c }: { c: CaseDetail }) {
  const { can, me } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const { data, reload } = useApi<Note[]>(`/cases/${c.id}/notes`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/cases/${c.id}/notes`, { body: { note: text, note_type: "update" } });
      setText("");
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (n: Note) => {
    if (!(await ask("Delete this note?"))) return;
    try {
      await api(`/notes/${n.id}`, { method: "DELETE" });
      toast("Note deleted");
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  return (
    <Panel title="Notes and updates" flush>
      {can("cases.edit") && (
        <div className="border-b border-rule p-4">
          <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an update: client call, research note, instructions…" aria-label="New note" />
          <div className="mt-2 flex justify-end">
            <Button variant="primary" size="sm" onClick={add} loading={busy} disabled={!text.trim()}>Add note</Button>
          </div>
        </div>
      )}
      {!data ? <Loading /> : data.length === 0 ? <Empty title="No notes yet" /> : (
        <ul className="divide-y divide-rule">
          {data.map((n) => (
            <li key={n.id} className="flex gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap text-sm text-ink">{n.note}</p>
                <div className="mt-1 text-xs text-muted">
                  {fmtDateTime(n.created_at)}
                  {n.created_by && <>, {n.created_by.name}</>}
                  {n.note_type !== "update" && n.note_type !== "note" && <> <Badge className="ml-1">{label(n.note_type)}</Badge></>}
                </div>
              </div>
              {(n.created_by?.id === me?.user.id || me?.user.role === "admin") && (
                <button className="self-start rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(n)} aria-label="Delete note">
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TasksTab({ c }: { c: CaseDetail }) {
  const { can } = useAuth();
  const [all, setAll] = useState(false);
  const { data, reload } = useApi<Task[]>("/tasks", { case_id: c.id, status: all ? "all" : "open" });
  const [adding, setAdding] = useState(false);
  return (
    <Panel title="Tasks and deadlines" flush actions={
      <>
        <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Hide completed" : "Show completed"}</Button>
        {can("tasks.edit") && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add task</Button>}
      </>
    }>
      {!data ? <Loading /> : <TaskList tasks={data} onChanged={reload} showCase={false} />}
      <TaskModal open={adding} caseRef={{ id: c.id, case_number: c.case_number }} onClose={() => setAdding(false)} onSaved={reload} />
    </Panel>
  );
}

function DocumentsTab({ c }: { c: CaseDetail }) {
  const { data, reload } = useApi<Page<DocumentItem>>("/documents", { case_id: c.id, page_size: 200 });
  const client = c.clients.length === 1 ? c.clients[0] : null;
  return (
    <Panel title="Documents" flush actions={<UploadButton caseRef={{ id: c.id, case_number: c.case_number, title: c.title }} client={client} onSaved={reload} />}>
      {!data ? <Loading /> : <DocumentTable docs={data.items} onChanged={reload} showCase={false} />}
    </Panel>
  );
}

function DraftsTab({ c }: { c: CaseDetail }) {
  const { can } = useAuth();
  const { data } = useApi<Draft[]>("/drafts", { case_id: c.id });
  return (
    <Panel title="Drafts" flush actions={can("drafts.edit") && (
      <LinkButton size="sm" variant="primary" href={`/drafting/new?case_id=${c.id}`}><FilePlus2 className="size-4" aria-hidden /> New draft</LinkButton>
    )}>
      {!data ? <Loading /> : data.length === 0 ? <Empty title="No drafts for this case" /> : (
        <ul className="divide-y divide-rule">
          {data.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <Link href={`/drafting/drafts/${d.id}`} className="font-medium text-navy hover:underline">{d.title}</Link>
                <div className="text-xs text-muted">{d.template_name || "Blank draft"}, updated {fmtDate(d.updated_at)}</div>
              </div>
              <StatusBadge status={d.status} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function BillingTab({ c }: { c: CaseDetail }) {
  const { can } = useAuth();
  const { data: summary, reload: r1 } = useApi<Record<string, number>>(`/cases/${c.id}/summary`);
  const { data: invoices, reload: r2 } = useApi<Page<Invoice>>("/invoices", { case_id: c.id, page_size: 100 });
  const { data: payments, reload: r3 } = useApi<Page<Payment>>("/payments", { case_id: c.id, page_size: 100 });
  const { data: expenses, reload: r4 } = useApi<Page<Expense>>("/expenses", { case_id: c.id, page_size: 200 });
  const [payOpen, setPayOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const reload = () => { r1(); r2(); r3(); r4(); };
  const client = c.clients[0] || null;
  const ref = { id: c.id, case_number: c.case_number };

  return (
    <div className="space-y-5">
      {summary && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-4">
          {([["Billed", summary.invoiced], ["Received", summary.received], ["Outstanding", summary.outstanding], ["Expenses", summary.expenses]] as [string, number][]).map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <div className="text-xs text-muted">{k}</div>
              <div className={cx("font-serif text-xl font-semibold num", k === "Outstanding" && v > 0 && "text-tape")}>{fmtINR(v)}</div>
            </div>
          ))}
        </div>
      )}
      <Panel title="Invoices" flush actions={can("billing.edit") && client && (
        <LinkButton size="sm" variant="primary" href={`/billing/invoices/new?case_id=${c.id}`}>New invoice</LinkButton>
      )}>
        {!invoices ? <Loading /> : <InvoiceTable invoices={invoices.items} showClient={c.clients.length > 1} />}
      </Panel>
      <Panel title="Payments received" flush actions={can("billing.edit") && client && (
        <Button size="sm" onClick={() => setPayOpen(true)}>Record payment</Button>
      )}>
        {!payments ? <Loading /> : <PaymentTable payments={payments.items} onChanged={reload} showClient={c.clients.length > 1} />}
      </Panel>
      <Panel title="Expenses" flush actions={can("billing.edit") && (
        <Button size="sm" onClick={() => setExpOpen(true)}>Add expense</Button>
      )}>
        {!expenses ? <Loading /> : <ExpenseTable expenses={expenses.items} onChanged={reload} showCase={false} />}
        {summary && summary.unbilled_expenses > 0 && (
          <p className="border-t border-rule px-4 py-2.5 text-sm text-amber">{fmtINR(summary.unbilled_expenses)} of recoverable expenses not billed yet.</p>
        )}
      </Panel>
      <PaymentModal open={payOpen} client={client} caseRef={ref} onClose={() => setPayOpen(false)} onSaved={reload} />
      <ExpenseModal open={expOpen} caseRef={ref} onClose={() => setExpOpen(false)} onSaved={reload} />
    </div>
  );
}

export default function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const ask = useConfirm();
  const { can } = useAuth();
  const { data: c, error, reload } = useApi<CaseDetail>(`/cases/${id}`);
  const [tab, setTab] = useState(params.get("tab") || "overview");

  // the hearings tab dispatches this when a hearing changes the next date / stage
  useCaseChanged(reload);

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!c) return <Loading />;

  const remove = async () => {
    if (!(await ask(`Delete case ${c.case_number}? Hearings, notes and tasks are deleted with it.`))) return;
    try {
      await api(`/cases/${c.id}`, { method: "DELETE" });
      toast("Case deleted");
      router.push("/cases");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "hearings", label: "Hearings", count: c.counts.hearings },
    { key: "notes", label: "Notes", count: c.counts.notes },
    { key: "tasks", label: "Tasks", count: c.counts.open_tasks },
    { key: "documents", label: "Documents", count: c.counts.documents },
    { key: "drafts", label: "Drafts", count: c.counts.drafts },
    ...(can("billing.view") ? [{ key: "billing", label: "Fees and expenses", count: c.counts.invoices }] : []),
  ];
  const switchTab = (k: string) => {
    setTab(k);
    router.replace(`/cases/${c.id}${k === "overview" ? "" : `?tab=${k}`}`, { scroll: false });
  };
  const rel = relDay(c.next_hearing_date);

  return (
    <>
      <PageHeader
        back={{ href: "/cases", label: "Cases" }}
        title={c.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-ink">{c.case_number}</span>
            <span>{c.court_name}{c.court_hall && `, ${c.court_hall}`}</span>
            <StatusBadge status={c.status} />
            <PriorityMark priority={c.priority} />
          </span>
        }
        actions={
          <>
            {can("cases.edit") && <LinkButton href={`/cases/${c.id}/edit`}><Pencil className="size-4" aria-hidden /> Edit</LinkButton>}
            {can("cases.delete") && <Button variant="danger" onClick={remove}><Trash2 className="size-4" aria-hidden /> Delete</Button>}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-2 card px-5 py-3">
        <div>
          <div className="text-xs text-muted">Next date</div>
          <div className={cx("font-serif text-lg font-semibold", !c.next_hearing_date && c.status === "active" && "text-amber")}>
            {c.next_hearing_date ? fmtDate(c.next_hearing_date, { weekday: "short" }) : c.status === "active" ? "Not fixed" : "—"}
            {rel && <span className="ml-2 font-sans text-sm font-normal text-muted">{rel}</span>}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">Stage</div>
          <div className="font-serif text-lg font-semibold">{c.stage || "—"}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Advocate</div>
          <div className="text-sm">{c.assigned_to?.name || "—"}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Client</div>
          <div className="text-sm">
            {c.clients.length ? c.clients.map((k, i) => (
              <span key={k.id}>{i > 0 && ", "}<Link href={`/clients/${k.id}`} className="text-navy hover:underline">{k.name}</Link></span>
            )) : "—"}
          </div>
        </div>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={switchTab} />

      {tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Panel title="Case details">
            <KeyValue items={[
              ["Case type", c.case_type],
              ["Year", c.case_year],
              ["Court", c.court_name],
              ["Place", c.court_location],
              ["Court hall", c.court_hall],
              ["Judge / bench", c.judge],
              ["CNR number", c.cnr_number],
              ["Filing date", c.filing_date && fmtDate(c.filing_date)],
              ["E-filing date", c.efiling_date && fmtDate(c.efiling_date)],
              ["We appear for", label(c.client_role)],
              ["Opposite counsel", c.opposing_counsel],
              ...(c.disposal_date || c.disposal_nature ? [["Disposed on", fmtDate(c.disposal_date)], ["Result", c.disposal_nature]] as [string, string][] : []),
            ]} />
            {c.description && (
              <div className="mt-5 border-t border-rule pt-4">
                <div className="mb-1 text-xs text-muted">Summary</div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p>
              </div>
            )}
          </Panel>
          <Panel title="Parties" flush>
            {c.parties.length === 0 ? <Empty title="No parties added" /> : (
              <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Side</th><th>Name</th><th>Advocate</th></tr></thead>
                <tbody>
                  {c.parties.map((p) => (
                    <tr key={p.id}>
                      <td className="text-muted">{label(p.party_type)}</td>
                      <td>{p.name}{p.is_our_client && <Badge tone="navy" className="ml-2">Our client</Badge>}</td>
                      <td className="text-ink-soft">{p.advocate_name || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </Panel>
        </div>
      )}
      {tab === "hearings" && <HearingsTab c={c} />}
      {tab === "notes" && <NotesTab c={c} />}
      {tab === "tasks" && <TasksTab c={c} />}
      {tab === "documents" && <DocumentsTab c={c} />}
      {tab === "drafts" && <DraftsTab c={c} />}
      {tab === "billing" && <BillingTab c={c} />}
    </>
  );
}

function useCaseChanged(reload: () => void) {
  useEffect(() => {
    const fn = () => reload();
    window.addEventListener("case-changed", fn);
    return () => window.removeEventListener("case-changed", fn);
  }, [reload]);
}
