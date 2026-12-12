"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ExpenseModal, ExpenseTable, InvoiceTable, PaymentModal, PaymentTable } from "@/components/billing";
import { MasterOptions } from "@/components/MasterSelect";
import { Button, Checkbox, LinkButton, Loading, Options, PageHeader, Pagination, Tabs, cx } from "@/components/ui";
import { fmtINR } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Expense, Invoice, Page, Payment } from "@/lib/types";

function Invoices({ version }: { version: number }) {
  const params = useSearchParams();
  const [status, setStatus] = useState("all");
  const [overdue, setOverdue] = useState(params.get("overdue") === "1");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const { data } = useApi<Page<Invoice>>("/invoices", { status, overdue: overdue || undefined, q: dq, page, page_size: 25, v: version });
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="Invoice number or client" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search invoices" />
        <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
          <option value="all">All invoices</option>
          <option value="open">Unpaid</option>
          <Options values={["draft", "issued", "partially_paid", "paid", "cancelled"]} />
        </select>
        <Checkbox checked={overdue} onChange={(v) => { setOverdue(v); setPage(1); }}>Overdue only</Checkbox>
      </div>
      <section className="overflow-hidden card">
        {!data ? <Loading /> : <InvoiceTable invoices={data.items} />}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </section>
    </>
  );
}

function Payments({ version, onChanged }: { version: number; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const [advances, setAdvances] = useState(false);
  const { data, reload } = useApi<Page<Payment>>("/payments", { page, page_size: 25, advances_only: advances || undefined, v: version });
  return (
    <>
      <div className="mb-3"><Checkbox checked={advances} onChange={(v) => { setAdvances(v); setPage(1); }}>Only advances not yet applied</Checkbox></div>
      <section className="overflow-hidden card">
        {!data ? <Loading /> : <PaymentTable payments={data.items} onChanged={() => { reload(); onChanged(); }} />}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </section>
    </>
  );
}

function Expenses({ version, onChanged }: { version: number; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const [unbilled, setUnbilled] = useState(false);
  const [category, setCategory] = useState("");
  const { data, reload } = useApi<Page<Expense>>("/expenses", { page, page_size: 50, unbilled: unbilled || undefined, category, v: version });
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label="Category">
          <MasterOptions master="expense_categories" blank="All categories" />
        </select>
        <Checkbox checked={unbilled} onChange={(v) => { setUnbilled(v); setPage(1); }}>Recoverable, not yet billed</Checkbox>
      </div>
      <section className="overflow-hidden card">
        {!data ? <Loading /> : <ExpenseTable expenses={data.items} onChanged={() => { reload(); onChanged(); }} />}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </section>
    </>
  );
}

export default function BillingPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [tab, setTab] = useState(params.get("tab") || "invoices");
  const [version, setVersion] = useState(0);
  const [paying, setPaying] = useState(false);
  const [spending, setSpending] = useState(false);
  const { data: s, reload } = useApi<Record<string, number>>("/billing/summary", { v: version });
  const bump = () => { setVersion((v) => v + 1); reload(); };

  const strip: [string, number | undefined, string][] = [
    ["Outstanding", s?.outstanding, ""],
    ["Overdue", s?.overdue, s?.overdue ? "text-tape" : ""],
    ["Collected this month", s?.collected_this_month, "text-ledger"],
    ["Advances held", s?.advances_held, ""],
    ["Expenses not billed", s?.unbilled_expenses, s?.unbilled_expenses ? "text-amber" : ""],
  ];

  return (
    <>
      <PageHeader
        title="Billing"
        actions={can("billing.edit") && (
          <>
            <Button onClick={() => setSpending(true)}>Add expense</Button>
            <Button onClick={() => setPaying(true)}>Record payment</Button>
            <LinkButton href="/billing/invoices/new" variant="primary"><Plus className="size-4" aria-hidden /> New invoice</LinkButton>
          </>
        )}
      />
      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-3 lg:grid-cols-5">
        {strip.map(([k, v, tone]) => (
          <div key={k} className="bg-surface px-4 py-3">
            <div className="text-xs text-muted">{k}</div>
            <div className={cx("font-serif text-xl font-semibold num", tone)}>{s ? fmtINR(v) : "…"}</div>
          </div>
        ))}
      </div>
      <Tabs
        tabs={[{ key: "invoices", label: "Invoices" }, { key: "payments", label: "Payments" }, { key: "expenses", label: "Expenses" }]}
        active={tab}
        onChange={(k) => { setTab(k); router.replace(k === "invoices" ? "/billing" : `/billing?tab=${k}`); }}
      />
      {tab === "invoices" && <Invoices version={version} />}
      {tab === "payments" && <Payments version={version} onChanged={bump} />}
      {tab === "expenses" && <Expenses version={version} onChanged={bump} />}
      <PaymentModal open={paying} onClose={() => setPaying(false)} onSaved={bump} />
      <ExpenseModal open={spending} onClose={() => setSpending(false)} onSaved={bump} />
    </>
  );
}
