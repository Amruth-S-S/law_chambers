"use client";

import Link from "next/link";
import { CalendarClock, FileClock, FileWarning, IndianRupee, Info, ListTodo } from "lucide-react";
import { Button, Empty, Loading, PageHeader, cx, useToast } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Notification } from "@/lib/types";

const ICONS: Record<string, React.ElementType> = {
  hearing: CalendarClock, deadline: ListTodo, client_doc: FileClock, invoice: IndianRupee, draft: FileWarning, system: Info,
};

export default function NotificationsPage() {
  const toast = useToast();
  const { data, reload } = useApi<Notification[]>("/notifications", { limit: 200 });

  const markAll = async () => {
    try {
      await api("/notifications/read-all", { method: "POST" });
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const open = (n: Notification) => {
    if (!n.is_read) api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
  };

  const unread = (data || []).filter((n) => !n.is_read).length;
  return (
    <>
      <PageHeader
        title="Reminders"
        subtitle="Hearings today and tomorrow, deadlines, awaited documents, overdue fees and drafts to review"
        actions={unread > 0 && <Button onClick={markAll}>Mark all as read</Button>}
      />
      <section className="card">
        {!data ? <Loading /> : data.length === 0 ? (
          <Empty title="No reminders">Reminders are created automatically every 30 minutes.</Empty>
        ) : (
          <ul className="divide-y divide-rule">
            {data.map((n) => {
              const Icon = ICONS[n.kind] || Info;
              const body = (
                <div className="flex gap-3 px-4 py-3">
                  <Icon className={cx("mt-0.5 size-5 shrink-0", n.is_read ? "text-faint" : "text-navy")} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className={cx("text-sm", n.is_read ? "text-ink-soft" : "font-medium text-ink")}>{n.title}</div>
                    {n.message && <div className="text-sm text-muted">{n.message}</div>}
                    <div className="mt-0.5 text-xs text-faint">{fmtDateTime(n.created_at)}</div>
                  </div>
                  {!n.is_read && <span className="mt-2 size-2 shrink-0 rounded-full bg-tape" aria-label="Unread" />}
                </div>
              );
              return (
                <li key={n.id}>
                  {n.link ? <Link href={n.link} onClick={() => open(n)} className="block hover:bg-paper">{body}</Link> : body}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
