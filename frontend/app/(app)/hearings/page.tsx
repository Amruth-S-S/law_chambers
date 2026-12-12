"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { AddHearingModal, RecordHearingModal } from "@/components/hearing";
import { Button, Empty, LinkButton, Loading, PageHeader, StatusBadge, Tabs, cx } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { addDays, fmtDate, isoDate, todayIso } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Hearing } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

function DayList({ day, hearings, onRecord }: { day: string; hearings: Hearing[]; onRecord?: (h: Hearing) => void }) {
  const courts = new Map<string, Hearing[]>();
  for (const h of hearings) courts.set(h.case.court_name, [...(courts.get(h.case.court_name) || []), h]);
  return (
    <section className="card">
      <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div>
          <h2 className="font-serif text-lg font-semibold">{fmtDate(day, { weekday: "long", year: undefined })}</h2>
          <p className="text-xs text-muted">{hearings.length} {hearings.length === 1 ? "matter" : "matters"}</p>
        </div>
        <LinkButton size="sm" href={apiUrl("/hearings/cause-list/pdf", { day })} target="_blank">
          <Printer className="size-4" aria-hidden /> Print
        </LinkButton>
      </header>
      {hearings.length === 0 ? <Empty title="No hearings on this day" /> : (
        <div className="divide-y divide-rule">
          {[...courts.entries()].map(([court, list]) => (
            <div key={court} className="px-4 py-3">
              <h3 className="mb-1 text-sm font-semibold">{court}</h3>
              <ul className="space-y-3">
                {list.map((h) => (
                  <li key={h.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/cases/${h.case.id}?tab=hearings`} className="font-medium text-navy hover:underline">{h.case.case_number}</Link>
                      {h.case.court_hall && <span className="text-xs text-muted">{h.case.court_hall}</span>}
                      {h.status !== "scheduled" && <StatusBadge status={h.status} />}
                    </div>
                    <div className="font-serif text-ink">{h.case.title}</div>
                    {h.purpose && <div className="text-xs text-muted">{h.purpose}</div>}
                    {onRecord && h.status === "scheduled" && day <= todayIso() && (
                      <Button size="sm" className="mt-1.5" onClick={() => onRecord(h)}>Record outcome</Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PendingUpdates({ onRecord, version }: { onRecord?: (h: Hearing) => void; version: number }) {
  const { data } = useApi<Hearing[]>("/hearings/pending-updates", { v: version });
  if (!data) return <Loading />;
  return (
    <section className="card">
      <p className="border-b border-rule px-4 py-3 text-sm text-muted">
        These hearings have passed but no outcome or next date was recorded. Update them so the diary stays correct.
      </p>
      {data.length === 0 ? <Empty title="Every past hearing has been updated" /> : (
        <div className="table-scroll">
        <table className="table">
          <thead><tr><th>Date</th><th>Case</th><th>Court</th><th>Purpose</th><th /></tr></thead>
          <tbody>
            {data.map((h) => (
              <tr key={h.id}>
                <td className="whitespace-nowrap text-tape num">{fmtDate(h.hearing_date)}</td>
                <td><Link href={`/cases/${h.case.id}`} className="font-medium text-navy hover:underline">{h.case.case_number}</Link><div className="font-serif">{h.case.title}</div></td>
                <td className="text-ink-soft">{h.case.court_name}</td>
                <td className="text-ink-soft">{h.purpose || "—"}</td>
                <td className="text-right">{onRecord && <Button size="sm" onClick={() => onRecord(h)}>Record outcome</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}

export default function HearingsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [view, setView] = useState(params.get("view") || "calendar");
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState(todayIso());
  const [recording, setRecording] = useState<Hearing | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);

  const grid = useMemo(() => monthGrid(month), [month]);
  const { data, loading, reload } = useApi<Hearing[]>("/hearings", {
    start: isoDate(grid[0]), end: isoDate(grid[41]), status: "all", v: version,
  });
  const byDay = useMemo(() => {
    const m = new Map<string, Hearing[]>();
    for (const h of data || []) if (h.status !== "cancelled") m.set(h.hearing_date, [...(m.get(h.hearing_date) || []), h]);
    return m;
  }, [data]);
  const refresh = () => {
    setVersion((v) => v + 1);
    reload();
  };
  const today = todayIso();
  const record = can("hearings.edit") ? setRecording : undefined;

  return (
    <>
      <PageHeader
        title="Hearings"
        actions={can("hearings.edit") && (
          <Button variant="primary" onClick={() => setAdding(true)}><CalendarPlus className="size-4" aria-hidden /> Schedule hearing</Button>
        )}
      />
      <Tabs
        tabs={[{ key: "calendar", label: "Calendar" }, { key: "pending", label: "Pending updates" }]}
        active={view}
        onChange={(k) => { setView(k); router.replace(k === "calendar" ? "/hearings" : "/hearings?view=pending"); }}
      />
      {view === "pending" ? <PendingUpdates onRecord={record} version={version} /> : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section className="card">
            <header className="flex items-center justify-between gap-2 border-b border-rule px-4 py-3">
              <h2 className="font-serif text-xl font-semibold">
                {month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
              </h2>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
                <Button size="sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(today); }}>Today</Button>
                <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight className="size-4" /></Button>
              </div>
            </header>
            {loading && !data ? <Loading /> : (
              <div className="grid grid-cols-7">
                {WEEKDAYS.map((w) => (
                  <div key={w} className={cx("border-b border-rule px-2 py-1.5 text-xs text-muted", w === "Sun" && "text-tape/70")}>{w}</div>
                ))}
                {grid.map((d) => {
                  const iso = isoDate(d);
                  const list = byDay.get(iso) || [];
                  const inMonth = d.getMonth() === month.getMonth();
                  const pendingPast = list.some((h) => h.status === "scheduled" && iso < today);
                  return (
                    <button
                      key={iso}
                      onClick={() => setSelected(iso)}
                      aria-label={`${fmtDate(iso)}: ${list.length} hearings`}
                      aria-pressed={selected === iso}
                      className={cx(
                        "min-h-[84px] border-b border-r border-rule p-1.5 text-left align-top transition-colors last:border-r-0 [&:nth-child(7n)]:border-r-0",
                        !inMonth && "bg-paper/60",
                        selected === iso ? "bg-navy-wash" : "hover:bg-paper",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className={cx(
                          "inline-grid size-6 place-items-center rounded-full text-xs num",
                          iso === today ? "bg-navy font-semibold text-white" : inMonth ? "text-ink" : "text-faint",
                        )}>{d.getDate()}</span>
                        {list.length > 0 && (
                          <span className={cx("text-xs font-semibold num", pendingPast ? "text-tape" : "text-navy")}>{list.length}</span>
                        )}
                      </div>
                      <div className="mt-1 hidden space-y-0.5 sm:block">
                        {list.slice(0, 2).map((h) => (
                          <div key={h.id} className="truncate text-[0.7rem] leading-tight text-ink-soft">{h.case.case_number}</div>
                        ))}
                        {list.length > 2 && <div className="text-[0.7rem] text-muted">+{list.length - 2} more</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          <DayList day={selected} hearings={byDay.get(selected) || []} onRecord={record} />
        </div>
      )}
      <RecordHearingModal hearing={recording} onClose={() => setRecording(null)} onSaved={refresh} />
      <AddHearingModal open={adding} defaultDate={selected} onClose={() => setAdding(false)} onSaved={refresh} />
    </>
  );
}
