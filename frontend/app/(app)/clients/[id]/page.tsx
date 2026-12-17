"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Mail, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { InvoiceTable, PaymentModal, PaymentTable } from "@/components/billing";
import { DocRequestList, DocRequestModal, MeetingList, MeetingModal } from "@/components/clientwork";
import { DocumentTable, UploadButton } from "@/components/documents";
import { useMasterLabel } from "@/components/MasterSelect";
import {
  Button, Empty, ErrorNote, KeyValue, LinkButton, Loading, PageHeader, Panel, StatusBadge, Tabs, cx, useConfirm, useToast,
} from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { fmtDate, fmtINR } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { ClientDetail, DocumentItem, Invoice, Page, Payment } from "@/lib/types";

function BillingTab({ c, onChanged }: { c: ClientDetail; onChanged: () => void }) {
  const { can } = useAuth();
  const { data: invoices, reload: r1 } = useApi<Page<Invoice>>("/invoices", { client_id: c.id, page_size: 100 });
  const { data: payments, reload: r2 } = useApi<Page<Payment>>("/payments", { client_id: c.id, page_size: 100 });
  const [paying, setPaying] = useState(false);
  const reload = () => { r1(); r2(); onChanged(); };
  const L = c.ledger;
  return (
    <div className="space-y-5">
      {L && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-4">
          {([["Billed", L.total_invoiced, ""], ["Received", L.total_received, "text-ledger"], ["Outstanding", L.outstanding, L.outstanding > 0 ? "text-tape" : ""], ["Advance held", L.advance_available, ""]] as [string, number, string][]).map(([k, v, tone]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <div className="text-xs text-muted">{k}</div>
              <div className={cx("font-serif text-xl font-semibold num", tone)}>{fmtINR(v)}</div>
            </div>
          ))}
        </div>
      )}
      <Panel title="Invoices" flush actions={can("billing.edit") && <LinkButton size="sm" variant="primary" href={`/billing/invoices/new?client_id=${c.id}`}>New invoice</LinkButton>}>
        {!invoices ? <Loading /> : <InvoiceTable invoices={invoices.items} showClient={false} />}
      </Panel>
      <Panel title="Payments" flush actions={can("billing.edit") && <Button size="sm" onClick={() => setPaying(true)}>Record payment</Button>}>
        {!payments ? <Loading /> : <PaymentTable payments={payments.items} onChanged={reload} showClient={false} />}
      </Panel>
      <PaymentModal open={paying} client={{ id: c.id, name: c.name }} onClose={() => setPaying(false)} onSaved={reload} />
    </div>
  );
}

