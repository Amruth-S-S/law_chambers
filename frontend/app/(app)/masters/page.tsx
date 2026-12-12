"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { MasterItemModal } from "@/components/MasterItemModal";
import { Button, ErrorNote, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { invalidateMasters, type MasterInfo } from "@/lib/masters";

export default function MastersPage() {
  const { can } = useAuth();
  const canEdit = can("masters.manage");
  const { data, error, reload } = useApi<MasterInfo[]>("/masters");
  const [adding, setAdding] = useState<MasterInfo | null>(null);

  return (
    <>
      <PageHeader title="Masters" subtitle="The lists behind every dropdown in the app. Add an item here and it appears in the forms straight away." />
      {!canEdit && (
        <p className="mb-4 rounded-md bg-amber-wash px-4 py-3 text-sm text-amber">
          You can view these lists, but only admins and advocates can add, edit or delete items.
        </p>
      )}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((m) => (
            <div key={m.key} className="card flex flex-col p-4">
              <Link href={`/masters/${m.key}`} className="group flex flex-1 items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink group-hover:text-navy">{m.label}</div>
                  <div className="mt-0.5 text-sm text-muted">{m.description}</div>
                </div>
                <span className="rounded-full bg-navy-wash px-2.5 py-0.5 text-sm font-medium text-navy num">{m.count}</span>
              </Link>
              <div className="mt-3 flex items-center justify-between border-t border-rule pt-3">
                <Link href={`/masters/${m.key}`} className="inline-flex items-center gap-1 text-sm text-navy hover:underline">
                  View list <ChevronRight className="size-4" aria-hidden />
                </Link>
                {canEdit && (
                  <Button size="sm" variant="primary" onClick={() => setAdding(m)}>
                    <Plus className="size-4" aria-hidden /> Add
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <MasterItemModal
          info={adding}
          item={null}
          nextOrder={(adding.count + 1) * 10}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            reload();
            invalidateMasters();
          }}
        />
      )}
    </>
  );
}
