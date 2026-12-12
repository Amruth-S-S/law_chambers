"use client";

import { useSearchParams } from "next/navigation";
import { InvoiceForm } from "@/components/InvoiceForm";
import { Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { CaseDetail, ClientDetail } from "@/lib/types";

export default function NewInvoicePage() {
  const params = useSearchParams();
  const clientId = params.get("client_id");
  const caseId = params.get("case_id");
  const { data: kase, loading: l1 } = useApi<CaseDetail>(caseId ? `/cases/${caseId}` : null);
  const { data: client, loading: l2 } = useApi<ClientDetail>(clientId ? `/clients/${clientId}` : null);
  const presetClient = client ? { id: client.id, name: client.name } : kase?.clients[0] || null;
  return (
    <>
      <PageHeader title="New invoice" back={{ href: "/billing", label: "Billing" }} subtitle="The invoice number is assigned when you save" />
      {l1 || l2 ? <Loading /> : (
        <InvoiceForm
          presetClient={presetClient}
          presetCase={kase ? { id: kase.id, case_number: kase.case_number, title: kase.title, client_ids: kase.clients.map((c) => c.id) } : null}
        />
      )}
    </>
  );
}
