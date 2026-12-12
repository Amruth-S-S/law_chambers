"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { MasterItemModal } from "@/components/MasterItemModal";
import { Badge, Button, Empty, ErrorNote, Loading, PageHeader, useConfirm, useToast } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { invalidateMasters, type MasterInfo, type MasterItem } from "@/lib/masters";

export default function MasterListPage() {
  const { key } = useParams<{ key: string }>();
  const { can } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const canEdit = can("masters.manage");
  const { data: masters } = useApi<MasterInfo[]>("/masters");
  const info = masters?.find((m) => m.key === key);
  const { data, error, loading, reload } = useApi<MasterItem[]>(`/masters/${key}`);
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<{ item: MasterItem | null } | null>(null);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data || []).filter((i) => !t || i.label.toLowerCase().includes(t) || i.value.toLowerCase().includes(t));
  }, [data, q]);
  const nextOrder = ((data || []).reduce((m, i) => Math.max(m, i.sort_order), 0) || 0) + 10;

  const changed = () => {
    setModal(null);
    reload();
    invalidateMasters();
  };

  const remove = async (item: MasterItem) => {
    if (!(await ask(`Delete "${item.label}"?`))) return;
    try {
      await api(`/masters/${key}/${item.id}`, { method: "DELETE" });
      toast(`"${item.label}" deleted`);
      changed();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (masters && !info) return <ErrorNote message="This master does not exist." />;

  return (
    <>
      <PageHeader
        title={info?.label || "Masters"}
        subtitle={info?.description}
        back={{ href: "/masters", label: "All masters" }}
        actions={canEdit && (
          <Button variant="primary" disabled={!info} onClick={() => setModal({ item: null })}><Plus className="size-4" aria-hidden /> Add new</Button>
        )}
      />
      {!canEdit && (
        <p className="mb-4 rounded-md bg-amber-wash px-4 py-3 text-sm text-amber">
          You can view this list, but only admins and advocates can add, edit or delete items.
        </p>
      )}
      <input className="input mb-4 max-w-md" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
      <div className="overflow-hidden card">
        {error && <div className="p-4"><ErrorNote message={error} onRetry={reload} /></div>}
        {loading && !data && <Loading />}
        {data && rows.length === 0 && (
          <Empty
            title={q ? "Nothing matches" : "No items yet"}
            action={!q && canEdit && <Button variant="primary" onClick={() => setModal({ item: null })}><Plus className="size-4" aria-hidden /> Add the first one</Button>}
          />
        )}
        {rows.length > 0 && (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-12 text-right">#</th>
                  <th>Name</th>
                  {info?.kind === "code" && <th>Code</th>}
                  <th className="text-right">Order</th>
                  <th className="text-right">Used in</th>
                  <th>Status</th>
                  {canEdit && <th className="w-24" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((i, n) => (
                  <tr key={i.id}>
                    <td className="text-right text-muted num">{n + 1}</td>
                    <td className="font-medium">{i.label}</td>
                    {info?.kind === "code" && <td className="font-mono text-xs text-muted">{i.value}</td>}
                    <td className="text-right num">{i.sort_order}</td>
                    <td className="text-right num">{i.used_count || <span className="text-faint">—</span>}</td>
                    <td>{i.is_active ? <Badge tone="ledger">Active</Badge> : <Badge>Inactive</Badge>}</td>
                    {canEdit && (
                      <td>
                        <div className="flex justify-end gap-1">
                          <button onClick={() => setModal({ item: i })} className="rounded p-1.5 text-muted hover:bg-navy-wash hover:text-navy" aria-label={`Edit ${i.label}`} title="Edit">
                            <Pencil className="size-4" />
                          </button>
                          <button onClick={() => remove(i)} className="rounded p-1.5 text-muted hover:bg-tape-wash hover:text-tape" aria-label={`Delete ${i.label}`} title="Delete">
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modal && info && <MasterItemModal info={info} item={modal.item} nextOrder={nextOrder} onClose={() => setModal(null)} onSaved={changed} />}
    </>
  );
}
