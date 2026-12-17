"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ChevronUp, CircleCheck, NotebookPen, Pencil, Plus, RefreshCw, Scale, Search, Trash2, X } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmtDate, fmtDateTime, relDay, todayIso } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Hearing, Page } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { AddHearingModal, RecordHearingModal } from "./hearing";
import { MasterOptions } from "./MasterSelect";
import { Button, Empty, ErrorNote, LinkButton, Loading, PageHeader, Pagination, StatusBadge, cx, useConfirm, useToast } from "./ui";

type Progress = {
  hearing: {
    id: number; hearing_date: string; hearing_time: string | null; purpose: string | null; status: string; outcome: string | null;
    judge: string | null; advocate: string | null;
  };
  case: {
    id: number; case_number: string; title: string; court_name: string; court_location: string | null; court_hall: string | null;
    judge: string | null; cnr_number: string | null; stage: string | null; status: string; petitioners: string[]; respondents: string[];
  };
  next_hearing: { id: number; hearing_date: string; hearing_time: string | null; purpose: string | null } | null;
  notes: { id: number; note: string; author_name: string | null; created_by_id: number | null; created_at: string }[];
};

/* ------------------------------------------------------------------ progress notes window */
export function ProgressNotesModal({ hearingId, onClose, onChanged }: { hearingId: number; onClose: () => void; onChanged: () => void }) {
  const { me, can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const editable = can("hearings.edit");
  const [data, setData] = useState<Progress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [editNext, setEditNext] = useState(false);
  const [next, setNext] = useState({ hearing_date: "", purpose: "" });
  const [savingNext, setSavingNext] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Progress>(`/hearings/${hearingId}/progress`));
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [hearingId]);
  useEffect(() => {
    load();
  }, [load]);

  // Escape closes; lock page scroll while open
  useEffect(() => {
    // ignore Escape while a confirm dialog is open on top of this window
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && document.querySelectorAll('[role="dialog"]').length === 1 && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const saveNote = async () => {
    if (!note.trim()) return;
    setSaving(true);
    try {
      await api(`/hearings/${hearingId}/notes`, { body: { note } });
      setNote("");
      toast("Note saved");
      await load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const removeNote = async (id: number) => {
    if (!(await ask("Delete this progress note?"))) return;
    try {
      await api(`/hearings/notes/${id}`, { method: "DELETE" });
      toast("Note deleted");
      await load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  const openEditNext = () => {
    setNext({ hearing_date: data?.next_hearing?.hearing_date || "", purpose: data?.next_hearing?.purpose || "" });
    setEditNext(true);
  };
  const saveNext = async () => {
    if (!data || !next.hearing_date) return toast("Choose the next hearing date", "error");
    setSavingNext(true);
    try {
      if (data.next_hearing) {
        await api(`/hearings/${data.next_hearing.id}`, { method: "PUT", body: { hearing_date: next.hearing_date, purpose: next.purpose || null } });
      } else {
        await api("/hearings", { body: { case_id: data.case.id, hearing_date: next.hearing_date, purpose: next.purpose || null } });
      }
      toast("Next hearing updated");
      setEditNext(false);
      await load();
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setSavingNext(false);
    }
  };

  const c = data?.case;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-night/50 p-4 backdrop-blur-sm sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Progress notes" className="mt-4 flex max-h-[calc(100vh-4rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl ring-1 ring-black/5 sm:mt-6">
        {/* header */}
        <div className="flex items-center gap-3 border-b border-rule bg-[#f8f9fd] px-5 py-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-navy-wash text-navy">
            <Scale className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-serif text-lg font-semibold text-ink">Progress Notes for Case: {c?.case_number || "…"}</h2>
            {data && <p className="text-sm text-muted">Hearing Date: {fmtDate(data.hearing.hearing_date)}{data.hearing.purpose ? ` · ${data.hearing.purpose}` : ""}</p>}
          </div>
          <button onClick={onClose} className="rounded p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {err && <ErrorNote message={err} onRetry={load} />}
          {!data && !err && <Loading />}
          {data && c && (
            <>
              {/* case card */}
              <section className="rounded-xl border border-rule bg-[#fafbfe] p-4">
                <div className="space-y-1.5 text-sm">
                  {(c.court_hall || data.hearing.judge || c.court_location) && (
                    <div className="font-semibold uppercase tracking-wide text-ink">
                      {[c.court_hall, data.hearing.judge].filter(Boolean).join(" - ") || "—"}
                      {c.court_location && <span className="font-normal text-muted"> • {c.court_location}</span>}
                    </div>
                  )}
                  <div className="text-ink-soft">In the court of <span className="font-semibold uppercase text-ink">{c.court_name}</span></div>
                  {c.cnr_number && <div className="text-ink-soft">CNR Number: <span className="font-semibold text-ink">{c.cnr_number}</span></div>}
                  {data.hearing.advocate && <div className="text-ink-soft">Advocate: <span className="font-semibold text-ink">{data.hearing.advocate}</span></div>}
                  <div className="uppercase text-ink-soft">
                    {c.petitioners.length || c.respondents.length ? (
                      <>
                        {c.petitioners.join(", ") || "—"} <span className="px-1 font-semibold normal-case text-navy">vs</span> {c.respondents.join(", ") || "—"}
                      </>
                    ) : c.title}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-rule pt-3">
                  {data.next_hearing ? (
                    <>
                      <span className="rounded-md bg-navy-wash px-2.5 py-1 text-sm text-ink-soft">
                        Next hearing date: <span className="font-semibold text-ink">{fmtDate(data.next_hearing.hearing_date)}</span>
                      </span>
                      <span className="rounded-md border border-rule bg-surface px-2.5 py-1 text-sm text-ink-soft">
                        Purpose: <span className="font-semibold text-ink">{data.next_hearing.purpose || "—"}</span>
                      </span>
                    </>
                  ) : (
                    <span className="rounded-md bg-amber-wash px-2.5 py-1 text-sm text-amber">No next hearing scheduled</span>
                  )}
                  {editable && !editNext && (
                    <Button size="sm" className="ml-auto" onClick={openEditNext}>
                      <Pencil className="size-3.5" aria-hidden /> {data.next_hearing ? "Edit next hearing" : "Schedule next hearing"}
                    </Button>
                  )}
                </div>
                {editNext && (
                  <div className="mt-3 grid items-end gap-3 rounded-lg border border-navy/20 bg-surface p-3 sm:grid-cols-[180px_1fr_auto]">
                    <label className="block">
                      <span className="mb-1 block text-[0.8rem] font-medium text-ink-soft">Next hearing date</span>
                      <input className="input" type="date" min={todayIso()} value={next.hearing_date} onChange={(e) => setNext({ ...next, hearing_date: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[0.8rem] font-medium text-ink-soft">Purpose</span>
                      <select className="input" value={next.purpose} onChange={(e) => setNext({ ...next, purpose: e.target.value })}>
                        <MasterOptions master="hearing_purposes" blank="Choose purpose" current={next.purpose} />
                      </select>
                    </label>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setEditNext(false)}>Cancel</Button>
                      <Button size="sm" variant="primary" onClick={saveNext} loading={savingNext}>Save</Button>
                    </div>
                  </div>
                )}
              </section>

              {/* add note */}
              {editable && (
                <section className="rounded-xl border border-rule p-4">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Add progress note</h3>
                  <textarea
                    className="input"
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && saveNote()}
                    placeholder="Type hearing progress updates here…"
                  />
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs text-faint">Saved as {me?.user.name}, with the current date and time</span>
                    <Button variant="primary" onClick={saveNote} loading={saving} disabled={!note.trim()}>Save note</Button>
                  </div>
                </section>
              )}

              {/* history */}
              <section>
                <h3 className="mb-3 border-t border-rule pt-4 text-xs font-semibold uppercase tracking-wide text-muted">
                  Hearing Progress History ({data.notes.length})
                </h3>
                {data.hearing.outcome && (
                  <div className="mb-3 rounded-xl border border-ledger/30 bg-ledger-wash/40 p-3 text-sm">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ledger">Recorded outcome</div>
                    <p className="whitespace-pre-wrap text-ink">{data.hearing.outcome}</p>
                  </div>
                )}
                {data.notes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-rule py-6 text-center text-sm text-muted">No progress notes entered for this hearing.</p>
                ) : (
                  <ul className="space-y-3">
                    {data.notes.map((n) => (
                      <li key={n.id} className="rounded-xl border border-rule bg-surface p-3.5">
                        <div className="mb-2 flex items-center gap-2">
                          <span className="rounded-md bg-navy-wash px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-navy">{n.author_name || "Unknown"}</span>
                          <span className="ml-auto text-xs text-muted">{fmtDateTime(n.created_at)}</span>
                          {editable && (n.created_by_id === me?.user.id || me?.user.role === "admin") && (
                            <button onClick={() => removeNote(n.id)} className="rounded p-1 text-faint hover:bg-tape-wash hover:text-tape" aria-label="Delete note" title="Delete">
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap text-sm text-ink">{n.note}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ list screens (case-wise) */
type GroupHearing = {
  id: number; hearing_date: string; hearing_time: string | null; next_date: string | null; purpose: string | null;
  judge: string | null; advocate: { id: number; name: string } | null; status: string; outcome: string | null;
  note_count: number; is_overdue: boolean;
};
type HearingGroup = {
  case: { id: number; case_number: string; title: string; court_name: string; court_hall: string | null; judge: string | null;
    cnr_number: string | null; stage: string | null; status: string };
  clients: string[];
  advocates: string[];
  hearings: GroupHearing[];
};

function CaseGroup({ g, completed, editable, onNotes, onRecord }: {
  g: HearingGroup; completed?: boolean; editable: boolean;
  onNotes: (id: number) => void; onRecord: (h: GroupHearing) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="overflow-hidden rounded-xl border border-rule bg-surface">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <Link href={`/cases/${g.case.id}?tab=hearings`} className="font-semibold text-ink hover:text-navy hover:underline">{g.case.case_number}</Link>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            <span className="rounded-md bg-paper px-2 py-0.5 text-ink-soft ring-1 ring-rule">Client: {g.clients.join(", ") || "—"}</span>
            <span className="rounded-md bg-navy-wash px-2 py-0.5 font-medium uppercase text-navy">Advocate: {g.advocates.join(", ") || "—"}</span>
          </div>
        </div>
        <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs text-muted ring-1 ring-rule num">
          {g.hearings.length} hearing{g.hearings.length === 1 ? "" : "s"}
        </span>
        <button
          onClick={() => setOpen(!open)}
          className="rounded-md p-1 text-muted ring-1 ring-rule hover:bg-paper hover:text-ink"
          aria-label={open ? "Collapse" : "Expand"}
          aria-expanded={open}
        >
          <ChevronUp className={cx("size-4 transition-transform", !open && "rotate-180")} />
        </button>
      </header>
      {open && (
        <div className="overflow-x-auto border-t border-rule">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Next hearing date</th>
                <th>Purpose</th>
                {completed && <th>Result</th>}
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {g.hearings.map((h) => (
                <tr key={h.id}>
                  <td className="whitespace-nowrap">
                    <div className={cx("num", h.is_overdue && "font-medium text-tape")}>{fmtDate(h.hearing_date)}</div>
                    {!completed && <div className="text-xs text-muted">{h.is_overdue ? "Outcome not recorded" : relDay(h.hearing_date)}</div>}
                  </td>
                  <td className="whitespace-nowrap num">{h.next_date ? fmtDate(h.next_date) : <span className="text-faint">—</span>}</td>
                  <td>{h.purpose || <span className="text-faint">—</span>}</td>
                  {completed && (
                    <td>
                      <StatusBadge status={h.status} />
                      {h.outcome && <div className="mt-1 line-clamp-1 max-w-[240px] text-xs text-muted">{h.outcome}</div>}
                    </td>
                  )}
                  <td>
                    <div className="flex justify-end gap-2">
                      {!completed && editable && (
                        <Button size="sm" onClick={() => onRecord(h)} title="Record what happened; the hearing then moves to Completed hearings">
                          <CircleCheck className="size-4" aria-hidden /> Mark completed
                        </Button>
                      )}
                      <Button size="sm" variant="primary" onClick={() => onNotes(h.id)}>
                        <NotebookPen className="size-4" aria-hidden /> Notes
                        {h.note_count > 0 && <span className="rounded-full bg-white/25 px-1.5 text-[0.7rem] font-semibold num">{h.note_count}</span>}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function HearingListScreen({ completed }: { completed?: boolean }) {
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const { data, error, loading, reload } = useApi<Page<HearingGroup>>("/hearings/grouped", {
    state: completed ? "completed" : "upcoming", q: dq, page, page_size: 10,
  });
  const [notesFor, setNotesFor] = useState<number | null>(null);
  const [recording, setRecording] = useState<Hearing | null>(null);
  const [adding, setAdding] = useState(false);
  const editable = can("hearings.edit");

  const record = (g: HearingGroup, h: GroupHearing) =>
    setRecording({
      id: h.id, case_id: g.case.id, hearing_date: h.hearing_date, hearing_time: h.hearing_time, purpose: h.purpose,
      status: h.status, outcome: h.outcome,
      case: { ...g.case, clients: [] },
    });

  return (
    <>
      <PageHeader
        title={completed ? "Completed hearings" : "Hearing list"}
        subtitle={completed ? "View case-wise completed hearings and enter progress notes" : "Case-wise upcoming hearings"}
        actions={
          <>
            <LinkButton href={completed ? "/hearing-list" : "/completed-hearings"}>{completed ? "Hearing list" : "Completed hearings"}</LinkButton>
            <LinkButton href="/hearings"><CalendarDays className="size-4" aria-hidden /> Calendar</LinkButton>
            {!completed && editable && (
              <Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Create hearing</Button>
            )}
          </>
        }
      />
      <div className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input className="input pl-9" placeholder="Search by case number or client name…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search hearings" />
        </div>
        <Button onClick={reload} loading={loading && !!data}><RefreshCw className="size-4" aria-hidden /> Refresh</Button>
      </div>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.items.length === 0 && (
        <div className="card">
          <Empty title={dq ? "Nothing matches" : completed ? "No completed hearings yet" : "No scheduled hearings"}>
            {!dq && (completed ? "Hearings appear here once their outcome is recorded." : "Create a hearing to see it here.")}
          </Empty>
        </div>
      )}
      {data && data.items.length > 0 && (
        <div className="space-y-4">
          {data.items.map((g) => (
            <CaseGroup key={g.case.id} g={g} completed={completed} editable={editable} onNotes={setNotesFor} onRecord={(h) => record(g, h)} />
          ))}
        </div>
      )}
      {data && data.total > data.page_size && (
        <div className="mt-4 card"><Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} /></div>
      )}
      {notesFor !== null && <ProgressNotesModal hearingId={notesFor} onClose={() => setNotesFor(null)} onChanged={reload} />}
      <RecordHearingModal
        hearing={recording}
        onClose={() => setRecording(null)}
        onSaved={() => {
          setRecording(null);
          reload();
        }}
      />
      <AddHearingModal open={adding} onClose={() => setAdding(false)} onSaved={reload} />
    </>
  );
}
