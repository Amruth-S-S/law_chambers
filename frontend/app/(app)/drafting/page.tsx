"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FilePlus2, Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge, Empty, LinkButton, Loading, PageHeader, StatusBadge, Tabs } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Draft, Template } from "@/lib/types";

const STATUS_FILTERS = [
  { key: "all", label: "All drafts" },
  { key: "draft", label: "In progress" },
  { key: "in_review", label: "Awaiting review" },
  { key: "changes_requested", label: "Changes requested" },
  { key: "approved", label: "Approved" },
  { key: "filed", label: "Filed" },
];

function DraftsList() {
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState(params.get("status") || "all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const { data } = useApi<Draft[]>("/drafts", { status, q: dq });
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search draft titles" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search drafts" />
        <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); router.replace(`/drafting?status=${e.target.value}`); }} aria-label="Status">
          {STATUS_FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>
      <section className="overflow-hidden card">
        {!data ? <Loading /> : data.length === 0 ? (
          <Empty title="No drafts here" action={<LinkButton href="/drafting/new" variant="primary">Start a draft</LinkButton>}>
            Drafts are generated from approved templates and filled with case and client details.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Draft</th><th>Case / client</th><th>Prepared by</th><th>Updated</th><th>Status</th></tr></thead>
              <tbody>
                {data.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/drafting/drafts/${d.id}`} className="font-medium text-navy hover:underline">{d.title}</Link>
                      <div className="text-xs text-muted">{d.template_name || "Blank draft"}</div>
                    </td>
                    <td className="text-sm">{d.case_number || "—"}{d.client_name && <div className="text-xs text-muted">{d.client_name}</div>}</td>
                    <td className="text-sm text-ink-soft">{d.created_by?.name || "—"}</td>
                    <td className="whitespace-nowrap text-sm text-muted">{fmtDate(d.updated_at)}</td>
                    <td>
                      <StatusBadge status={d.status} />
                      {d.reviewed_by && d.status === "approved" && <div className="mt-0.5 text-xs text-muted">by {d.reviewed_by.name}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function TemplatesList() {
  const { can } = useAuth();
  const { data } = useApi<Template[]>("/templates");
  return (
    <section className="overflow-hidden card">
      {!data ? <Loading /> : data.length === 0 ? <Empty title="No templates" /> : (
        <ul className="divide-y divide-rule">
          {data.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/drafting/templates/${t.id}`} className="font-medium text-navy hover:underline">{t.name}</Link>
                  <Badge>{label(t.category)}</Badge>
                  {t.is_approved ? <Badge tone="ledger">Approved</Badge> : <Badge tone="amber">Needs approval</Badge>}
                </div>
                <div className="text-xs text-muted">
                  {t.placeholders.length} fields
                  {t.approved_by && <>, approved by {t.approved_by.name} on {fmtDate(t.approved_at)}</>}
                  {t.description && !t.is_approved && <>. {t.description}</>}
                </div>
              </div>
              {t.is_approved && can("drafts.edit") && (
                <LinkButton size="sm" href={`/drafting/new?template_id=${t.id}`}>Use template</LinkButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function DraftingPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [tab, setTab] = useState(params.get("tab") || "drafts");
  return (
    <>
      <PageHeader
        title="Drafting"
        subtitle="Every draft is reviewed by an advocate before filing. Unapproved exports carry a DRAFT mark."
        actions={
          <>
            {can("templates.edit") && <LinkButton href="/drafting/templates/new"><Plus className="size-4" aria-hidden /> New template</LinkButton>}
            {can("drafts.edit") && <LinkButton href="/drafting/new" variant="primary"><FilePlus2 className="size-4" aria-hidden /> New draft</LinkButton>}
          </>
        }
      />
      <Tabs tabs={[{ key: "drafts", label: "Drafts" }, { key: "templates", label: "Templates" }]} active={tab}
        onChange={(k) => { setTab(k); router.replace(k === "drafts" ? "/drafting" : "/drafting?tab=templates"); }} />
      {tab === "drafts" ? <DraftsList /> : <TemplatesList />}
    </>
  );
}
