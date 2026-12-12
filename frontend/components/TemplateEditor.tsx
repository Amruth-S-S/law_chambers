"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Template } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { MasterOptions } from "./MasterSelect";
import { Badge, Button, Field, Panel, useConfirm, useToast } from "./ui";

const STARTER = `# BEFORE THE {{court_name}}

## Case No. {{case_number}}

{{case_title}}

# TITLE OF THE DOCUMENT

The {{client_role}} above named respectfully submits as follows:

1. {{your_first_point}}

>> **{{advocate_name}}**
>> Advocate for the {{client_role}}
`;

export function TemplateEditor({ existing }: { existing?: Template }) {
  const router = useRouter();
  const toast = useToast();
  const ask = useConfirm();
  const { can } = useAuth();
  const { data: known } = useApi<{ name: string; description: string }[]>("/templates/fields");
  const [name, setName] = useState(existing?.name || "");
  const [category, setCategory] = useState(existing?.category || "application");
  const [description, setDescription] = useState(existing?.description || "");
  const [body, setBody] = useState(existing?.body || STARTER);
  const [tpl, setTpl] = useState<Template | undefined>(existing);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const used = useMemo(() => [...new Set([...body.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]))], [body]);
  const knownNames = new Set((known || []).map((k) => k.name));
  const custom = used.filter((u) => !knownNames.has(u));
  const editable = can("templates.edit");

  const insert = (field: string) => {
    const el = area.current;
    const token = `{{${field}}}`;
    if (!el) return setBody(body + token);
    const start = el.selectionStart, end = el.selectionEnd;
    setBody(body.slice(0, start) + token + body.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = async () => {
    setBusy("save");
    setErr(null);
    try {
      const payload = { name, category, description: description || null, body };
      const saved = tpl
        ? await api<Template>(`/templates/${tpl.id}`, { method: "PUT", body: payload })
        : await api<Template>("/templates", { body: payload });
      setTpl(saved);
      toast(tpl?.is_approved && !saved.is_approved ? "Saved. The wording changed, so it needs approval again." : "Template saved");
      if (!tpl) router.replace(`/drafting/templates/${saved.id}`);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const approve = async (yes: boolean) => {
    if (!tpl) return;
    setBusy("approve");
    try {
      setTpl(await api<Template>(`/templates/${tpl.id}/approve`, { method: "POST", query: { approve: yes } }));
      toast(yes ? "Template approved for use" : "Approval withdrawn");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!tpl || !(await ask(`Remove the template "${tpl.name}"? Existing drafts are not affected.`, { confirmLabel: "Remove" }))) return;
    try {
      await api(`/templates/${tpl.id}`, { method: "DELETE" });
      toast("Template removed");
      router.push("/drafting?tab=templates");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const dirty = !tpl || name !== tpl.name || category !== tpl.category || (description || "") !== (tpl.description || "") || body !== tpl.body;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        {err && <p className="rounded-md bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">{err}</p>}
        <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
          <Field label="Template name" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} readOnly={!editable} />
          </Field>
          <Field label="Type">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!editable}>
              <MasterOptions master="template_categories" current={category} />
            </select>
          </Field>
          <Field label="When to use it" className="sm:col-span-2">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} readOnly={!editable} />
          </Field>
        </div>
        <Field label="Template text" hint="Put {{field_name}} wherever case, client or firm details should go. Any new name you invent becomes a field to fill when drafting.">
          <textarea ref={area} className="input draft-paper min-h-[60vh] px-5 py-4" value={body} onChange={(e) => setBody(e.target.value)} readOnly={!editable} spellCheck />
        </Field>
        {editable && (
          <div className="flex justify-end gap-2">
            <Button variant="primary" onClick={save} loading={busy === "save"} disabled={!dirty || !name.trim()}>Save template</Button>
          </div>
        )}
      </div>

      <aside className="space-y-4">
        {tpl && (
          <Panel title="Approval">
            {tpl.is_approved ? (
              <div className="space-y-2 text-sm">
                <Badge tone="ledger">Approved</Badge>
                <p className="text-muted">{tpl.approved_by ? `By ${tpl.approved_by.name}` : ""} {tpl.approved_at && `on ${fmtDate(tpl.approved_at)}`}. Staff can generate drafts from it.</p>
                {can("templates.approve") && <Button size="sm" variant="ghost" onClick={() => approve(false)} loading={busy === "approve"}>Withdraw approval</Button>}
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <Badge tone="amber">Needs approval</Badge>
                <p className="text-muted">Only approved templates can be used for drafts. Editing the text of an approved template withdraws approval.</p>
                {can("templates.approve") && (
                  <Button size="sm" variant="primary" onClick={() => approve(true)} loading={busy === "approve"} disabled={dirty}>
                    <Check className="size-4" aria-hidden /> Approve template
                  </Button>
                )}
                {dirty && <p className="text-xs text-muted">Save before approving.</p>}
              </div>
            )}
          </Panel>
        )}
        <Panel title="Fields" flush>
          {custom.length > 0 && (
            <div className="border-b border-rule px-4 py-3">
              <p className="mb-1.5 text-xs text-muted">Filled in by hand when drafting</p>
              <div className="flex flex-wrap gap-1">{custom.map((c) => <Badge key={c} tone="amber">{c}</Badge>)}</div>
            </div>
          )}
          <p className="px-4 pt-3 text-xs text-muted">Filled automatically. {editable && "Click to insert at the cursor."}</p>
          <ul className="max-h-[50vh] overflow-y-auto px-2 py-2">
            {(known || []).map((k) => (
              <li key={k.name}>
                <button disabled={!editable} onClick={() => insert(k.name)} className="w-full rounded px-2 py-1.5 text-left hover:bg-paper disabled:cursor-default">
                  <code className="text-[0.8rem] text-navy">{`{{${k.name}}}`}</code>
                  <span className="block text-xs text-muted">{k.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        {tpl && editable && (
          <Button variant="danger" size="sm" onClick={remove}><Trash2 className="size-4" aria-hidden /> Remove template</Button>
        )}
      </aside>
    </div>
  );
}
