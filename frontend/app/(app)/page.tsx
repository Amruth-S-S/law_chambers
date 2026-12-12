"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Briefcase, CalendarDays, CalendarPlus, Gavel, Printer } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { AddHearingModal, RecordHearingModal } from "@/components/hearing";
import { Button, ErrorNote, LinkButton, Loading, PriorityMark, StatusBadge, cx } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { fmtDate, fmtINR0, parseDate, relDay } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Dashboard, Hearing } from "@/lib/types";

function groupByCourt(list: Hearing[]) {
  const map = new Map<string, Hearing[]>();
  for (const h of list) map.set(h.case.court_name, [...(map.get(h.case.court_name) || []), h]);
  return [...map.entries()];
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** One diary line: hall/time in the margin, matter on the page. */
function DiaryEntry({ h, onRecord }: { h: Hearing; onRecord?: (h: Hearing) => void }) {
  const done = h.status !== "scheduled";
  return (
    <li className="grid grid-cols-[4.5rem_1fr] gap-x-4 py-3 sm:grid-cols-[5.5rem_1fr_auto]">
      <div className="pt-0.5 text-right text-xs leading-5 text-muted">
        {h.case.court_hall && <div className="font-medium text-ink-soft">{h.case.court_hall}</div>}
        {h.hearing_time && <div>{h.hearing_time}</div>}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link href={`/cases/${h.case.id}`} className="font-medium text-navy hover:underline">
            {h.case.case_number}
          </Link>
          {done && <StatusBadge status={h.status} />}
        </div>
        <div className={cx("font-serif text-[1.05rem] leading-snug", done ? "text-muted" : "text-ink")}>{h.case.title}</div>
        <div className="mt-0.5 text-sm text-muted">
          {[h.purpose, h.case.clients.map((c) => c.name).join(", ")].filter(Boolean).join(" for ")}
        </div>
        {h.outcome && <div className="mt-1 text-sm text-ink-soft">{h.outcome}</div>}
      </div>
      {onRecord && !done && (
        <div className="col-start-2 mt-2 sm:col-start-3 sm:mt-0">
          <Button size="sm" onClick={() => onRecord(h)}>Record outcome</Button>
        </div>
      )}
    </li>
  );
}

function AttentionRow({ href, count, text, urgent }: { href: string; count: number; text: string; urgent?: boolean }) {
  if (!count) return null;
  return (
    <li>
      <Link href={href} className="flex items-baseline gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-navy-wash">
        <span className={cx("min-w-8 text-right font-serif text-xl font-semibold num", urgent ? "text-tape" : "text-ink")}>{count}</span>
        <span className="text-sm text-ink-soft">{text}</span>
      </Link>
    </li>
  );
}

function StatTile({ href, label, value, icon: Icon, tone }: {
  href: string; label: string; value: number; icon: React.ElementType; tone: "navy" | "gold" | "ledger" | "tape";
}) {
  const tones = {
    navy: "from-navy/15 to-navy/5 text-navy",
    gold: "from-gold/25 to-gold/5 text-amber",
    ledger: "from-ledger/15 to-ledger/5 text-ledger",
    tape: "from-tape/15 to-tape/5 text-tape",
  };
  return (
    <Link href={href} className="card group flex items-center gap-4 p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg">
      <span className={cx("grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br", tones[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block font-serif text-2xl font-semibold leading-none text-ink num">{value}</span>
        <span className="mt-1 block truncate text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      </span>
    </Link>
  );
}

export default function TodayPage() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<Dashboard>("/dashboard");
  const [recording, setRecording] = useState<Hearing | null>(null);
  const [adding, setAdding] = useState(false);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  const today = parseDate(data.today)!;
  const s = data.stats;
  const courts = groupByCourt(data.todays_hearings);
  const tomorrow = groupByCourt(data.tomorrows_hearings);
  const attention = s.hearings_pending_update + s.overdue_tasks + s.pending_client_documents + s.drafts_in_review + s.drafts_changes_requested + s.cases_without_next_date;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:col-span-2 no-print">
        <StatTile href="/hearings" label="Hearings today" value={s.hearings_today} icon={Gavel} tone="navy" />
        <StatTile href="/hearings" label="Next 7 days" value={s.hearings_this_week} icon={CalendarDays} tone="gold" />
        <StatTile href="/cases?status=active" label="Active cases" value={s.active_cases} icon={Briefcase} tone="ledger" />
        <StatTile href="/tasks" label="Overdue tasks" value={s.overdue_tasks} icon={AlertTriangle} tone="tape" />
      </div>
      {/* the diary page */}
      <section className="relative overflow-hidden card">
        <span className="pointer-events-none absolute inset-y-0 left-[7.25rem] hidden w-px bg-gold/40 sm:block" aria-hidden />
        <header className="night-gradient relative flex flex-wrap items-end gap-x-6 gap-y-3 px-5 pb-6 pt-7 text-white sm:pl-[7.75rem]">
          <div className="bg-gradient-to-b from-gold-soft to-gold bg-clip-text font-serif text-7xl leading-[0.85] font-semibold text-transparent num sm:absolute sm:left-5 sm:top-6 sm:w-[5.5rem] sm:pr-1 sm:text-right">
            {today.getDate()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-serif text-2xl font-semibold leading-tight">
              {today.toLocaleDateString("en-IN", { weekday: "long" })}
            </div>
            <div className="text-white/60">{today.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</div>
            <p className="mt-3 text-sm text-white/80">
              {greeting()}, {data.user.name.split(" ")[0]}.{" "}
              {s.hearings_today
                ? `${s.hearings_today} ${s.hearings_today === 1 ? "matter" : "matters"} listed today in ${courts.length} ${courts.length === 1 ? "court" : "courts"}.`
                : "No matters are listed for today."}
            </p>
          </div>
          <div className="flex gap-2 no-print">
            {can("hearings.edit") && (
              <Button size="sm" onClick={() => setAdding(true)}>
                <CalendarPlus className="size-4" aria-hidden /> Add hearing
              </Button>
            )}
            <LinkButton size="sm" href={apiUrl("/hearings/cause-list/pdf", { day: data.today })} target="_blank">
              <Printer className="size-4" aria-hidden /> Cause list
            </LinkButton>
          </div>
        </header>

        <div className="px-5 pb-6">
          {courts.length === 0 && (
            <p className="py-10 text-center text-sm text-muted sm:pl-[6.5rem] sm:text-left">
              A free day in court. Use it for drafting and pending work on the right.
            </p>
          )}
          {courts.map(([court, list]) => (
            <div key={court} className="pt-5">
              <h3 className="text-sm font-semibold text-ink sm:pl-[6.5rem]">
                {court} <span className="font-normal text-muted num">({list.length})</span>
              </h3>
              <ul className="divide-y divide-rule">
                {list.map((h) => (
                  <DiaryEntry key={h.id} h={h} onRecord={can("hearings.edit") ? setRecording : undefined} />
                ))}
              </ul>
            </div>
          ))}

          <div className="mt-8 border-t border-dashed border-rule-strong pt-5">
            <h3 className="font-serif text-lg font-semibold sm:pl-[6.5rem]">
              Tomorrow <span className="text-base font-normal text-muted num">({data.tomorrows_hearings.length})</span>
            </h3>
            {tomorrow.length === 0 && <p className="mt-2 text-sm text-muted sm:pl-[6.5rem]">Nothing listed yet.</p>}
            {tomorrow.map(([court, list]) => (
              <div key={court} className="pt-3">
                <h4 className="text-sm text-muted sm:pl-[6.5rem]">{court}</h4>
                <ul className="divide-y divide-rule">
                  {list.map((h) => (
                    <DiaryEntry key={h.id} h={h} />
                  ))}
                </ul>
              </div>
            ))}
            <div className="mt-4 sm:pl-[6.5rem]">
              <Link href="/hearings" className="text-sm text-navy hover:underline">
                Open the calendar ({s.hearings_this_week} hearings in the next 7 days)
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* right column */}
      <aside className="space-y-6">
        <section className="card p-4">
          <h2 className="mb-2 font-semibold">Needs attention</h2>
          {attention === 0 ? (
            <p className="py-2 text-sm text-muted">All caught up. Nothing is overdue.</p>
          ) : (
            <ul>
              <AttentionRow href="/hearings?view=pending" count={s.hearings_pending_update} urgent text="past hearings without an outcome or next date" />
              <AttentionRow href="/cases?status=active&sort=next_hearing" count={s.cases_without_next_date} text="active cases with no next date" />
              <AttentionRow href="/tasks" count={s.overdue_tasks} urgent text="overdue tasks" />
              <AttentionRow href="/drafting?status=in_review" count={s.drafts_in_review} text="drafts awaiting advocate review" />
              <AttentionRow href="/drafting?status=changes_requested" count={s.drafts_changes_requested} text="drafts sent back for changes" />
              <AttentionRow href="/clients?tab=documents" count={s.pending_client_documents} text="documents awaited from clients" />
            </ul>
          )}
        </section>

        {data.tasks.length > 0 && (
          <section className="card p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">Due this week</h2>
              <Link href="/tasks" className="text-sm text-navy hover:underline">All tasks</Link>
            </div>
            <ul className="space-y-2.5">
              {data.tasks.slice(0, 7).map((t) => (
                <li key={t.id} className="text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-ink">{t.title}</span>
                    <PriorityMark priority={t.priority} />
                  </div>
                  <div className={cx("text-xs", t.is_overdue ? "text-tape" : "text-muted")}>
                    {relDay(t.due_date) || fmtDate(t.due_date)}
                    {t.case_number && <> for {t.case_number}</>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.billing && (
          <section className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Fees</h2>
              <Link href="/billing" className="text-sm text-navy hover:underline">Billing</Link>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Outstanding</dt>
                <dd className="font-medium num">{fmtINR0(data.billing.outstanding)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Collected this month</dt>
                <dd className="font-medium text-ledger num">{fmtINR0(data.billing.collected_this_month)}</dd>
              </div>
              {data.billing.overdue_invoices > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Overdue invoices</dt>
                  <dd>
                    <Link href="/billing?overdue=1" className="font-medium text-tape hover:underline num">{data.billing.overdue_invoices}</Link>
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}

        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Recently updated</h2>
            <span className="text-sm text-muted num">{s.active_cases} active</span>
          </div>
          <ul className="space-y-2.5">
            {data.recent_cases.map((c) => (
              <li key={c.id} className="text-sm">
                <Link href={`/cases/${c.id}`} className="block hover:text-navy">
                  <span className="font-medium">{c.case_number}</span>
                  <span className="block truncate text-muted">{c.title}</span>
                </Link>
              </li>
            ))}
            {data.recent_cases.length === 0 && (
              <li className="text-sm text-muted">
                No cases yet. <Link href="/cases/new" className="text-navy underline">Register the first case</Link>.
              </li>
            )}
          </ul>
        </section>
      </aside>

      <RecordHearingModal hearing={recording} onClose={() => setRecording(null)} onSaved={reload} />
      <AddHearingModal open={adding} defaultDate={data.today} onClose={() => setAdding(false)} onSaved={reload} />
    </div>
  );
}
