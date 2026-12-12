"use client";

import { useParams } from "next/navigation";
import { CaseForm } from "@/components/CaseForm";
import { ErrorNote, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { CaseDetail } from "@/lib/types";

export default function EditCasePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<CaseDetail>(`/cases/${id}`);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={`Edit ${data.case_number}`} back={{ href: `/cases/${id}`, label: data.case_number }} />
      <CaseForm existing={data} />
    </>
  );
}
