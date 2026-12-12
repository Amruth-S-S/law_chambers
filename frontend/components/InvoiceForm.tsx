"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { addDays, fmtDate, fmtINR, isoDate, parseDate, todayIso } from "@/lib/format";
import type { Expense, Invoice, InvoiceItem, Page, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { CasePicker, ClientPicker, type CaseRef } from "./pickers";
import { Button, Field, Panel, useToast } from "./ui";

type Row = { description: string; item_type: "fee" | "expense"; quantity: string; rate: string; expense_id?: number | null };

const toRow = (i: InvoiceItem): Row => ({
  description: i.description, item_type: i.item_type, quantity: String(i.quantity), rate: String(i.rate), expense_id: i.expense_id,
});

export function InvoiceForm({ existing, presetClient, presetCase }: { existing?: Invoice; presetClient?: Ref | null; presetCase?: CaseRef | null }) {
  const router = useRouter();
  const toast = useToast();
  const { settings } = useAuth();
  const [client, setClient] = useState<Ref | null>(existing ? { id: existing.client_id, name: existing.client_name || "" } : presetClient || null);
  const [kase, setKase] = useState<CaseRef | null>(existing?.case_id ? { id: existing.case_id, case_number: existing.case_number || "" } : presetCase || null);
  const [issueDate, setIssueDate] = useState(existing?.issue_date || todayIso());
  const [dueDate, setDueDate] = useState(existing?.due_date || "");
  const [rows, setRows] = useState<Row[]>(existing?.items?.map(toRow) || [{ description: "Professional fees", item_type: "fee", quantity: "1", rate: "" }]);
  const [discount, setDiscount] = useState(existing ? String(existing.discount || "") : "");
  const [tax, setTax] = useState(existing ? String(existing.tax_percent || "") : "");
  const [notes, setNotes] = useState(existing?.notes || "");
  const [unbilled, setUnbilled] = useState<Expense[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!existing && settings.default_tax_percent && settings.default_tax_percent !== "0") setTax(settings.default_tax_percent);
  }, [existing, settings.default_tax_percent]);

  useEffect(() => {
    if (!dueDate && !existing) {
      const days = Number(settings.invoice_due_days || 15);
      const base = parseDate(issueDate);
      if (base) setDueDate(isoDate(addDays(base, days)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueDate, settings.invoice_due_days]);

  useEffect(() => {
    if (!client && !kase) return setUnbilled([]);
    api<Page<Expense>>("/expenses", { query: { unbilled: true, client_id: kase ? undefined : client?.id, case_id: kase?.id, page_size: 100 } })
      .then((r) => setUnbilled(r.items))
      .catch(() => setUnbilled([]));
  }, [client, kase]);

  const used = new Set(rows.map((r) => r.expense_id).filter(Boolean));
  const available = unbilled.filter((e) => !used.has(e.id));

  const totals = useMemo(() => {
    const subtotal = rows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.rate) || 0), 0);
    const taxable = Math.max(subtotal - (Number(discount) || 0), 0);
    const taxAmt = Math.round(taxable * (Number(tax) || 0)) / 100;
    return { subtotal, taxable, taxAmt, total: taxable + taxAmt };
  }, [rows, discount, tax]);

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addExpenses = () => setRows([
    ...rows.filter((r) => r.description || r.rate),
    ...available.map((e) => ({ description: e.description, item_type: "expense" as const, quantity: "1", rate: String(e.amount), expense_id: e.id })),
  ]);

  const save = async (issue: boolean) => {
    if (!client) return setErr("Choose the client to bill");
    const items = rows.filter((r) => r.description.trim() && Number(r.rate) >= 0 && r.rate !== "")
      .map((r) => ({ description: r.description, item_type: r.item_type, quantity: Number(r.quantity) || 1, rate: Number(r.rate), expense_id: r.expense_id || null }));
    if (!items.length) return setErr("Add at least one line with a description and amount");
    setBusy(issue ? "issue" : "draft");
    setErr(null);
    const body = {
      client_id: client.id, case_id: kase?.id ?? null, issue_date: issueDate, due_date: dueDate || null,
      discount: Number(discount) || 0, tax_percent: Number(tax) || 0, notes: notes || null, items, issue,
    };
    try {
      const inv = existing
        ? await api<Invoice>(`/invoices/${existing.id}`, { method: "PUT", body })
        : await api<Invoice>("/invoices", { body });
      toast(issue ? `Invoice ${inv.invoice_number} issued` : `Saved ${inv.invoice_number}`);
      router.push(`/billing/invoices/${inv.id}`);
    } catch (e) {
      setErr(errMsg(e));
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      {err && <p className="rounded-md bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">{err}</p>}
      <Panel title="Bill to">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Client" required className="sm:col-span-2">
            <ClientPicker value={client} onChange={(c) => { setClient(c); if (kase?.client_ids && c && !kase.client_ids.includes(c.id)) setKase(null); }} />
          </Field>
          <Field label="Case" className="sm:col-span-2">
            <CasePicker value={kase} onChange={(k) => { setKase(k); }} clientId={client?.id} />
          </Field>
          <Field label="Invoice date" required>
            <input className="input" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </Field>
          <Field label="Due date">
            <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
      </Panel>

      <Panel title="Fees and expenses" actions={available.length > 0 && (
        <Button size="sm" onClick={addExpenses}>Add {available.length} unbilled expense{available.length > 1 ? "s" : ""}</Button>
      )}>
        <div className="hidden gap-2 pb-1 text-xs text-muted sm:grid sm:grid-cols-[1fr_80px_130px_130px_32px]">
          <span>Description</span><span>Qty</span><span>Rate (₹)</span><span className="text-right">Amount</span><span />
        </div>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid items-center gap-2 sm:grid-cols-[1fr_80px_130px_130px_32px]">
              <div>
                <input className="input" placeholder="e.g. Appearance fee, 12 Oct 2026" value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} aria-label="Description" />
                {r.expense_id && <span className="text-xs text-muted">Recovering a recorded expense</span>}
              </div>
              <input className="input num" type="number" min={0} step="0.5" value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} aria-label="Quantity" />
              <input className="input num" type="number" min={0} step="0.01" value={r.rate} onChange={(e) => setRow(i, { rate: e.target.value })} aria-label="Rate" />
              <div className="text-right text-sm num">{fmtINR((Number(r.quantity) || 0) * (Number(r.rate) || 0))}</div>
              <button className="rounded p-1.5 text-muted hover:text-tape" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove line">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setRows([...rows, { description: "", item_type: "fee", quantity: "1", rate: "" }])}>
          <Plus className="size-4" aria-hidden /> Add line
        </Button>

        <div className="mt-5 grid gap-5 border-t border-rule pt-4 lg:grid-cols-[1fr_320px]">
          <Field label="Notes on the invoice">
            <textarea className="input" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown on the invoice PDF" />
          </Field>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="num">{fmtINR(totals.subtotal)}</dd></div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Discount (₹)</dt>
              <dd><input className="input w-32 text-right num" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} aria-label="Discount" /></dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">GST %</dt>
              <dd><input className="input w-32 text-right num" type="number" min={0} max={100} step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} aria-label="GST percent" placeholder="0" /></dd>
            </div>
            {totals.taxAmt > 0 && <div className="flex justify-between"><dt className="text-muted">GST</dt><dd className="num">{fmtINR(totals.taxAmt)}</dd></div>}
            <div className="flex justify-between border-t border-rule-strong pt-2 text-base font-semibold"><dt>Total</dt><dd className="num">{fmtINR(totals.total)}</dd></div>
          </dl>
        </div>
      </Panel>

      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={() => router.back()}>Cancel</Button>
        {(!existing || existing.status === "draft") && <Button onClick={() => save(false)} loading={busy === "draft"}>Save as draft</Button>}
        <Button variant="primary" onClick={() => save(true)} loading={busy === "issue"}>{existing && existing.status !== "draft" ? "Save invoice" : "Save and issue"}</Button>
      </div>
      {existing && <p className="text-right text-xs text-muted">Invoice {existing.invoice_number} dated {fmtDate(existing.issue_date)}</p>}
    </div>
  );
}
