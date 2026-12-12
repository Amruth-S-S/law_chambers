"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, FileDown, FileText, FolderInput, Send, Trash2, Undo2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { CasePicker, ClientPicker, type CaseRef } from "@/components/pickers";
import { Badge, Button, ErrorNote, Field, LinkButton, Loading, Modal, PageHeader, Panel, StatusBadge, cx, useConfirm, useToast } from "@/components/ui";
import { api, apiUrl, errMsg } from "@/lib/api";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Draft, Ref } from "@/lib/types";

/** Light preview of the draft text format (same rules as the Word/PDF export). */
function Preview({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const out: { kind: string; text: string }[] = [];
    let para: string[] = [];
    const flush = () => { if (para.length) out.push({ kind: "p", text: para.join("\n") }); para = []; };
    for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!s) flush();
      else if (s === "---") { flush(); out.push({ kind: "hr", text: "" }); }
      else if (s.startsWith("## ")) { flush(); out.push({ kind: "h2", text: s.slice(3) }); }
      else if (s.startsWith("# ")) { flush(); out.push({ kind: "h1", text: s.slice(2) }); }
      else if (s.startsWith(">>")) { flush(); out.push({ kind: "right", text: s.slice(2).trim() }); }
      else para.push(raw);
    }
    flush();
    return out;
  }, [text]);

  const inline = (t: string) =>
    t.split(/(\*\*[^*]+\*\*|\[[A-Z0-9 ]{2,40}\])/g).map((part, i) =>
      part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong>
        : /^\[[A-Z0-9 ]{2,40}\]$/.test(part) ? <mark key={i} className="rounded bg-amber-wash px-0.5 text-amber">{part}</mark>
        : <span key={i}>{part}</span>,
    );

  return (
    <div className="draft-paper mx-auto max-w-[44rem] bg-surface px-8 py-10 shadow-sm sm:px-14">
      {blocks.map((b, i) =>
        b.kind === "hr" ? <hr key={i} className="my-6 border-dashed border-rule-strong" />
          : b.kind === "h1" ? <p key={i} className="my-3 text-center font-semibold">{inline(b.text)}</p>
          : b.kind === "h2" ? <p key={i} className="my-2 font-semibold">{inline(b.text)}</p>
          : b.kind === "right" ? <p key={i} className="text-right">{inline(b.text)}</p>
          : <p key={i} className="mb-3 whitespace-pre-line text-justify">{inline(b.text)}</p>,
      )}
    </div>
  );
}

