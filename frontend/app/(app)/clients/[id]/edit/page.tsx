"use client";

import { useParams } from "next/navigation";
import { ClientForm } from "@/components/ClientForm";
import { ErrorNote, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { ClientDetail } from "@/lib/types";

export default function EditClientPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<ClientDetail>(`/clients/${id}`);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={`Edit ${data.name}`} back={{ href: `/clients/${id}`, label: data.name }} />
      <ClientForm existing={data} />
    </>
  );
}
