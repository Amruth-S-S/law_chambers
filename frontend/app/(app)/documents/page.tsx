"use client";

import { useState } from "react";
import { DocumentTable, UploadButton } from "@/components/documents";
import { MasterOptions } from "@/components/MasterSelect";
import { Empty, ErrorNote, Loading, PageHeader, Pagination } from "@/components/ui";
import { useApi, useDebounced } from "@/lib/hooks";
import type { DocumentItem, Page } from "@/lib/types";

export default function DocumentsPage() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 350);
  const { data, error, loading, reload } = useApi<Page<DocumentItem>>("/documents", { q: dq, category, page, page_size: 25 });

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle="Petitions, affidavits, orders and judgments across all cases"
        actions={<UploadButton onSaved={reload} />}
      />
      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_220px]">
        <input
          className="input"
          placeholder="Search titles, file names, case numbers and the text inside PDFs and Word files"
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
          aria-label="Search documents"
        />
        <select className="input" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label="Document type">
          <MasterOptions master="document_categories" blank="All types" />
        </select>
      </div>
      <div className="overflow-hidden card">
        {error && <div className="p-4"><ErrorNote message={error} onRetry={reload} /></div>}
        {loading && !data && <Loading />}
        {data && data.items.length === 0 ? (
          <Empty title={dq ? `Nothing found for "${dq}"` : "No documents uploaded yet"}>
            {dq ? "Scanned PDFs without a text layer can only be found by title, tags or case number." : "Upload from here or from a case's Documents tab."}
          </Empty>
        ) : data && <DocumentTable docs={data.items} onChanged={reload} />}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </div>
    </>
  );
}
