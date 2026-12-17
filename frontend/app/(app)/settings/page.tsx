"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Download, KeyRound, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge, Button, Checkbox, Empty, Field, Loading, Modal, PageHeader, Pagination, Panel, PasswordInput, Tabs, cx, useConfirm, useToast } from "@/components/ui";
import { api, apiUrl, errMsg } from "@/lib/api";
import { fmtBytes, fmtDate, fmtDateTime, label } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Me, Page, Settings, User, UserBrief } from "@/lib/types";

/* ------------------------------------------------------------------ firm profile */
const FIRM_FIELDS: { key: string; label: string; hint?: string; wide?: boolean; area?: boolean }[] = [
  { key: "firm_name", label: "Chamber / firm name" },
  { key: "advocate_name", label: "Advocate name", hint: "Printed on invoices and filled into drafts" },
  { key: "enrollment_no", label: "Bar Council enrolment no." },
  { key: "phone", label: "Office phone" },
  { key: "email", label: "Office e-mail" },
  { key: "city", label: "City and PIN" },
  { key: "address", label: "Office address", wide: true },
  { key: "gstin", label: "GSTIN" },
  { key: "pan", label: "PAN" },
  { key: "bank_details", label: "Bank details for invoices", wide: true, area: true },
  { key: "invoice_prefix", label: "Invoice number prefix", hint: "Numbers run per financial year, e.g. INV/2026-27/0001" },
  { key: "receipt_prefix", label: "Receipt number prefix" },
  { key: "default_tax_percent", label: "Default GST %", hint: "0 if you are not GST registered" },
  { key: "invoice_due_days", label: "Invoice due in (days)" },
  { key: "invoice_terms", label: "Invoice terms", wide: true, area: true },
];

