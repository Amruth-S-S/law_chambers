"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Empty, ErrorNote, LinkButton, Loading, Options, PageHeader, Pagination, PriorityMark, StatusBadge, cx } from "@/components/ui";
import { fmtDate, relDay } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { CaseListItem, Page } from "@/lib/types";
import { CASE_STATUSES } from "@/lib/types";
import { MasterOptions } from "@/components/MasterSelect";

export default function CasesPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [q, setQ] = useState(params.get("q") || "");
  const [status, setStatus] = useState(params.get("status") || "open");
  const [court, setCourt] = useState(params.get("court") || "");
  const [caseType, setCaseType] = useState("");
  const [sort, setSort] = useState(params.get("sort") || "next_hearing");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const urlQ = params.get("q") || "";
  useEffect(() => {
    setQ(urlQ);
    setPage(1);
  }, [urlQ]);
  const { data, error, loading, reload } = useApi<Page<CaseListItem>>("/cases", {
    q: dq, status, court, case_type: caseType, sort, page, page_size: 25,
  });

  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Cases"
        subtitle={data ? `${data.total} ${status === "open" ? "open" : ""} cases` : undefined}
        actions={can("cases.edit") && (
          <LinkButton href="/cases/new" variant="primary"><Plus className="size-4" aria-hidden /> Register case</LinkButton>
        )}
      />
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_160px_220px_200px_170px]">
        <input className="input" placeholder="Case number, party, client or CNR" value={q} onChange={(e) => reset(setQ)(e.target.value)} aria-label="Search cases" />
        <select className="input" value={status} onChange={(e) => reset(setStatus)(e.target.value)} aria-label="Status">
          <option value="open">Open cases</option>
          <option value="all">All cases</option>
          <Options values={CASE_STATUSES} />
        </select>
        <select className="input" value={court} onChange={(e) => reset(setCourt)(e.target.value)} aria-label="Court">
          <MasterOptions master="courts" blank="All courts" current={court} />
        </select>
        <select className="input" value={caseType} onChange={(e) => reset(setCaseType)(e.target.value)} aria-label="Case type">
          <MasterOptions master="case_types" blank="All case types" current={caseType} />
        </select>
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="next_hearing">Next date first</option>
          <option value="updated">Recently updated</option>
          <option value="case_number">Case number</option>
        </select>
      </div>

      <div className="overflow-hidden card">
        {error && <div className="p-4"><ErrorNote message={error} onRetry={reload} /></div>}
        {loading && !data && <Loading />}
        {data && data.items.length === 0 && (
          <Empty title={dq || court || caseType ? "No cases match these filters" : "No cases yet"}>
            {dq ? "Try a shorter search, or switch the status filter to all cases." : "Register a case to start tracking hearings, documents and fees."}
          </Empty>
        )}
        {data && data.items.length > 0 && (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Court</th>
                  <th>Next date</th>
                  <th>Stage</th>
                  <th>Client</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => {
                  const rel = relDay(c.next_hearing_date);
                  return (
                    <tr key={c.id} className="cursor-pointer" onClick={() => router.push(`/cases/${c.id}`)}>
                      <td className="min-w-[240px]">
                        <Link href={`/cases/${c.id}`} className="font-medium text-navy hover:underline" onClick={(e) => e.stopPropagation()}>
                          {c.case_number}
                        </Link>
                        <div className="font-serif text-[0.95rem] text-ink">{c.title}</div>
                        {c.case_type && <div className="text-xs text-muted">{c.case_type}</div>}
                      </td>
                      <td className="min-w-[160px] text-ink-soft">
                        {c.court_name}
                        {c.court_hall && <div className="text-xs text-muted">{c.court_hall}</div>}
                      </td>
                      <td className="whitespace-nowrap">
                        {c.next_hearing_date ? (
                          <>
                            <div className="num">{fmtDate(c.next_hearing_date)}</div>
                            {rel && <div className={cx("text-xs", rel === "Today" ? "font-medium text-navy" : "text-muted")}>{rel}</div>}
                          </>
                        ) : (
                          <span className={c.status === "active" ? "text-amber" : "text-faint"}>{c.status === "active" ? "Not fixed" : "—"}</span>
                        )}
                      </td>
                      <td className="text-ink-soft">{c.stage || "—"}</td>
                      <td className="text-ink-soft">{c.clients.map((k) => k.name).join(", ") || "—"}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge status={c.status} />
                          <PriorityMark priority={c.priority} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
      </div>
    </>
  );
}
