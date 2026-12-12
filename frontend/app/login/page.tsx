"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileText, Gavel, IndianRupee, Scale, ShieldCheck } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Button, Field, PasswordInput } from "@/components/ui";

function LoginForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/login", { body: { email, password } });
      const next = params.get("next");
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="E-mail">
        <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </Field>
      <Field label="Password">
        <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {error && <p className="rounded-md bg-tape-wash px-3 py-2 text-sm text-tape" role="alert">{error}</p>}
      <Button type="submit" variant="primary" className="w-full" loading={busy}>
        Sign in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  // the date is set after mount so the prerendered page never shows the build date
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="night-gradient relative hidden flex-col justify-between overflow-hidden px-12 py-12 text-white lg:flex">
        <span className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-navy/30 blur-3xl" aria-hidden />
        <span className="pointer-events-none absolute -bottom-40 -left-20 size-96 rounded-full bg-gold/15 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-gold-soft to-gold text-night shadow-[0_8px_24px_-8px_rgb(201_161_74_/_0.8)]">
            <Scale className="size-5" aria-hidden />
          </span>
          <div>
            <div className="font-serif text-xl font-semibold">Case Diary</div>
            <div className="text-[0.68rem] uppercase tracking-[0.16em] text-gold-soft/80">Practice manager for advocates</div>
          </div>
        </div>
        <div className="relative">
          <div className="min-h-[7.5rem] bg-gradient-to-b from-gold-soft to-gold bg-clip-text font-serif text-[7.5rem] leading-none font-semibold text-transparent num">
            {today?.getDate()}
          </div>
          <div className="mt-2 min-h-8 font-serif text-2xl text-white/85">
            {today && `${today.toLocaleDateString("en-IN", { weekday: "long" })}, ${today.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}`}
          </div>
          <p className="mt-6 max-w-sm text-sm leading-relaxed text-white/65">
            Matters, hearings, clients, drafts and fees in one diary for the whole chamber.
          </p>
          <ul className="mt-8 grid max-w-md grid-cols-2 gap-3 text-sm">
            {[
              [Gavel, "Cause list & hearings"],
              [FileText, "Documents & drafting"],
              [IndianRupee, "GST invoices & fees"],
              [ShieldCheck, "Roles, audit & backups"],
            ].map(([Icon, text]) => {
              const I = Icon as React.ElementType;
              return (
                <li key={text as string} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-white/80">
                  <I className="size-4 shrink-0 text-gold" aria-hidden />
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="relative text-xs text-white/45">Drafts are prepared for advocate review before filing.</div>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="card w-full max-w-sm p-8">
          <span className="mb-5 grid size-11 place-items-center rounded-xl bg-gradient-to-br from-gold-soft to-gold text-night lg:hidden">
            <Scale className="size-5" aria-hidden />
          </span>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink">Welcome back</h1>
          <span className="mt-2 block h-[3px] w-12 rounded-full bg-gradient-to-r from-gold to-gold-soft" aria-hidden />
          <p className="mb-7 mt-3 text-sm text-muted">Sign in with the account your chamber administrator created for you.</p>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
