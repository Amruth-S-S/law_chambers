"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { api, clean, errMsg } from "@/lib/api";
import { fmtDate, relDay } from "@/lib/format";
import type { Ref, Task } from "@/lib/types";
import { PRIORITIES } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { CasePicker, ClientPicker, UserSelect, type CaseRef } from "./pickers";
import { MasterOptions } from "./MasterSelect";
import { Badge, Button, Empty, Field, Modal, Options, PriorityMark, cx, useConfirm, useToast } from "./ui";

export function TaskModal({ open, task, caseRef, client, onClose, onSaved }: {
  open: boolean;
  task?: Task | null;
  caseRef?: CaseRef | null;
  client?: Ref | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({ title: "", description: "", category: "task", due_date: "", priority: "normal", status: "pending" });
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [kclient, setKclient] = useState<Ref | null>(null);
  const [assignee, setAssignee] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF({
      title: task?.title || "", description: task?.description || "", category: task?.category || "task",
      due_date: task?.due_date || "", priority: task?.priority || "normal", status: task?.status || "pending",
    });
    setKase(task?.case_id ? { id: task.case_id, case_number: task.case_number || `#${task.case_id}` } : caseRef || null);
    setKclient(task?.client_id ? { id: task.client_id, name: task.client_name || "" } : client || null);
    setAssignee(task?.assigned_to?.id ?? null);
    setErr(null);
  }, [open, task, caseRef, client]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true);
    setErr(null);
    const body = clean({ ...f, case_id: kase?.id ?? null, client_id: kclient?.id ?? null, assigned_to_id: assignee });
    try {
      if (task) await api(`/tasks/${task.id}`, { method: "PUT", body });
      else await api("/tasks", { body });
      toast(task ? "Task updated" : "Task added");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={task ? "Edit task" : "New task"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>{task ? "Save task" : "Add task"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What needs doing" required className="sm:col-span-2">
          <input className="input" value={f.title} onChange={set("title")} placeholder="e.g. File objections to I.A. 2" />
        </Field>
        <Field label="Type">
          <select className="input" value={f.category} onChange={set("category")}><MasterOptions master="task_categories" current={f.category} /></select>
        </Field>
        <Field label="Due date">
          <input className="input" type="date" value={f.due_date} onChange={set("due_date")} />
        </Field>
        <Field label="Priority">
          <select className="input" value={f.priority} onChange={set("priority")}><Options values={PRIORITIES} /></select>
        </Field>
        <Field label="Assigned to">
          <UserSelect value={assignee} onChange={setAssignee} blank="Anyone" />
        </Field>
        {!caseRef && (
          <Field label="Case" className="sm:col-span-2">
            <CasePicker value={kase} onChange={setKase} />
          </Field>
        )}
        {!client && (
          <Field label="Client" className="sm:col-span-2">
            <ClientPicker value={kclient} onChange={setKclient} />
          </Field>
        )}
        <Field label="Details" className="sm:col-span-2">
          <textarea className="input" rows={2} value={f.description} onChange={set("description")} />
        </Field>
        {task && (
          <Field label="Status">
            <select className="input" value={f.status} onChange={set("status")}><Options values={["pending", "in_progress", "done"]} /></select>
          </Field>
        )}
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function TaskList({ tasks, onChanged, showCase = true, emptyText = "No pending tasks." }: {
  tasks: Task[];
  onChanged: () => void;
  showCase?: boolean;
  emptyText?: string;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [editing, setEditing] = useState<Task | null>(null);
  // optimistic tick: show the new state at once, the list reloads after the server confirms
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});

  const toggle = async (t: Task) => {
    setFlipped((f) => ({ ...f, [t.id]: !f[t.id] }));
    try {
      await api(`/tasks/${t.id}/toggle`, { method: "POST" });
      onChanged();
    } catch (e) {
      setFlipped((f) => ({ ...f, [t.id]: !f[t.id] }));
      toast(errMsg(e), "error");
    }
  };
  useEffect(() => setFlipped({}), [tasks]);
  const remove = async (t: Task) => {
    if (!(await ask(`Delete the task "${t.title}"?`))) return;
    try {
      await api(`/tasks/${t.id}`, { method: "DELETE" });
      toast("Task deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!tasks.length) return <Empty title={emptyText} />;
  return (
    <>
      <ul className="divide-y divide-rule">
        {tasks.map((t) => {
          const done = (t.status === "done") !== !!flipped[t.id];
          return (
            <li key={t.id} className="flex items-start gap-3 px-4 py-3">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-navy"
                checked={done}
                disabled={!can("tasks.edit")}
                onChange={() => toggle(t)}
                aria-label={done ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cx("text-sm", done ? "text-muted line-through" : "text-ink")}>{t.title}</span>
                  {!done && <PriorityMark priority={t.priority} />}
                  {t.category !== "task" && <Badge>{t.category.replace("_", " ")}</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                  {t.due_date && (
                    <span className={cx(t.is_overdue && "font-medium text-tape")}>
                      {t.is_overdue ? "Overdue, " : "Due "}
                      {relDay(t.due_date) || fmtDate(t.due_date)}
                    </span>
                  )}
                  {showCase && t.case_id && <Link href={`/cases/${t.case_id}`} className="text-navy hover:underline">{t.case_number}</Link>}
                  {showCase && t.client_name && !t.case_id && <Link href={`/clients/${t.client_id}`} className="text-navy hover:underline">{t.client_name}</Link>}
                  {t.assigned_to && <span>{t.assigned_to.name}</span>}
                </div>
                {t.description && <p className="mt-1 text-sm text-ink-soft">{t.description}</p>}
              </div>
              {can("tasks.edit") && (
                <div className="flex shrink-0 gap-1">
                  <button onClick={() => setEditing(t)} className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" aria-label="Edit task">
                    <Pencil className="size-4" />
                  </button>
                  <button onClick={() => remove(t)} className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" aria-label="Delete task">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <TaskModal open={!!editing} task={editing} onClose={() => setEditing(null)} onSaved={onChanged} />
    </>
  );
}
