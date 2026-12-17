"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, EyeOff, Loader2, X } from "lucide-react";
import { label as humanize } from "@/lib/format";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ buttons */
type Variant = "primary" | "secondary" | "ghost" | "danger";
const btnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";
const btnVariants: Record<Variant, string> = {
  primary: "brand-gradient text-white shadow-[0_4px_14px_-4px_rgb(45_74_214_/_0.55)] hover:brightness-110 hover:shadow-[0_6px_18px_-4px_rgb(45_74_214_/_0.6)]",
  secondary: "bg-surface text-ink border border-rule-strong shadow-sm hover:border-navy hover:text-navy",
  ghost: "text-ink-soft hover:bg-navy-wash hover:text-navy",
  danger: "bg-surface text-tape border border-rule-strong hover:border-tape hover:bg-tape-wash",
};
const btnSizes = { sm: "text-[0.8rem] px-2.5 py-1.5", md: "text-sm px-3.5 py-2" };

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(btnBase, btnVariants[variant], btnSizes[size], className)}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = "secondary",
  size = "md",
  className,
  children,
  download,
  target,
}: {
  href: string;
  variant?: Variant;
  size?: "sm" | "md";
  className?: string;
  children: React.ReactNode;
  download?: boolean;
  target?: string;
}) {
  const cls = cx(btnBase, btnVariants[variant], btnSizes[size], className);
  if (href.startsWith("/api/") || download || target) {
    return (
      <a href={href} className={cls} download={download || undefined} target={target} rel={target ? "noopener" : undefined}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ form bits */
export function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-[0.8rem] font-medium text-ink-soft">
        {label}
        {required && <span className="text-tape"> *</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-tape">{error}</span>}
    </label>
  );
}

export function PasswordInput({ className, ...rest }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input {...rest} type={show ? "text" : "password"} className={cx("input pr-10", className)} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-faint transition-colors hover:bg-navy-wash hover:text-navy"
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        title={show ? "Hide password" : "Show password"}
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </span>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-navy" />
      {children}
    </label>
  );
}

export function Options({ values, blank }: { values: string[]; blank?: string }) {
  return (
    <>
      {blank !== undefined && <option value="">{blank}</option>}
      {values.map((v) => (
        <option key={v} value={v}>
          {humanize(v)}
        </option>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ badges */
export type Tone = "navy" | "tape" | "ledger" | "amber" | "muted";
const tones: Record<Tone, string> = {
  navy: "bg-navy-wash text-navy",
  tape: "bg-tape-wash text-tape",
  ledger: "bg-ledger-wash text-ledger",
  amber: "bg-amber-wash text-amber",
  muted: "bg-[#eef1f6] text-muted",
};

export function Badge({ tone = "muted", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  active: "navy", pending: "amber", stayed: "amber", disposed: "ledger", closed: "muted", transferred: "muted",
  scheduled: "navy", held: "ledger", adjourned: "amber", cancelled: "muted",
  in_progress: "amber", done: "ledger",
  received: "ledger", waived: "muted",
  draft: "muted", in_review: "amber", changes_requested: "tape", approved: "ledger", filed: "navy",
  issued: "navy", partially_paid: "amber", paid: "ledger",
  urgent: "tape", high: "amber",
};
const STATUS_LABELS: Record<string, string> = {
  in_review: "Awaiting review",
  changes_requested: "Changes requested",
  partially_paid: "Part paid",
};

export function StatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge tone="tape">Overdue</Badge>;
  return <Badge tone={STATUS_TONES[status] || "muted"}>{STATUS_LABELS[status] || humanize(status)}</Badge>;
}

export function PriorityMark({ priority }: { priority: string }) {
  if (priority !== "urgent" && priority !== "high") return null;
  return <Badge tone={priority === "urgent" ? "tape" : "amber"}>{humanize(priority)}</Badge>;
}

/* ------------------------------------------------------------------ layout bits */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-navy no-print">
          <ChevronLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-[1.9rem] leading-tight font-semibold tracking-tight text-ink">{title}</h1>
          <span className="mt-2 block h-[3px] w-12 rounded-full bg-gradient-to-r from-gold to-gold-soft" aria-hidden />
          {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
      </div>
    </header>
  );
}

export function Panel({
  title,
  actions,
  children,
  className,
  flush,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={cx("card overflow-hidden", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-rule bg-[#fafbfe] px-4 py-3">
          <h2 className="text-[0.95rem] font-semibold text-ink">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-muted justify-center" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {text}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-md border border-tape/30 bg-tape-wash px-4 py-3 text-sm text-tape" role="alert">
      {message}
      {onRetry && (
        <button className="ml-3 underline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-rule no-print" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={active === t.key}
          onClick={() => onChange(t.key)}
          className={cx(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
            active === t.key ? "border-navy font-medium text-navy" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className="ml-1.5 text-xs text-faint num">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between border-t border-rule px-4 py-3 text-sm text-muted">
      <span className="num">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>
        <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function KeyValue({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="mt-0.5 text-sm text-ink break-words">{v || <span className="text-faint">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ modal */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
  subtitle,
  dismissable = true,
}: {
  open: boolean;
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  dismissable?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const dismissRef = useRef(dismissable);
  useEffect(() => {
    closeRef.current = onClose;
    dismissRef.current = dismissable;
  });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismissRef.current && closeRef.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    const first =
      panel.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ||
      panel.current?.querySelector<HTMLElement>("button");
    first?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-night/50 p-4 backdrop-blur-sm sm:p-8" onMouseDown={(e) => dismissable && e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx("mt-4 w-full overflow-hidden rounded-2xl bg-surface shadow-2xl ring-1 ring-black/5 sm:mt-10", wide ? "max-w-3xl" : "max-w-lg")}
      >
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <div>
            <h2 className="font-serif text-lg font-semibold">{title}</h2>
            {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
          </div>
          {dismissable && (
            <button onClick={onClose} className="rounded p-1 text-muted hover:bg-paper hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </button>
          )}
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-rule bg-[#f8f9fd] px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */
type Toast = { id: number; text: string; tone: "ok" | "error" };
const ToastCtx = createContext<(text: string, tone?: "ok" | "error") => void>(() => {});

/* ------------------------------------------------------------------ confirm dialog */
type ConfirmOpts = { title?: string; confirmLabel?: string; danger?: boolean };
type Ask = { message: string; opts: ConfirmOpts; resolve: (ok: boolean) => void };
const ConfirmCtx = createContext<(message: string, opts?: ConfirmOpts) => Promise<boolean>>(async () => false);

/** `const ask = useConfirm(); if (!(await ask("Delete X?"))) return;` - styled replacement for window.confirm. */
export const useConfirm = () => useContext(ConfirmCtx);

function ConfirmDialog({ ask, onDone }: { ask: Ask; onDone: (ok: boolean) => void }) {
  const danger = ask.opts.danger ?? true;
  return (
    <Modal
      open
      title={ask.opts.title || (danger ? "Please confirm" : "Are you sure?")}
      onClose={() => onDone(false)}
      footer={
        <>
          <Button onClick={() => onDone(false)}>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={() => onDone(true)} autoFocus>
            {ask.opts.confirmLabel || "Delete"}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <span className={cx("grid size-10 shrink-0 place-items-center rounded-full", danger ? "bg-tape-wash text-tape" : "bg-amber-wash text-amber")}>
          <AlertTriangle className="size-5" aria-hidden />
        </span>
        <p className="pt-2 text-sm text-ink-soft">{ask.message}</p>
      </div>
    </Modal>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const confirm = useCallback(
    (message: string, opts: ConfirmOpts = {}) => new Promise<boolean>((resolve) => setAsk({ message, opts, resolve })),
    [],
  );
  const done = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };
  const push = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      <ConfirmCtx.Provider value={confirm}>
      {children}
      {ask && <ConfirmDialog ask={ask} onDone={done} />}
      </ConfirmCtx.Provider>
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pointer-events-auto max-w-sm rounded-xl px-4 py-2.5 text-sm shadow-xl",
              t.tone === "error" ? "bg-tape text-white" : "bg-night text-white ring-1 ring-gold/40",
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
