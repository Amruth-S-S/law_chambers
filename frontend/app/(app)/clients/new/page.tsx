"use client";

import { ClientForm } from "@/components/ClientForm";
import { PageHeader } from "@/components/ui";

export default function NewClientPage() {
  return (
    <>
      <PageHeader title="Add a client" back={{ href: "/clients", label: "Clients" }} />
      <ClientForm />
    </>
  );
}
