/** Dates from the API are "YYYY-MM-DD" (local, no time zone) or "YYYY-MM-DDTHH:MM:SS". */
export function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const [d, t] = value.split("T");
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return null;
  if (t) {
    const [hh, mm] = t.split(":").map(Number);
    return new Date(y, m - 1, day, hh || 0, mm || 0);
  }
  return new Date(y, m - 1, day);
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

export const todayIso = () => isoDate(new Date());

export function fmtDate(value?: string | null, opts: Intl.DateTimeFormatOptions = {}): string {
  const d = parseDate(value);
  if (!d) return "—";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", ...opts });
}

export function fmtDateTime(value?: string | null): string {
  const d = parseDate(value);
  if (!d) return "—";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function fmtDay(value?: string | null): string {
  return fmtDate(value, { weekday: "short" });
}

/** "Today", "Tomorrow", "In 3 days", "2 days ago" relative to today. */
export function relDay(value?: string | null): string {
  const d = parseDate(value);
  if (!d) return "";
  const today = parseDate(todayIso())!;
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return `In ${diff} days`;
  if (diff < -1 && diff > -30) return `${-diff} days ago`;
  return "";
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const fmtINR = (n?: number | null) => inr.format(n || 0);
export const fmtINR0 = (n?: number | null) => inr0.format(n || 0);

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const SPECIAL_LABELS: Record<string, string> = { upi: "UPI", id_proof: "ID proof", in_person: "In person", stamp_paper: "Stamp paper" };

export const label = (s?: string | null) =>
  s ? SPECIAL_LABELS[s] || s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "";
