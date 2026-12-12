"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CasePicker, ClientPicker, type CaseRef } from "@/components/pickers";
import { Badge, Button, Field, Loading, PageHeader, Panel, cx } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { label } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { CaseDetail, Draft, Ref, Template, TemplateField } from "@/lib/types";

export default function NewDraftPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { data: templates } = useApi<Template[]>("/templates", { approved_only: true });
  const presetCase = params.get("case_id");
  const { data: presetCaseData } = useApi<CaseDetail>(presetCase ? `/cases/${presetCase}` : null);

  const [templateId, setTemplateId] = useState<number | null>(params.get("template_id") ? Number(params.get("template_id")) : null);
  const [kase, setKase] = useState<CaseRef | null>(null);
  const [client, setClient] = useState<Ref | null>(null);
  const [title, setTitle] = useState("");
  const [fields, setFields] = useState<TemplateField[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (presetCaseData) {
      setKase({ id: presetCaseData.id, case_number: presetCaseData.case_number, title: presetCaseData.title });
      if (presetCaseData.clients.length === 1) setClient(presetCaseData.clients[0]);
    }
  }, [presetCaseData]);

  const template = templates?.find((t) => t.id === templateId) || null;

  // load placeholders with values pre-filled from the case / client
  useEffect(() => {
    if (!templateId) return setFields(null);
    let live = true;
    api<TemplateField[]>(`/templates/${templateId}/fields`, { body: { case_id: kase?.id ?? null, client_id: client?.id ?? null } })
      .then((f) => {
        if (!live) return;
        setFields(f);
        setValues((prev) => {
          const next: Record<string, string> = {};
          for (const x of f) next[x.name] = x.known ? x.value : prev[x.name] || "";
          return next;
        });
      })
      .catch((e) => setErr(errMsg(e)));
    return () => {
      live = false;
    };
  }, [templateId, kase?.id, client?.id]);

  useEffect(() => {
    if (template) setTitle(`${template.name}${kase ? ` - ${kase.case_number}` : client ? ` - ${client.name}` : ""}`);
  }, [template, kase, client]);

  const create = async (blank = false) => {
    setBusy(true);
    setErr(null);
    try {
      const body = blank
        ? { title: title || "Untitled draft", case_id: kase?.id ?? null, client_id: client?.id ?? null, content: "# TITLE\n\nStart writing here.\n" }
        : { title, template_id: templateId, case_id: kase?.id ?? null, client_id: client?.id ?? null, field_values: values };
      const d = await api<Draft>("/drafts", { body });
      router.push(`/drafting/drafts/${d.id}`);
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };

  const custom = fields?.filter((f) => !f.known) || [];
  const known = fields?.filter((f) => f.known) || [];
  const missingKnown = known.filter((f) => !values[f.name]);

  return (
    <>
      <PageHeader title="New draft" back={{ href: "/drafting", label: "Drafting" }} />
      {err && <p className="mb-4 rounded-md bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">{err}</p>}
      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Panel title="Template" flush>
          {!templates ? <Loading /> : templates.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">No approved templates yet. An advocate needs to approve one under Drafting, Templates.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto py-1">
              {templates.map((t) => (
                <li key={t.id}>
                  <button
                    onClick={() => setTemplateId(t.id)}
                    className={cx("w-full px-4 py-2.5 text-left hover:bg-paper", templateId === t.id && "bg-navy-wash")}
                    aria-pressed={templateId === t.id}
                  >
                    <span className={cx("block text-sm", templateId === t.id ? "font-medium text-navy" : "text-ink")}>{t.name}</span>
                    <span className="text-xs text-muted">{label(t.category)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-rule px-4 py-3">
            <Button size="sm" variant="ghost" onClick={() => create(true)} loading={busy && !templateId}>Start a blank draft instead</Button>
          </div>
        </Panel>

        <div className="space-y-5">
          <Panel title="Case and client">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Case">
                <CasePicker value={kase} onChange={setKase} clientId={client?.id} />
              </Field>
              <Field label="Client">
                <ClientPicker value={client} onChange={setClient} />
              </Field>
              <Field label="Draft title" className="sm:col-span-2">
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
              </Field>
            </div>
          </Panel>

          {template && fields && (
            <Panel title="Fill in the details">
              {custom.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {custom.map((f) => (
                    <Field key={f.name} label={f.label}>
                      {/facts|grounds|statement|relief|reason|demand|description/.test(f.name) ? (
                        <textarea className="input" rows={3} value={values[f.name] || ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                      ) : (
                        <input className="input" value={values[f.name] || ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                      )}
                    </Field>
                  ))}
                </div>
              )}
              <details className="mt-4 rounded-md bg-paper px-3 py-2">
                <summary className="cursor-pointer text-sm text-ink-soft">
                  {known.length - missingKnown.length} of {known.length} fields filled from the case, client and firm settings
                  {missingKnown.length > 0 && <Badge tone="amber" className="ml-2">{missingKnown.length} empty</Badge>}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {known.map((f) => (
                    <Field key={f.name} label={f.label}>
                      <input className="input" value={values[f.name] || ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                    </Field>
                  ))}
                </div>
              </details>
              <p className="mt-4 text-sm text-muted">Empty fields appear in the draft as [FIELD NAME] so they are easy to spot and complete.</p>
              <div className="mt-4 flex justify-end">
                <Button variant="primary" onClick={() => create(false)} loading={busy} disabled={!title.trim()}>Generate draft</Button>
              </div>
            </Panel>
          )}
          {!template && templates && templates.length > 0 && (
            <p className="rounded-lg border border-dashed border-rule-strong px-4 py-8 text-center text-sm text-muted">Choose a template on the left.</p>
          )}
        </div>
      </div>
    </>
  );
}