function FirmTab() {
  const { can, reloadSettings } = useAuth();
  const toast = useToast();
  const { data } = useApi<Settings>("/settings");
  const [f, setF] = useState<Settings>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);
  const editable = can("settings.edit");
  const save = async () => {
    setBusy(true);
    try {
      const values: Record<string, string> = {};
      for (const fd of FIRM_FIELDS) values[fd.key] = f[fd.key] || "";
      setF(await api<Settings>("/settings", { method: "PUT", body: { values } }));
      reloadSettings();
      toast("Firm details saved");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <Loading />;
  return (
    <Panel title="Chamber details" actions={editable && <Button variant="primary" size="sm" onClick={save} loading={busy}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FIRM_FIELDS.map((fd) => (
          <Field key={fd.key} label={fd.label} hint={fd.hint} className={fd.wide ? "sm:col-span-2 lg:col-span-3" : ""}>
            {fd.area ? (
              <textarea className="input" rows={2} value={f[fd.key] || ""} readOnly={!editable} onChange={(e) => setF({ ...f, [fd.key]: e.target.value })} />
            ) : (
              <input className="input" value={f[fd.key] || ""} readOnly={!editable} onChange={(e) => setF({ ...f, [fd.key]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ my account */
function AccountTab() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return toast("The new passwords do not match", "error");
    setBusy(true);
    try {
      setMe(await api<Me>("/auth/change-password", { body: { current_password: cur, new_password: pw } }));
      setCur(""); setPw(""); setPw2("");
      toast("Password changed. Other devices have been signed out.");
    } catch (e2) {
      toast(errMsg(e2), "error");
    } finally {
      setBusy(false);
    }
  };
  if (!me) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Your account">
        <dl className="space-y-2 text-sm">
          <div><dt className="text-xs text-muted">Name</dt><dd>{me.user.name}</dd></div>
          <div><dt className="text-xs text-muted">E-mail</dt><dd>{me.user.email}</dd></div>
          <div><dt className="text-xs text-muted">Role</dt><dd className="capitalize">{me.user.role}</dd></div>
          <div><dt className="text-xs text-muted">Last sign-in</dt><dd>{fmtDateTime(me.user.last_login_at)}</dd></div>
        </dl>
      </Panel>
      <Panel title="Change password">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password"><PasswordInput autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></Field>
          <Field label="New password" hint="At least 8 characters with letters and numbers"><PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></Field>
          <Field label="Repeat new password"><PasswordInput autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></Field>
          <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy}>Change password</Button></div>
        </form>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ users */
const ROLE_TEXT: Record<string, string> = {
  admin: "Everything, including users, settings, backups and the audit log",
  advocate: "All case, client, drafting and billing work; approves drafts and templates",
  clerk: "Day-to-day entry for cases, hearings, clients, documents and payments; cannot delete, approve or see reports",
};

function UserModal({ user, open, onClose, onSaved }: { user: User | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: "", email: "", phone: "", role: "advocate", enrollment_no: "", password: "", is_active: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setF({ name: user?.name || "", email: user?.email || "", phone: user?.phone || "", role: user?.role || "advocate",
        enrollment_no: user?.enrollment_no || "", password: "", is_active: user?.is_active ?? true });
      setErr(null);
    }
  }, [open, user]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { password, ...rest } = f;
      if (user) await api(`/users/${user.id}`, { method: "PUT", body: { ...rest, phone: rest.phone || null, enrollment_no: rest.enrollment_no || null } });
      else await api("/users", { body: { ...rest, password, phone: rest.phone || null, enrollment_no: rest.enrollment_no || null } });
      toast(user ? "Advocate updated" : "Advocate added. They will set their own password at first sign-in.");
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} title={user ? `Edit ${user.name}` : "Add advocate"} onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy}>{user ? "Save advocate" : "Add advocate"}</Button>
      </>
    }>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="E-mail (used to sign in)" required className="sm:col-span-2"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Enrolment no."><input className="input" value={f.enrollment_no} onChange={(e) => setF({ ...f, enrollment_no: e.target.value })} /></Field>
        <Field label="Role" hint={ROLE_TEXT[f.role]} className="sm:col-span-2">
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="admin">Admin</option><option value="advocate">Advocate</option><option value="clerk">Clerk / staff</option>
          </select>
        </Field>
        {!user && (
          <Field label="Temporary password" required hint="They must change it when they first sign in" className="sm:col-span-2">
            <input className="input" type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="off" />
          </Field>
        )}
        {user && (
          <label className="inline-flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="size-4 accent-navy" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
            Account active (unticking signs them out and blocks sign-in)
          </label>
        )}
      </div>
      {err && <p className="mt-3 text-sm text-tape" role="alert">{err}</p>}
    </Modal>
  );
}

function UsersTab() {
  const toast = useToast();
  const { data, reload } = useApi<User[]>("/users");
  const [editing, setEditing] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const reset = async (u: User) => {
    const pw = prompt(`New temporary password for ${u.name} (8+ characters, letters and numbers):`);
    if (!pw) return;
    try {
      await api(`/users/${u.id}/reset-password`, { body: { new_password: pw } });
      toast(`Password reset. ${u.name} must change it at next sign-in.`);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <Panel title="People with access" flush actions={<Button size="sm" variant="primary" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="size-4" aria-hidden /> Add advocate</Button>}>
      {!data ? <Loading /> : (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className={u.is_active ? "" : "opacity-60"}>
                  <td><div className="font-medium">{u.name}</div><div className="text-xs text-muted">{u.email}</div></td>
                  <td><span className="capitalize">{u.role}</span>{!u.is_active && <Badge className="ml-2">Inactive</Badge>}{u.must_change_password && u.is_active && <Badge tone="amber" className="ml-2">Temporary password</Badge>}</td>
                  <td className="text-sm text-muted">{fmtDateTime(u.last_login_at)}</td>
                  <td>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => { setEditing(u); setOpen(true); }}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => reset(u)}><KeyRound className="size-4" aria-hidden /> Reset password</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-rule px-4 py-3 text-xs text-muted">
        {Object.entries(ROLE_TEXT).map(([r, t]) => <p key={r}><span className="font-medium capitalize text-ink-soft">{r}:</span> {t}.</p>)}
      </div>
      <UserModal open={open} user={editing} onClose={() => setOpen(false)} onSaved={reload} />
    </Panel>
  );
}

/* ------------------------------------------------------------------ menu access */
type MenuAccessData = {
  menus: { key: string; label: string }[];
  users: { id: number; name: string; email: string; role: string; is_active: boolean; menus: string[]; restricted: boolean }[];
};

function MenuAccessTab() {
  const toast = useToast();
  const { me, reload: reloadMe } = useAuth();
  const { data, reload } = useApi<MenuAccessData>("/users/menu-access");
  const [userId, setUserId] = useState<number | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const users = data?.users || [];
  const user = users.find((u) => u.id === userId) || null;
  const isAdmin = user?.role === "admin";
  const pick = (id: number) => {
    setUserId(id);
    setChosen(new Set(users.find((u) => u.id === id)?.menus || []));
  };
  // select the first non-admin user once the list arrives
  useEffect(() => {
    if (data && userId === null) {
      const first = data.users.find((u) => u.role !== "admin") || data.users[0];
      if (first) {
        setUserId(first.id);
        setChosen(new Set(first.menus));
      }
    }
  }, [data, userId]);

  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  };
  const dirty = !!user && !isAdmin && (user.menus.length !== chosen.size || user.menus.some((m) => !chosen.has(m)));

  const save = async () => {
    if (!user) return;
    if (chosen.size === 0) return toast("Select at least one menu", "error");
    setBusy(true);
    try {
      await api(`/users/${user.id}/menus`, { method: "PUT", body: { menus: [...chosen] } });
      toast(`Menu access saved for ${user.name}`);
      await reload();
      if (user.id === me?.user.id) await reloadMe();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <Loading />;
  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <Panel title="Users" flush>
        <ul className="max-h-[calc(100vh-18rem)] overflow-y-auto">
          {users.map((u) => (
            <li key={u.id}>
              <button
                onClick={() => pick(u.id)}
                className={cx(
                  "flex w-full items-center gap-2 border-b border-rule px-4 py-2.5 text-left last:border-0 hover:bg-paper",
                  u.id === userId && "bg-navy-wash",
                  !u.is_active && "opacity-60",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className={cx("block truncate text-sm font-medium", u.id === userId && "text-navy")}>{u.name}</span>
                  <span className="block truncate text-xs capitalize text-muted">{u.role}</span>
                </span>
                {u.role === "admin" ? <Badge>All menus</Badge> : u.restricted ? <Badge tone="amber">{u.menus.length} menus</Badge> : <Badge tone="ledger">All menus</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title={user ? `Menus for ${user.name}` : "Menus"}
        actions={user && !isAdmin && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setChosen(new Set(data.menus.map((m) => m.key)))}>Select all</Button>
            <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>Clear</Button>
          </>
        )}
      >
        {!user ? <Empty title="Choose a user" /> : isAdmin ? (
          <p className="text-sm text-muted">Admins always see every menu, so the office can never be locked out.</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-muted">Tick the menus {user.name} should see. Unticked menus disappear from their sidebar and their pages are blocked. Settings always stays available.</p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {data.menus.map((m) => (
                <div key={m.key} className={cx("rounded-lg border px-3 py-2.5", chosen.has(m.key) ? "border-navy/40 bg-navy-wash/50" : "border-rule")}>
                  <Checkbox checked={chosen.has(m.key)} onChange={(v) => toggle(m.key, v)}>{m.label}</Checkbox>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">Menus a user&apos;s role does not allow (for example Reports for clerks) stay hidden even if ticked.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setChosen(new Set(user.menus))} disabled={!dirty}>Undo changes</Button>
              <Button variant="primary" onClick={save} loading={busy} disabled={!dirty}>Save access</Button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ backups & system */
function BackupsTab() {
  const toast = useToast();
  const ask = useConfirm();
  const { data, reload } = useApi<{ name: string; size_bytes: number; created_at: string }[]>("/backups");
  const { data: status } = useApi<Record<string, string | number | boolean | null>>("/system/status");
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const b = await api<{ name: string }>("/backups", { method: "POST" });
      toast(`Backup ${b.name} created`);
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (name: string) => {
    if (!(await ask(`Delete ${name}?`))) return;
    try {
      await api(`/backups/${name}`, { method: "DELETE" });
      toast("Backup deleted");
      reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <div className="space-y-5">
      <Panel title="Backups" flush actions={<Button size="sm" variant="primary" onClick={make} loading={busy}>Back up now</Button>}>
        <p className="border-b border-rule px-4 py-3 text-sm text-muted">
          Each backup is one zip with the full database and every uploaded document.
          {status?.auto_backup ? ` An automatic backup runs daily after ${status.auto_backup_hour}:00 and the last ${status.backup_keep} are kept.` : " Automatic backups are switched off."}
          {" "}Download backups regularly and keep a copy off this server.
        </p>
        {!data ? <Loading /> : data.length === 0 ? <Empty title="No backups yet" /> : (
          <ul className="divide-y divide-rule">
            {data.map((b) => (
              <li key={b.name} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{fmtDateTime(b.created_at)}</div>
                  <div className="text-xs text-muted">{b.name}, {fmtBytes(b.size_bytes)}{b.name.endsWith("_auto.zip") ? ", automatic" : ""}</div>
                </div>
                <a className="inline-flex items-center gap-1 text-navy hover:underline" href={apiUrl(`/backups/${b.name}/download`)}><Download className="size-4" aria-hidden /> Download</a>
                <button className="rounded p-1.5 text-muted hover:text-tape" onClick={() => remove(b.name)} aria-label={`Delete ${b.name}`}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <SystemPanel status={status} />
    </div>
  );
}

function SystemPanel({ status }: { status: Record<string, string | number | boolean | null> | null }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async () => {
    setBusy("run");
    try {
      const r = await api<{ notifications: number }>("/notifications/run-now", { method: "POST" });
      toast(`${r.notifications} new reminder(s) created`);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const testMail = async () => {
    setBusy("mail");
    try {
      toast((await api<{ message: string }>("/system/test-email", { method: "POST" })).message);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  if (!status) return null;
  return (
    <Panel title="System" actions={
      <>
        <Button size="sm" onClick={run} loading={busy === "run"}>Run reminders now</Button>
        <Button size="sm" onClick={testMail} loading={busy === "mail"} disabled={!status.email_enabled}>Send test e-mail</Button>
      </>
    }>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted">Database</dt><dd>{String(status.database)}</dd></div>
        <div><dt className="text-xs text-muted">Documents stored</dt><dd>{fmtBytes(Number(status.storage_used_bytes))}</dd></div>
        <div><dt className="text-xs text-muted">Free disk space</dt><dd>{fmtBytes(Number(status.disk_free_bytes))}</dd></div>
        <div><dt className="text-xs text-muted">Background reminders</dt><dd>{status.scheduler_enabled ? "On" : "Off (run scripts/run_jobs.py from cron)"}</dd></div>
        <div><dt className="text-xs text-muted">Daily e-mail digest</dt><dd>{status.email_enabled ? `On, last sent ${status.last_digest ? fmtDate(String(status.last_digest)) : "never"}` : "Off (SMTP not configured)"}</dd></div>
        <div><dt className="text-xs text-muted">Last automatic backup</dt><dd>{status.last_auto_backup ? fmtDate(String(status.last_auto_backup)) : "Not yet"}</dd></div>
        <div><dt className="text-xs text-muted">Time zone</dt><dd>{String(status.timezone)}</dd></div>
        <div><dt className="text-xs text-muted">Upload limit</dt><dd>{String(status.max_upload_mb)} MB per file</dd></div>
      </dl>
    </Panel>
  );
}

/* ------------------------------------------------------------------ audit */
interface Audit { id: number; action: string; entity?: string; entity_id?: string; summary?: string; ip_address?: string; created_at: string; user?: UserBrief | null }

function AuditTab() {
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState("");
  const { data } = useApi<Page<Audit>>("/audit", { page, page_size: 50, entity });
  return (
    <Panel title="Activity log" flush actions={
      <select className="input w-auto py-1 text-sm" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} aria-label="Filter">
        <option value="">Everything</option>
        {["user", "case", "client", "hearing", "document", "draft", "template", "invoice", "payment", "expense", "settings", "backup"].map((x) => <option key={x} value={x}>{label(x)}</option>)}
      </select>
    }>
      {!data ? <Loading /> : (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th><th>IP</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap text-sm text-muted">{fmtDateTime(a.created_at)}</td>
                  <td className="text-sm">{a.user?.name || "—"}</td>
                  <td className="text-sm"><Badge tone={a.action.includes("fail") || a.action === "delete" ? "tape" : "muted"}>{label(a.action)}</Badge> <span className="text-muted">{a.entity}</span></td>
                  <td className="text-sm text-ink-soft">{a.summary}</td>
                  <td className="text-xs text-muted">{a.ip_address}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />}
    </Panel>
  );
}

export default function SettingsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const [tab, setTab] = useState(params.get("tab") || "firm");
  const tabs = [
    { key: "firm", label: "Chamber details" },
    { key: "account", label: "My account" },
    ...(can("users.manage") ? [{ key: "users", label: "Advocate and access" }, { key: "menus", label: "Menu access" }] : []),
    ...(can("backups.manage") ? [{ key: "backups", label: "Backups and system" }] : []),
    ...(can("audit.view") ? [{ key: "audit", label: "Activity log" }] : []),
  ];
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs tabs={tabs} active={tab} onChange={(k) => { setTab(k); router.replace(`/settings?tab=${k}`); }} />
      {tab === "firm" && <FirmTab />}
      {tab === "account" && <AccountTab />}
      {tab === "users" && <UsersTab />}
      {tab === "menus" && <MenuAccessTab />}
      {tab === "backups" && <BackupsTab />}
      {tab === "audit" && <AuditTab />}
    </>
  );
}
