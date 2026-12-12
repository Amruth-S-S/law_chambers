"use client";

import { TemplateEditor } from "@/components/TemplateEditor";
import { PageHeader } from "@/components/ui";

export default function NewTemplatePage() {
  return (
    <>
      <PageHeader title="New template" back={{ href: "/drafting?tab=templates", label: "Templates" }} />
      <TemplateEditor />
    </>
  );
}