export default function DraftEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const ask = useConfirm();
  const { can } = useAuth();
  const { data, error, setData } = useApi<Draft>(`/drafts/${id}`);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [client, setClient] = useState<Ref | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<"approve" | "request_changes" | null>(null);
  const [comments, setComments] = useState("");

  useEffect(() => {
    if (!data) return;
    setTitle(data.title);
    setContent(data.content || "");
    setKase(data.case_id ? { id: data.case_id, case_number: data.case_number || "" } : null);
    setClient(data.client_id ? { id: data.client_id, name: data.client_name || "" } : null);
  }, [data]);

  const dirty = !!data && (title !== data.title || content !== (data.content || "") || (kase?.id ?? null) !== (data.case_id ?? null) || (client?.id ?? null) !== (data.client_id ?? null));
  const unfilled = useMemo(() => [...new Set(content.match(/\[[A-Z0-9 ]{2,40}\]/g) || [])], [content]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const locked = data.status === "filed";

  const run = async (key: string, fn: () => Promise<Draft | void>, msg?: string) => {
    setBusy(key);
    try {
      const res = await fn();
      if (res) setData(res);
      if (msg) toast(msg);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const save = () => run("save", () => api<Draft>(`/drafts/${id}`, {
    method: "PUT", body: { title, content, case_id: kase?.id ?? null, client_id: client?.id ?? null },
  }), data.status === "approved" && content !== data.content ? "Saved. The edit sends it back for review." : "Draft saved");
  const submit = () => run("submit", async () => {
    if (dirty) await api(`/drafts/${id}`, { method: "PUT", body: { title, content, case_id: kase?.id ?? null, client_id: client?.id ?? null } });
    return api<Draft>(`/drafts/${id}/submit`, { method: "POST" });
  }, "Sent for advocate review");
  const review = () => run("review", async () => {
    const r = await api<Draft>(`/drafts/${id}/review`, { body: { action: reviewing, comments } });
    setReviewing(null);
    setComments("");
    return r;
  }, reviewing === "approve" ? "Draft approved" : "Sent back with comments");
  const remove = async () => {
    if (!(await ask("Delete this draft?"))) return;
    await run("delete", async () => { await api(`/drafts/${id}`, { method: "DELETE" }); router.push("/drafting"); }, "Draft deleted");
  };

  const approved = data.status === "approved" || data.status === "filed";

  return (
    <>
      <PageHeader
        back={{ href: "/drafting", label: "Drafting" }}
        title={data.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge status={data.status} />
            <span>{data.template_name || "Blank draft"}</span>
            {data.case_id && <Link className="text-navy hover:underline" href={`/cases/${data.case_id}?tab=drafts`}>{data.case_number}</Link>}
            {data.created_by && <span>prepared by {data.created_by.name}</span>}
          </span>
        }
        actions={can("drafts.edit") && !locked && (
          <Button variant="danger" onClick={remove} loading={busy === "delete"}><Trash2 className="size-4" aria-hidden /> Delete</Button>
        )}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-rule-strong bg-surface p-0.5" role="tablist">
              {(["edit", "preview"] as const).map((m) => (
                <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                  className={cx("rounded px-3 py-1 text-sm", mode === m ? "bg-navy text-white" : "text-ink-soft hover:text-ink")}>
                  {m === "edit" ? "Edit" : "Preview"}
                </button>
              ))}
            </div>
            {can("drafts.edit") && !locked && (
              <Button variant="primary" onClick={save} loading={busy === "save"} disabled={!dirty}>{dirty ? "Save changes" : "Saved"}</Button>
            )}
          </div>
          {unfilled.length > 0 && (
            <p className="mb-3 rounded-md bg-amber-wash px-3 py-2 text-sm text-amber">
              Still to fill: {unfilled.join(", ")}
            </p>
          )}
          {mode === "edit" && !locked ? (
            <>
              <input className="input mb-2 font-medium" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Draft title" />
              <textarea
                className="input draft-paper min-h-[65vh] px-5 py-4"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                spellCheck
                aria-label="Draft text"
                readOnly={!can("drafts.edit")}
              />
              <p className="mt-2 text-xs text-muted">
                Formatting: <code># Heading</code> centred, <code>## Heading</code> left, <code>&gt;&gt; text</code> right-aligned,
                <code> **bold**</code>, <code>---</code> new page. A blank line starts a new paragraph.
              </p>
            </>
          ) : (
            <div className="rounded-lg border border-rule bg-paper py-6">
              {!approved && <p className="mb-3 text-center text-xs font-medium text-tape">Draft, pending advocate review, not for filing</p>}
              <Preview text={content} />
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <Panel title="Review">
            <div className="space-y-3 text-sm">
              {data.status === "draft" && <p className="text-muted">Finish the text, then send it to an advocate for review.</p>}
              {data.status === "in_review" && <p className="text-muted">Sent for review {fmtDateTime(data.submitted_at)}.</p>}
              {data.status === "changes_requested" && (
                <div className="rounded-md bg-tape-wash px-3 py-2 text-tape">
                  <div className="font-medium">Changes requested{data.reviewed_by && ` by ${data.reviewed_by.name}`}</div>
                  {data.review_comments && <p className="mt-1 whitespace-pre-wrap">{data.review_comments}</p>}
                </div>
              )}
              {approved && (
                <div className="rounded-md bg-ledger-wash px-3 py-2 text-ledger">
                  <div className="font-medium">Approved{data.reviewed_by && ` by ${data.reviewed_by.name}`}</div>
                  <div className="text-xs">{fmtDateTime(data.reviewed_at)}</div>
                  {data.review_comments && <p className="mt-1 whitespace-pre-wrap">{data.review_comments}</p>}
                </div>
              )}
              {data.status === "filed" && <p className="text-muted">Filed on {fmtDate(data.filed_on)}. The draft is locked.</p>}

              <div className="flex flex-col gap-2">
                {can("drafts.edit") && (data.status === "draft" || data.status === "changes_requested") && (
                  <Button variant="primary" onClick={submit} loading={busy === "submit"}><Send className="size-4" aria-hidden /> Send for review</Button>
                )}
                {can("drafts.approve") && ["draft", "in_review", "changes_requested"].includes(data.status) && (
                  <>
                    <Button variant={data.status === "in_review" ? "primary" : "secondary"} onClick={() => setReviewing("approve")} disabled={dirty}>
                      <Check className="size-4" aria-hidden /> Approve
                    </Button>
                    <Button onClick={() => setReviewing("request_changes")} disabled={dirty}>Request changes</Button>
                    {dirty && <p className="text-xs text-muted">Save your edits before reviewing.</p>}
                  </>
                )}
                {can("drafts.edit") && data.status === "approved" && (
                  <Button onClick={() => run("filed", () => api<Draft>(`/drafts/${id}/mark-filed`, { method: "POST" }), "Marked as filed")} loading={busy === "filed"}>
                    Mark as filed
                  </Button>
                )}
                {can("drafts.approve") && data.status === "filed" && (
                  <Button variant="ghost" onClick={() => run("reopen", () => api<Draft>(`/drafts/${id}/reopen`, { method: "POST" }), "Draft reopened")}>
                    <Undo2 className="size-4" aria-hidden /> Reopen
                  </Button>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="Export">
            <div className="flex flex-col gap-2">
              <LinkButton href={apiUrl(`/drafts/${id}/export`, { format: "docx" })}><FileDown className="size-4" aria-hidden /> Word (.docx)</LinkButton>
              <LinkButton href={apiUrl(`/drafts/${id}/export`, { format: "pdf" })}><FileText className="size-4" aria-hidden /> PDF</LinkButton>
              {can("documents.edit") && approved && (data.case_id || data.client_id) && (
                <Button onClick={() => run("savedoc", async () => {
                  const r = await api<{ message: string }>(`/drafts/${id}/save-to-documents`, { method: "POST", query: { format: "pdf" } });
                  toast(r.message);
                })} loading={busy === "savedoc"}>
                  <FolderInput className="size-4" aria-hidden /> Save PDF to case documents
                </Button>
              )}
              {!approved && <p className="text-xs text-muted">Exports carry a DRAFT mark until an advocate approves.</p>}
              {dirty && <p className="text-xs text-amber">Exports use the last saved version.</p>}
            </div>
          </Panel>

          {!locked && can("drafts.edit") && (
            <Panel title="Linked to">
              <div className="space-y-3">
                <Field label="Case"><CasePicker value={kase} onChange={setKase} /></Field>
                <Field label="Client"><ClientPicker value={client} onChange={setClient} /></Field>
              </div>
            </Panel>
          )}
          {Object.keys(data.field_values || {}).length > 0 && (
            <p className="text-xs text-muted">Generated with <Badge>{Object.keys(data.field_values || {}).length}</Badge> custom fields.</p>
          )}
        </aside>
      </div>

      <Modal open={!!reviewing} title={reviewing === "approve" ? "Approve draft" : "Request changes"} onClose={() => setReviewing(null)} footer={
        <>
          <Button onClick={() => setReviewing(null)}>Cancel</Button>
          <Button variant="primary" onClick={review} loading={busy === "review"}>{reviewing === "approve" ? "Approve" : "Send back"}</Button>
        </>
      }>
        {reviewing === "approve" && (
          <p className="mb-3 text-sm text-ink-soft">
            By approving you confirm you have reviewed this draft and it may be filed.
            {unfilled.length > 0 && <span className="mt-2 block text-amber">It still contains unfilled fields: {unfilled.join(", ")}.</span>}
          </p>
        )}
        <Field label={reviewing === "approve" ? "Comments (optional)" : "What needs to change"} required={reviewing !== "approve"}>
          <textarea className="input" rows={4} value={comments} onChange={(e) => setComments(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
