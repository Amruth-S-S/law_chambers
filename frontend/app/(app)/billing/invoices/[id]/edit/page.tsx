"use client";

import { useParams } from "next/navigation";
import { InvoiceForm } from "@/components/InvoiceForm";
import { ErrorNote, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { Invoice } from "@/lib/types";

export default function EditInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<Invoice>(`/invoices/${id}`);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={`Edit ${data.invoice_number}`} back={{ href: `/billing/invoices/${id}`, label: data.invoice_number }} />
      <InvoiceForm existing={data} />
    </>
  );
}
