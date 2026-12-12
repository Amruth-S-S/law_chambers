"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { DocRequestList } from "@/components/clientwork";
import { Empty, ErrorNote, LinkButton, Loading, PageHeader, Pagination, Tabs } from "@/components/ui";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Client, DocRequest, Page } from "@/lib/types";

function AwaitedDocuments() {
  const { data, reload } = useApi<DocRequest[]>("/document-requests", { status: "pending" });
  return (
    <div className="card">
      {!data ? <Loading /> : <DocRequestList requests={data} onChanged={reload} showClient />}
    </div>
  );
}

export default function ClientsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [tab, setTab] = useState(params.get("tab") || "all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const { data, error, loading, reload } = useApi<Page<Client>>(tab === "all" ? "/clients" : null, { q: dq, page, page_size: 25 });

  return (
    <>
      <PageHeader
        title="Clients"
        actions={can("clients.edit") && <LinkButton href="/clients/new" variant="primary"><Plus className="size-4" aria-hidden /> Add client</LinkButton>}
      />
      <Tabs tabs={[{ key: "all", label: "All clients" }, { key: "documents", label: "Awaited documents" }]} active={tab} onChange={(k) => { setTab(k); router.replace(k === "all" ? "/clients" : "/clients?tab=documents"); }} />
      {tab === "documents" ? <AwaitedDocuments /> : (
        <>
          <input className="input mb-4 max-w-md" placeholder="Name, phone, e-mail or city" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search clients" />
          <div className="overflow-hidden card">
            {error && <div className="p-4"><ErrorNote message={error} onRetry={reload} /></div>}
            {loading && !data && <Loading />}
            {data && data.items.length === 0 && (
              <Empty title={dq ? "No clients match" : "No clients yet"}>{dq ? "Check the spelling or search by phone number." : "Add your first client to link cases, meetings and invoices."}</Empty>
            )}
            {data && data.items.length > 0 && (
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr><th>Client</th><th>Contact</th><th>City</th><th className="text-right">Cases</th><th>Awaited</th></tr>
                  </thead>
                  <tbody>
                    {data.items.map((c) => (
                      <tr key={c.id} className="cursor-pointer" onClick={() => router.push(`/clients/${c.id}`)}>
                        <td>
                          <Link href={`/clients/${c.id}`} className="font-medium text-navy hover:underline" onClick={(e) => e.stopPropagation()}>{c.name}</Link>
                          {c.client_type === "organisation" && c.contact_person && <div className="text-xs text-muted">Attn. {c.contact_person}</div>}
                          {c.client_type === "individual" && c.occupation && <div className="text-xs text-muted">{c.occupation}</div>}
                        </td>
                        <td className="text-sm">
                          {c.phone && <a href={`tel:${c.phone}`} className="block hover:text-navy" onClick={(e) => e.stopPropagation()}>{c.phone}</a>}
                          {c.email && <span className="block text-xs text-muted">{c.email}</span>}
                        </td>
                        <td className="text-ink-soft">{c.city || "—"}</td>
                        <td className="text-right num">
                          {c.active_case_count}
                          {c.case_count > c.active_case_count && <span className="text-xs text-muted"> / {c.case_count}</span>}
                        </td>
                        <td>{c.pending_documents > 0 ? <span className="text-sm text-amber">{c.pending_documents} document{c.pending_documents > 1 ? "s" : ""}</span> : <span className="text-faint">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
          </div>
        </>
      )}
    </>
  );
}
