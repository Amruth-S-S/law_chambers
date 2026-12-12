"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, FileDown, Pencil, Send, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PaymentModal } from "@/components/billing";
import { Button, Empty, ErrorNote, LinkButton, Loading, PageHeader, Panel, StatusBadge, useConfirm, useToast } from "@/components/ui";
import { api, apiUrl, errMsg } from "@/lib/api";
import { fmtDate, fmtINR, label } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Invoice } from "@/lib/types";

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const ask = useConfirm();
  const { can } = useAuth();
  const { data: inv, error, reload, setData } = useApi<Invoice>(`/invoices/${id}`);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!inv) return <Loading />;

  const act = async (key: string, path: string, msg: string, confirmText?: string) => {
    if (confirmText && !(await ask(confirmText, { confirmLabel: "Yes, continue", danger: false }))) return;
    setBusy(key);
    try {
      setData(await api<Invoice>(path, { method: "POST" }));
      toast(msg);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!(await ask(`Delete draft invoice ${inv.invoice_number}?`))) return;
    try {
      await api(`/invoices/${inv.id}`, { method: "DELETE" });
      toast("Invoice deleted");
      router.push("/billing");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  const open = inv.status === "issued" || inv.status === "partially_paid";
  return (
    <>
      <PageHeader
        back={{ href: "/billing", label: "Billing" }}
        title={inv.invoice_number}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge status={inv.status} overdue={inv.is_overdue} />
            <Link href={`/clients/${inv.client_id}`} className="text-navy hover:underline">{inv.client_name}</Link>
            {inv.case_number && <Link href={`/cases/${inv.case_id}?tab=billing`} className="hover:underline">{inv.case_number}</Link>}
          </span>
        }
        actions={
          <>
            <LinkButton href={apiUrl(`/invoices/${inv.id}/pdf`)} target="_blank">View PDF</LinkButton>
            <LinkButton href={apiUrl(`/invoices/${inv.id}/pdf`, { download: true })}><FileDown className="size-4" aria-hidden /> Download</LinkButton>
            {can("billing.edit") && !["paid", "cancelled"].includes(inv.status) && (
              <LinkButton href={`/billing/invoices/${inv.id}/edit`}><Pencil className="size-4" aria-hidden /> Edit</LinkButton>
            )}
            {can("billing.edit") && inv.status === "draft" && (
              <Button variant="primary" onClick={() => act("issue", `/invoices/${inv.id}/issue`, "Invoice issued")} loading={busy === "issue"}>
                <Send className="size-4" aria-hidden /> Issue invoice
              </Button>
            )}
            {can("billing.edit") && open && <Button variant="primary" onClick={() => setPaying(true)}>Record payment</Button>}
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Panel title="Invoice lines" flush>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Description</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
              <tbody>
                {inv.items?.map((it) => (
                  <tr key={it.id}>
                    <td>{it.description}{it.item_type === "expense" && <span className="ml-2 text-xs text-muted">expense</span>}</td>
                    <td className="text-right num">{it.quantity}</td>
                    <td className="text-right num">{fmtINR(it.rate)}</td>
                    <td className="text-right num">{fmtINR(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto max-w-xs space-y-1.5 border-t border-rule px-4 py-4 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="num">{fmtINR(inv.subtotal)}</dd></div>
            {inv.discount > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd className="num">− {fmtINR(inv.discount)}</dd></div>}
            {inv.tax_percent > 0 && <div className="flex justify-between"><dt className="text-muted">GST {inv.tax_percent}%</dt><dd className="num">{fmtINR(inv.tax_amount)}</dd></div>}
            <div className="flex justify-between font-semibold"><dt>Total</dt><dd className="num">{fmtINR(inv.total)}</dd></div>
            <div className="flex justify-between text-ledger"><dt>Paid</dt><dd className="num">{fmtINR(inv.amount_paid)}</dd></div>
            <div className="flex justify-between border-t border-rule-strong pt-1.5 text-base font-semibold"><dt>Balance</dt><dd className={inv.balance > 0 ? "text-tape num" : "num"}>{fmtINR(inv.balance)}</dd></div>
          </dl>
          {inv.notes && <p className="border-t border-rule px-4 py-3 text-sm text-ink-soft whitespace-pre-wrap">{inv.notes}</p>}
        </Panel>

        <aside className="space-y-4">
          <Panel title="Dates">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Issued</dt><dd>{fmtDate(inv.issue_date)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Due</dt><dd className={inv.is_overdue ? "font-medium text-tape" : ""}>{fmtDate(inv.due_date)}</dd></div>
            </dl>
          </Panel>
          <Panel title="Payments" flush>
            {!inv.payments?.length ? <Empty title="No payments yet" /> : (
              <ul className="divide-y divide-rule">
                {inv.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div>
                      <a href={apiUrl(`/payments/${p.payment_id}/receipt`)} target="_blank" rel="noopener" className="text-navy hover:underline">{p.receipt_number}</a>
                      <div className="text-xs text-muted">{fmtDate(p.payment_date)}, {label(p.mode)}</div>
                    </div>
                    <span className="font-medium num">{fmtINR(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {can("billing.delete") && (
            <div className="flex flex-col gap-2">
              {inv.status === "draft" && <Button variant="danger" size="sm" onClick={remove}><Trash2 className="size-4" aria-hidden /> Delete draft</Button>}
              {open && !inv.payments?.length && (
                <Button variant="danger" size="sm" loading={busy === "cancel"}
                  onClick={() => act("cancel", `/invoices/${inv.id}/cancel`, "Invoice cancelled", `Cancel ${inv.invoice_number}? The number stays used and the invoice is kept for records.`)}>
                  <Ban className="size-4" aria-hidden /> Cancel invoice
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>
      <PaymentModal open={paying} invoice={inv} onClose={() => setPaying(false)} onSaved={reload} />
    </>
  );
}
