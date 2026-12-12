"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download, Eye, History, Trash2, Upload } from "lucide-react";
import { api, apiUrl, errMsg } from "@/lib/api";
import { fmtBytes, fmtDate, fmtDateTime, label } from "@/lib/format";
import type { DocumentItem, Ref } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { CasePicker, ClientPicker, type CaseRef } from "./pickers";
import { MasterOptions } from "./MasterSelect";
import { Badge, Button, Empty, Field, Modal, useConfirm, useToast } from "./ui";

export function UploadModal({ open, caseRef, client, requestId, defaultTitle, onClose, onSaved }: {
  open: boolean;
  caseRef?: CaseRef | null;
  client?: Ref | null;
  requestId?: number | null;
  defaultTitle?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ title: "", category: "other", description: "", tags: "", document_date: "" });
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [kclient, setKclient] = useState<Ref | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setF({ title: defaultTitle || "", category: "other", description: "", tags: "", document_date: "" });
    setKase(caseRef || null);
    setKclient(client || null);
    setErr(null);
  }, [open, caseRef, client, defaultTitle]);

  const save = async () => {
    if (!file) return setErr("Choose a file to upload");
    if (!kase && !kclient) return setErr("Link the document to a case or a client");
    const form = new FormData();
    form.append("file", file);
    for (const [k, v] of Object.entries(f)) if (v) form.append(k, v);
    if (kase) form.append("case_id", String(kase.id));
    if (kclient) form.append("client_id", String(kclient.id));
    if (requestId) form.append("request_id", String(requestId));
    setBusy(true);
    setErr(null);
    try {
      await api("/documents", { form, method: "POST" });
      toast("Document uploaded");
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
      title="Upload document"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Upload</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="File" required hint="PDF, Word, images, spreadsheets. Text in PDF and Word files becomes searchable." className="sm:col-span-2">
          <input
            type="file"
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-rule-strong file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-ink hover:file:border-navy"
            onChange={(e) => {
              const fl = e.target.files?.[0] || null;
              setFile(fl);
              if (fl && !f.title) setF((x) => ({ ...x, title: fl.name.replace(/\.[^.]+$/, "") }));
            }}
          />
        </Field>
        <Field label="Title" className="sm:col-span-2">
          <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label="Type">
          <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <MasterOptions master="document_categories" current={f.category} />
          </select>
        </Field>
        <Field label="Document date" hint="e.g. date of the order">
          <input className="input" type="date" value={f.document_date} onChange={(e) => setF({ ...f, document_date: e.target.value })} />
        </Field>
        {!caseRef && (
          <Field label="Case" className="sm:col-span-2">
            <CasePicker value={kase} onChange={setKase} clientId={kclient?.id} />
          </Field>
        )}
        {!client && (
          <Field label="Client" hint={kase ? "Filled from the case if it has one client" : undefined} className="sm:col-span-2">
            <ClientPicker value={kclient} onChange={setKclient} />
          </Field>
        )}
        <Field label="Tags" hint="Comma separated, e.g. certified copy, original">
          <input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} />
        </Field>
        <Field label="Notes">
          <input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

export function VersionsModal({ docId, onClose, onChanged }: { docId: number | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDoc(null);
    setFile(null);
    setNote("");
    if (docId) api<DocumentItem>(`/documents/${docId}`).then(setDoc).catch((e) => toast(errMsg(e), "error"));
  }, [docId, toast]);

  if (!docId) return null;
  const upload = async () => {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    if (note) form.append("change_note", note);
    setBusy(true);
    try {
      setDoc(await api<DocumentItem>(`/documents/${docId}/versions`, { form, method: "POST" }));
      setFile(null);
      setNote("");
      toast("New version uploaded");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const restore = async (v: number) => {
    try {
      setDoc(await api<DocumentItem>(`/documents/${docId}/versions/${v}/restore`, { method: "POST" }));
      toast(`Version ${v} is now current`);
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  return (
    <Modal open title={doc ? doc.title : "Versions"} onClose={onClose} wide>
      {!doc ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <>
          <ul className="divide-y divide-rule rounded-md border border-rule">
            {doc.versions?.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className="font-medium num">v{v.version_no}</span>
                {v.version_no === doc.current_version && <Badge tone="navy">Current</Badge>}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-ink">{v.original_filename}</div>
                  <div className="text-xs text-muted">
                    {fmtDateTime(v.uploaded_at)}, {fmtBytes(v.size_bytes)}
                    {v.uploaded_by && <>, by {v.uploaded_by.name}</>}
                    {v.change_note && <>. {v.change_note}</>}
                  </div>
                </div>
                <a className="text-navy hover:underline" href={apiUrl(`/documents/${doc.id}/download`, { version: v.version_no })}>Download</a>
                {can("documents.edit") && v.version_no !== doc.current_version && (
                  <button className="text-muted hover:text-navy" onClick={() => restore(v.version_no)}>Make current</button>
                )}
              </li>
            ))}
          </ul>
          {can("documents.edit") && (
            <div className="mt-4 rounded-md bg-paper p-3">
              <p className="mb-2 text-sm font-medium">Upload a new version</p>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input type="file" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label="New version file" />
                <input className="input" placeholder="What changed" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button variant="primary" onClick={upload} disabled={!file} loading={busy}>Upload</Button>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export function DocumentTable({ docs, onChanged, showCase = true }: { docs: DocumentItem[]; onChanged: () => void; showCase?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [versionsOf, setVersionsOf] = useState<number | null>(null);

  const remove = async (d: DocumentItem) => {
    if (!(await ask(`Delete "${d.title}" and all its versions? This cannot be undone.`))) return;
    try {
      await api(`/documents/${d.id}`, { method: "DELETE" });
      toast("Document deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!docs.length) return <Empty title="No documents yet" />;
  return (
    <>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Document</th>
              {showCase && <th>Case / client</th>}
              <th>Type</th>
              <th>Updated</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="min-w-[220px]">
                  <div className="font-medium text-ink">{d.title}</div>
                  <div className="text-xs text-muted">
                    {d.latest?.original_filename}
                    {d.latest && <>, {fmtBytes(d.latest.size_bytes)}</>}
                    {d.current_version > 1 && <>, version {d.current_version}</>}
                  </div>
                  {d.match_snippet && <p className="mt-1 max-w-xl rounded bg-amber-wash px-2 py-1 text-xs text-ink-soft">{d.match_snippet}</p>}
                  {d.tags && <div className="mt-1 text-xs text-faint">{d.tags}</div>}
                </td>
                {showCase && (
                  <td className="text-sm">
                    {d.case_id && <Link className="block text-navy hover:underline" href={`/cases/${d.case_id}?tab=documents`}>{d.case_number}</Link>}
                    {d.client_name && <Link className="block text-muted hover:underline" href={`/clients/${d.client_id}`}>{d.client_name}</Link>}
                  </td>
                )}
                <td><Badge>{label(d.category)}</Badge>{d.document_date && <div className="mt-1 text-xs text-muted">{fmtDate(d.document_date)}</div>}</td>
                <td className="whitespace-nowrap text-sm text-muted">{fmtDate(d.updated_at)}</td>
                <td>
                  <div className="flex justify-end gap-0.5">
                    <a className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" href={apiUrl(`/documents/${d.id}/download`, { inline: true })} target="_blank" rel="noopener" title="Open" aria-label={`Open ${d.title}`}>
                      <Eye className="size-4" />
                    </a>
                    <a className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" href={apiUrl(`/documents/${d.id}/download`)} title="Download" aria-label={`Download ${d.title}`}>
                      <Download className="size-4" />
                    </a>
                    <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-navy" onClick={() => setVersionsOf(d.id)} title="Versions" aria-label={`Versions of ${d.title}`}>
                      <History className="size-4" />
                    </button>
                    {can("documents.delete") && (
                      <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-tape" onClick={() => remove(d)} title="Delete" aria-label={`Delete ${d.title}`}>
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <VersionsModal docId={versionsOf} onClose={() => setVersionsOf(null)} onChanged={onChanged} />
    </>
  );
}

export function UploadButton(props: Omit<React.ComponentProps<typeof UploadModal>, "open" | "onClose">) {
  const [open, setOpen] = useState(false);
  const { can } = useAuth();
  if (!can("documents.edit")) return null;
  return (
    <>
      <Button size="sm" variant="primary" onClick={() => setOpen(true)}><Upload className="size-4" aria-hidden /> Upload</Button>
      <UploadModal open={open} onClose={() => setOpen(false)} {...props} />
    </>
  );
}