function DocumentsTab({ c }: { c: ClientDetail }) {
  const { data, reload } = useApi<Page<DocumentItem>>("/documents", { client_id: c.id, page_size: 200 });
  return (
    <Panel title="Documents" flush actions={<UploadButton client={{ id: c.id, name: c.name }} onSaved={reload} />}>
      {!data ? <Loading /> : <DocumentTable docs={data.items} onChanged={reload} />}
    </Panel>
  );
}

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const typeLabel = useMasterLabel("client_types");
  const ask = useConfirm();
  const { can } = useAuth();
  const { data: c, error, reload } = useApi<ClientDetail>(`/clients/${id}`);
  const [tab, setTab] = useState("overview");
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!c) return <Loading />;
  const ref = { id: c.id, name: c.name };

  const remove = async () => {
    if (!(await ask(`Delete client ${c.name}?`))) return;
    try {
      await api(`/clients/${c.id}`, { method: "DELETE" });
      toast("Client deleted");
      router.push("/clients");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  const pendingDocs = c.document_requests.filter((r) => r.status === "pending").length;
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "cases", label: "Cases", count: c.cases.length },
    { key: "meetings", label: "Meetings", count: c.meetings.length },
    { key: "awaited", label: "Awaited documents", count: pendingDocs },
    { key: "documents", label: "Documents" },
    ...(can("billing.view") ? [{ key: "billing", label: "Fees" }] : []),
  ];
  const address = [c.address, c.city, c.state, c.pincode].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader
        back={{ href: "/clients", label: "Clients" }}
        title={c.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-navy"><Phone className="size-3.5" aria-hidden />{c.phone}</a>}
            {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-navy"><Mail className="size-3.5" aria-hidden />{c.email}</a>}
            {c.ledger && c.ledger.outstanding > 0 && <span className="text-tape">{fmtINR(c.ledger.outstanding)} outstanding</span>}
          </span>
        }
        actions={
          <>
            {can("cases.edit") && <LinkButton href={`/cases/new?client_id=${c.id}`}><Plus className="size-4" aria-hidden /> New case</LinkButton>}
            {can("clients.edit") && <LinkButton href={`/clients/${c.id}/edit`}><Pencil className="size-4" aria-hidden /> Edit</LinkButton>}
            {can("clients.delete") && <Button variant="danger" onClick={remove}><Trash2 className="size-4" aria-hidden /> Delete</Button>}
          </>
        }
      />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Contact details">
            <KeyValue items={[
              ["Client type", typeLabel(c.client_type)],
              [c.client_type !== "individual" ? "Contact person" : "Occupation", c.client_type !== "individual" ? c.contact_person : c.occupation],
              ["Mobile", c.phone],
              ["Other phone", c.alt_phone],
              ["E-mail", c.email],
              ["Address", address],
              ["GSTIN", c.gstin],
              ["PAN", c.pan],
              ["Aadhaar", c.aadhaar ? `XXXX XXXX ${c.aadhaar.slice(-4)}` : null],
              ["Client since", fmtDate(c.created_at)],
            ]} />
            {c.notes && <p className="mt-4 whitespace-pre-wrap border-t border-rule pt-3 text-sm text-ink-soft">{c.notes}</p>}
          </Panel>
          <div className="space-y-5">
            <Panel title="Cases" flush>
              {c.cases.length === 0 ? <Empty title="No cases yet" /> : (
                <ul className="divide-y divide-rule">
                  {c.cases.slice(0, 6).map((k) => (
                    <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <Link href={`/cases/${k.id}`} className="min-w-0">
                        <span className="block font-medium text-navy">{k.case_number}</span>
                        <span className="block truncate text-sm text-muted">{k.title}</span>
                      </Link>
                      <div className="shrink-0 text-right text-xs text-muted">
                        <StatusBadge status={k.status} />
                        {k.next_hearing_date && <div className="mt-1">Next {fmtDate(k.next_hearing_date)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            {pendingDocs > 0 && (
              <Panel title="Awaited from client" flush>
                <DocRequestList requests={c.document_requests.filter((r) => r.status === "pending")} onChanged={reload} />
              </Panel>
            )}
          </div>
        </div>
      )}

      {tab === "cases" && (
        <Panel title="Cases" flush>
          {c.cases.length === 0 ? <Empty title="No cases yet" /> : (
            <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Case</th><th>Court</th><th>Next date</th><th>Status</th></tr></thead>
              <tbody>
                {c.cases.map((k) => (
                  <tr key={k.id}>
                    <td><Link href={`/cases/${k.id}`} className="font-medium text-navy hover:underline">{k.case_number}</Link><div className="font-serif text-ink">{k.title}</div></td>
                    <td className="text-ink-soft">{k.court_name}</td>
                    <td className="num">{fmtDate(k.next_hearing_date)}</td>
                    <td><StatusBadge status={k.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "meetings" && (
        <Panel title="Meetings and consultations" flush actions={can("clients.edit") && <Button size="sm" variant="primary" onClick={() => setMeetingOpen(true)}><Plus className="size-4" aria-hidden /> Record meeting</Button>}>
          <MeetingList meetings={c.meetings} client={ref} onChanged={reload} />
        </Panel>
      )}

      {tab === "awaited" && (
        <Panel title="Documents awaited from client" flush actions={can("clients.edit") && <Button size="sm" variant="primary" onClick={() => setReqOpen(true)}><Plus className="size-4" aria-hidden /> Add</Button>}>
          <DocRequestList requests={c.document_requests} onChanged={reload} />
        </Panel>
      )}

      {tab === "documents" && <DocumentsTab c={c} />}
      {tab === "billing" && <BillingTab c={c} onChanged={reload} />}

      <MeetingModal open={meetingOpen} client={ref} onClose={() => setMeetingOpen(false)} onSaved={reload} />
      <DocRequestModal open={reqOpen} client={ref} onClose={() => setReqOpen(false)} onSaved={reload} />
    </>
  );
}
