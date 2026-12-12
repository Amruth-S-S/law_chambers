"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileText, Pencil, Trash2 } from "lucide-react";
import { api, apiUrl, clean, errMsg } from "@/lib/api";
import { fmtDate, fmtINR, label, todayIso } from "@/lib/format";
import type { Expense, Invoice, Page, Payment, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { CasePicker, ClientPicker, type CaseRef } from "./pickers";
import { MasterOptions } from "./MasterSelect";
import { Badge, Button, Checkbox, Empty, Field, Modal, StatusBadge, useConfirm, useToast } from "./ui";

/* ------------------------------------------------------------------ payments */
export function PaymentModal({ open, client, caseRef, invoice, onClose, onSaved }: {
  open: boolean;
  client?: Ref | null;
  caseRef?: CaseRef | null;
  invoice?: Invoice | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [kclient, setKclient] = useState<Ref | null>(null);
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [f, setF] = useState({ invoice_id: "", payment_date: todayIso(), amount: "", mode: "upi", reference: "", notes: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const c = invoice ? { id: invoice.client_id, name: invoice.client_name || "" } : client || null;
    setKclient(c);
    setKase(caseRef || null);
    setF({ invoice_id: invoice ? String(invoice.id) : "", payment_date: todayIso(), amount: invoice ? String(invoice.balance) : "",
      mode: "upi", reference: "", notes: "" });
    setErr(null);
  }, [open, client, caseRef, invoice]);

  useEffect(() => {
    if (!open || !kclient) return setInvoices([]);
    api<Page<Invoice>>("/invoices", { query: { client_id: kclient.id, status: "open", page_size: 100 } })
      .then((r) => setInvoices(r.items))
      .catch(() => setInvoices([]));
  }, [open, kclient]);

  const save = async () => {
    if (!kclient) return setErr("Choose the client who paid");
    setBusy(true);
    setErr(null);
    try {
      const p = await api<Payment>("/payments", {
        body: clean({ ...f, client_id: kclient.id, case_id: kase?.id ?? null, invoice_id: f.invoice_id ? Number(f.invoice_id) : null, amount: Number(f.amount) }),
      });
      toast(p.unallocated > 0 ? `Receipt ${p.receipt_number}. ${fmtINR(p.unallocated)} kept as advance.` : `Receipt ${p.receipt_number} recorded`);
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
      title="Record payment"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Record payment</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!invoice && !client && (
          <Field label="Received from" required className="sm:col-span-2">
            <ClientPicker value={kclient} onChange={setKclient} />
          </Field>
        )}
        {!invoice && (
          <Field label="Against invoice" hint="Leave empty to keep the amount as an advance" className="sm:col-span-2">
            <select className="input" value={f.invoice_id} onChange={(e) => {
              const inv = invoices.find((i) => String(i.id) === e.target.value);
              setF({ ...f, invoice_id: e.target.value, amount: inv ? String(inv.balance) : f.amount });
            }}>
              <option value="">No invoice (advance)</option>
              {invoices.map((i) => (
                <option key={i.id} value={i.id}>{i.invoice_number}, balance {fmtINR(i.balance)}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Amount (₹)" required>
          <input className="input num" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <Field label="Date" required>
          <input className="input" type="date" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} />
        </Field>
        <Field label="Mode">
          <select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><MasterOptions master="payment_modes" current={f.mode} /></select>
        </Field>
        <Field label="Reference" hint="UTR, cheque no., etc.">
          <input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        </Field>
        {!invoice && !caseRef && (
          <Field label="Case" className="sm:col-span-2">
            <CasePicker value={kase} onChange={setKase} clientId={kclient?.id} />
          </Field>
        )}
        <Field label="Notes" className="sm:col-span-2">
          <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function AllocateModal({ payment, onClose, onSaved }: { payment: Payment | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceId, setInvoiceId] = useState("");
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setErr(null);
    setInvoiceId("");
    setAmount(payment ? String(payment.unallocated) : "");
    if (payment)
      api<Page<Invoice>>("/invoices", { query: { client_id: payment.client_id, status: "open", page_size: 100 } })
        .then((r) => setInvoices(r.items))
        .catch(() => setInvoices([]));
  }, [payment]);

  if (!payment) return null;
  const save = async () => {
    if (!invoiceId) return setErr("Choose an invoice");
    setBusy(true);
    try {
      await api(`/payments/${payment.id}/allocate`, { body: { invoice_id: Number(invoiceId), amount: Number(amount) || null } });
      toast("Advance applied to invoice");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title="Apply advance to an invoice" onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy}>Apply</Button>
      </>
    }>
      <p className="mb-3 text-sm text-muted">
        {payment.receipt_number} from {payment.client_name}: {fmtINR(payment.unallocated)} not yet applied.
      </p>
      {invoices.length === 0 ? (
        <p className="text-sm text-ink-soft">This client has no open invoices.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Invoice" className="sm:col-span-2">
            <select className="input" value={invoiceId} onChange={(e) => {
              setInvoiceId(e.target.value);
              const inv = invoices.find((i) => String(i.id) === e.target.value);
              if (inv) setAmount(String(Math.min(inv.balance, payment.unallocated)));
            }}>
              <option value="">Choose invoice</option>
              {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoice_number}, balance {fmtINR(i.balance)}</option>)}
            </select>
          </Field>
          <Field label="Amount to apply (₹)">
            <input className="input num" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        </div>
      )}
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function PaymentTable({ payments, onChanged, showClient = true }: { payments: Payment[]; onChanged: () => void; showClient?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [allocating, setAllocating] = useState<Payment | null>(null);
  const remove = async (p: Payment) => {
    if (!(await ask(`Delete receipt ${p.receipt_number} for ${fmtINR(p.amount)}? Linked invoices will show the amount as unpaid again.`))) return;
    try {
      await api(`/payments/${p.id}`, { method: "DELETE" });
      toast("Payment deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  if (!payments.length) return <Empty title="No payments recorded" />;
  return (
    <>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Receipt</th>
              {showClient && <th>Client</th>}
              <th>Mode</th>
              <th>Applied to</th>
              <th className="text-right">Amount</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap">
                  <div className="font-medium">{p.receipt_number}</div>
                  <div className="text-xs text-muted">{fmtDate(p.payment_date)}</div>
                </td>
                {showClient && (
                  <td>
                    <Link href={`/clients/${p.client_id}`} className="text-navy hover:underline">{p.client_name}</Link>
                    {p.case_number && <div className="text-xs text-muted">{p.case_number}</div>}
                  </td>
                )}
                <td className="text-sm">{label(p.mode)}{p.reference && <div className="text-xs text-muted">{p.reference}</div>}</td>
                <td className="text-sm">
                  {p.invoices.join(", ")}
                  {p.unallocated > 0.004 && (
                    <div className="mt-0.5 flex items-center gap-2">
                      <Badge tone="amber">Advance {fmtINR(p.unallocated)}</Badge>
                      {can("billing.edit") && <button className="text-xs text-navy hover:underline" onClick={() => setAllocating(p)}>Apply</button>}
                    </div>
                  )}
                </td>
                <td className="text-right font-medium num">{fmtINR(p.amount)}</td>
                <td>
                  <div className="flex justify-end gap-0.5">
                    <a className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" href={apiUrl(`/payments/${p.id}/receipt`)} target="_blank" rel="noopener" title="Receipt PDF" aria-label={`Receipt ${p.receipt_number}`}>
                      <FileText className="size-4" />
                    </a>
                    {can("billing.delete") && (
                      <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(p)} title="Delete" aria-label={`Delete ${p.receipt_number}`}>
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AllocateModal payment={allocating} onClose={() => setAllocating(null)} onSaved={onChanged} />
    </>
  );
}

/* ------------------------------------------------------------------ invoices */
export function InvoiceTable({ invoices, showClient = true }: { invoices: Invoice[]; showClient?: boolean }) {
  if (!invoices.length) return <Empty title="No invoices" />;
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>Invoice</th>
            {showClient && <th>Client</th>}
            <th>Due</th>
            <th>Status</th>
            <th className="text-right">Total</th>
            <th className="text-right">Balance</th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap">
                <Link href={`/billing/invoices/${i.id}`} className="font-medium text-navy hover:underline">{i.invoice_number}</Link>
                <div className="text-xs text-muted">{fmtDate(i.issue_date)}</div>
              </td>
              {showClient && (
                <td>
                  {i.client_name}
                  {i.case_number && <div className="text-xs text-muted">{i.case_number}</div>}
                </td>
              )}
              <td className="whitespace-nowrap text-sm text-muted">{fmtDate(i.due_date)}</td>
              <td><StatusBadge status={i.status} overdue={i.is_overdue} /></td>
              <td className="text-right num">{fmtINR(i.total)}</td>
              <td className="text-right font-medium num">{i.status === "cancelled" ? "—" : fmtINR(i.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ expenses */
export function ExpenseModal({ open, expense, caseRef, client, onClose, onSaved }: {
  open: boolean;
  expense?: Expense | null;
  caseRef?: CaseRef | null;
  client?: Ref | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [kclient, setKclient] = useState<Ref | null>(null);
  const [f, setF] = useState({ expense_date: todayIso(), category: "court_fee", description: "", amount: "", billable: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKase(expense?.case_id ? { id: expense.case_id, case_number: expense.case_number || "" } : caseRef || null);
    setKclient(expense?.client_id ? { id: expense.client_id, name: expense.client_name || "" } : client || null);
    setF({
      expense_date: expense?.expense_date || todayIso(), category: expense?.category || "court_fee",
      description: expense?.description || "", amount: expense ? String(expense.amount) : "", billable: expense?.billable ?? true,
    });
    setErr(null);
  }, [open, expense, caseRef, client]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    const body = clean({ ...f, amount: Number(f.amount), case_id: kase?.id ?? null, client_id: kclient?.id ?? null });
    try {
      if (expense) await api(`/expenses/${expense.id}`, { method: "PUT", body });
      else await api("/expenses", { body });
      toast(expense ? "Expense updated" : "Expense added");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={expense ? "Edit expense" : "Add expense"} onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy}>{expense ? "Save expense" : "Add expense"}</Button>
      </>
    }>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Description" required className="sm:col-span-2">
          <input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Court fee stamps for I.A." />
        </Field>
        <Field label="Amount (₹)" required>
          <input className="input num" type="number" step="0.01" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <Field label="Date" required>
          <input className="input" type="date" value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })} />
        </Field>
        <Field label="Category">
          <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><MasterOptions master="expense_categories" current={f.category} /></select>
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox checked={f.billable} onChange={(v) => setF({ ...f, billable: v })}>Recover from client</Checkbox>
        </div>
        {!caseRef && (
          <Field label="Case" className="sm:col-span-2">
            <CasePicker value={kase} onChange={setKase} />
          </Field>
        )}
        {!client && !caseRef && (
          <Field label="Client" hint="Filled from the case when it has one client" className="sm:col-span-2">
            <ClientPicker value={kclient} onChange={setKclient} />
          </Field>
        )}
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function ExpenseTable({ expenses, onChanged, showCase = true }: { expenses: Expense[]; onChanged: () => void; showCase?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [editing, setEditing] = useState<Expense | null>(null);
  const remove = async (e: Expense) => {
    if (!(await ask(`Delete expense "${e.description}"?`))) return;
    try {
      await api(`/expenses/${e.id}`, { method: "DELETE" });
      toast("Expense deleted");
      onChanged();
    } catch (er) {
      toast(errMsg(er), "error");
    }
  };
  if (!expenses.length) return <Empty title="No expenses recorded" />;
  return (
    <>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Expense</th>
              {showCase && <th>Case / client</th>}
              <th>Billing</th>
              <th className="text-right">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap text-sm text-muted">{fmtDate(e.expense_date)}</td>
                <td>{e.description}<div className="text-xs text-muted">{label(e.category)}</div></td>
                {showCase && (
                  <td className="text-sm">
                    {e.case_id && <Link href={`/cases/${e.case_id}?tab=billing`} className="text-navy hover:underline">{e.case_number}</Link>}
                    {e.client_name && <div className="text-xs text-muted">{e.client_name}</div>}
                  </td>
                )}
                <td className="text-sm">
                  {!e.billable ? <span className="text-muted">Firm cost</span>
                    : e.invoice_id ? <Link href={`/billing/invoices/${e.invoice_id}`} className="text-navy hover:underline">{e.invoice_number}</Link>
                    : <Badge tone="amber">Not billed</Badge>}
                </td>
                <td className="text-right num">{fmtINR(e.amount)}</td>
                <td>
                  {!e.invoice_id && (
                    <div className="flex justify-end gap-0.5">
                      {can("billing.edit") && (
                        <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" onClick={() => setEditing(e)} aria-label="Edit expense"><Pencil className="size-4" /></button>
                      )}
                      {can("billing.delete") && (
                        <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(e)} aria-label="Delete expense"><Trash2 className="size-4" /></button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ExpenseModal open={!!editing} expense={editing} onClose={() => setEditing(null)} onSaved={onChanged} />
    </>
  );
}
