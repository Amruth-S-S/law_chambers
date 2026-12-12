"use client";

import { Suspense } from "react";
import { AuthProvider } from "@/components/AuthProvider";
import { Shell } from "@/components/Shell";
import { Loading, ToastProvider } from "@/components/ui";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>
        <Shell>
          <Suspense fallback={<Loading />}>{children}</Suspense>
        </Shell>
      </ToastProvider>
    </AuthProvider>
  );
}
