"use client";

import { useParams } from "next/navigation";
import { TemplateEditor } from "@/components/TemplateEditor";
import { ErrorNote, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import type { Template } from "@/lib/types";

export default function TemplatePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<Template>(`/templates/${id}`);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title={data.name} back={{ href: "/drafting?tab=templates", label: "Templates" }} />
      <TemplateEditor existing={data} />
    </>
  );
}
