"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { TaskList, TaskModal } from "@/components/tasks";
import { Button, ErrorNote, Loading, PageHeader, Tabs } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { Task } from "@/lib/types";

export default function TasksPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState("open");
  const [adding, setAdding] = useState(false);
  const query = tab === "mine" ? { status: "open", mine: true } : { status: tab };
  const { data, error, reload } = useApi<Task[]>("/tasks", query);

  const overdue = (data || []).filter((t) => t.is_overdue);
  const rest = (data || []).filter((t) => !t.is_overdue);

  return (
    <>
      <PageHeader
        title="Tasks and deadlines"
        subtitle="Filings, follow-ups and anything else with a due date"
        actions={can("tasks.edit") && <Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add task</Button>}
      />
      <Tabs
        tabs={[{ key: "open", label: "Open" }, { key: "mine", label: "Assigned to me" }, { key: "done", label: "Completed" }, { key: "all", label: "All" }]}
        active={tab}
        onChange={setTab}
      />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data ? <Loading /> : (
        <div className="space-y-5">
          {overdue.length > 0 && (
            <section className="rounded-lg border border-tape/30 bg-surface">
              <h2 className="border-b border-rule px-4 py-3 font-semibold text-tape">Overdue ({overdue.length})</h2>
              <TaskList tasks={overdue} onChanged={reload} />
            </section>
          )}
          <section className="card">
            {overdue.length > 0 && <h2 className="border-b border-rule px-4 py-3 font-semibold">Upcoming and undated</h2>}
            <TaskList tasks={rest} onChanged={reload} emptyText={tab === "done" ? "Nothing completed yet" : "No open tasks"} />
          </section>
        </div>
      )}
      <TaskModal open={adding} onClose={() => setAdding(false)} onSaved={reload} />
    </>
  );
}
