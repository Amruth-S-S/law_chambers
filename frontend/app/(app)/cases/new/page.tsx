"use client";

import { useSearchParams } from "next/navigation";
import { CaseForm } from "@/components/CaseForm";
import { Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { ClientDetail } from "@/lib/types";

export default function NewCasePage() {
  const clientId = useSearchParams().get("client_id");
  const { data: client, loading } = useApi<ClientDetail>(clientId ? `/clients/${clientId}` : null);
  return (
    <>
      <PageHeader title="Register a case" back={{ href: "/cases", label: "Cases" }} />
      {clientId && loading ? <Loading /> : <CaseForm presetClient={client ? { id: client.id, name: client.name } : null} />}
    </>
  );
}
