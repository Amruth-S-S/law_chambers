"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Empty, LinkButton, Loading, PageHeader, Panel, cx } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { fmtDate, fmtINR, fmtINR0, label } from "@/lib/format";
import { useApi } from "@/lib/hooks";

interface Month { label: string; invoiced: number; collected: number; expenses: number; net: number }
interface Report {
  financial_year: string;
  fy_start: number;
  months: Month[];
  totals: { invoiced: number; collected: number; expenses: number; net: number };
  by_mode: { mode: string; amount: number }[];
  top_clients: { client_id: number; name: string; amount: number }[];
}
interface Outstanding { client_id: number; name: string; phone?: string; open_invoices: number; balance: number; oldest_due?: string; days_overdue: number }

// validated categorical palette (light surface): blue, aqua, orange
const SERIES = [
  { key: "invoiced", name: "Invoiced", color: "#2d4ad6" },
  { key: "collected", name: "Collected", color: "#10b981" },
  { key: "expenses", name: "Expenses", color: "#c9a14a" },
] as const;

function compact(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  if (n >= 1e3) return `₹${Math.round(n / 1e3)}k`;
  return `₹${Math.round(n)}`;
}

function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

function MonthlyChart({ months }: { months: Month[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const H = 260, top = 12, bottom = 28, left = 56, right = 8;
  const plotW = w - left - right, plotH = H - top - bottom;
  const max = niceMax(Math.max(...months.flatMap((m) => [m.invoiced, m.collected, m.expenses]), 0));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const slot = plotW / months.length;
  const gap = 2;
  const barW = Math.max(3, Math.min(18, (slot * 0.7 - gap * 2) / 3));
  const groupW = barW * 3 + gap * 2;
  const y = (v: number) => top + plotH - (v / max) * plotH;

  const bar = (x: number, v: number, color: string, key: string) => {
    const h = Math.max(0, (v / max) * plotH);
    if (h <= 0) return null;
    const r = Math.min(4, barW / 2, h);
    const yb = top + plotH;
    // rounded data-end, square at the baseline
    const d = `M${x},${yb} V${yb - h + r} Q${x},${yb - h} ${x + r},${yb - h} H${x + barW - r} Q${x + barW},${yb - h} ${x + barW},${yb - h + r} V${yb} Z`;
    return <path key={key} d={d} fill={color} />;
  };

  const hm = hover !== null ? months[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(left + slot * hover + slot / 2 - 90, 0), w - 180) : 0;

  return (
    <div ref={box} className="relative">
      <div className="mb-3 flex flex-wrap gap-4 text-sm text-ink-soft" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
      <svg width={w} height={H} role="img" aria-label="Monthly invoiced, collected and expenses. The same figures are in the table below." onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={w - right} y1={y(t)} y2={y(t)} stroke="#e6e9f2" strokeWidth={1} />
            <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b" className="num">{compact(t)}</text>
          </g>
        ))}
        {months.map((m, i) => {
          const x0 = left + slot * i + (slot - groupW) / 2;
          return (
            <g key={m.label}>
              {hover === i && <rect x={left + slot * i} y={top} width={slot} height={plotH} fill="#2d4ad6" opacity={0.05} />}
              {SERIES.map((s, j) => bar(x0 + j * (barW + gap), m[s.key], s.color, s.key))}
              <text x={left + slot * i + slot / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="#64748b">{m.label.slice(0, 3)}</text>
              <rect x={left + slot * i} y={top} width={slot} height={plotH + bottom} fill="transparent"
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
            </g>
          );
        })}
        <line x1={left} x2={w - right} y1={top + plotH} y2={top + plotH} stroke="#cfd5e3" />
      </svg>
      {hm && (
        <div className="pointer-events-none absolute top-8 z-10 w-[180px] rounded-md border border-rule bg-surface px-3 py-2 text-xs shadow-lg" style={{ left: tipLeft }}>
          <div className="mb-1 font-medium text-ink">{hm.label}</div>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-ink-soft"><span className="size-2 rounded-sm" style={{ background: s.color }} />{s.name}</span>
              <span className="text-ink num">{fmtINR0(hm[s.key])}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t border-rule pt-1 text-ink-soft"><span>Net</span><span className="num">{fmtINR0(hm.net)}</span></div>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  const now = new Date();
  const currentFy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const [fy, setFy] = useState(currentFy);
  const { data } = useApi<Report>("/reports/monthly", { fy });
  const { data: outstanding } = useApi<Outstanding[]>("/reports/outstanding");
  const modeMax = Math.max(...(data?.by_mode.map((m) => m.amount) || [0]), 1);

  return (
    <>
      <PageHeader
        title="Income report"
        subtitle="Indian financial year, April to March"
        actions={
          <>
            <select className="input w-auto" value={fy} onChange={(e) => setFy(Number(e.target.value))} aria-label="Financial year">
              {Array.from({ length: 6 }, (_, i) => currentFy - i).map((y) => (
                <option key={y} value={y}>FY {y}-{String(y + 1).slice(-2)}</option>
              ))}
            </select>
            <LinkButton href={apiUrl("/reports/monthly.csv", { fy })}><Download className="size-4" aria-hidden /> CSV</LinkButton>
          </>
        }
      />
      {!data ? <Loading /> : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule lg:grid-cols-4">
            {([["Invoiced", data.totals.invoiced, ""], ["Collected", data.totals.collected, ""], ["Expenses", data.totals.expenses, ""], ["Net (collected less expenses)", data.totals.net, data.totals.net < 0 ? "text-tape" : ""]] as [string, number, string][]).map(([k, v, tone]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <div className="text-xs text-muted">{k}</div>
                <div className={cx("font-serif text-2xl font-semibold num", tone)}>{fmtINR0(v)}</div>
              </div>
            ))}
          </div>

          <Panel title={`Month by month, FY ${data.financial_year}`}>
            <MonthlyChart months={data.months} />
          </Panel>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel title="Monthly figures" flush>
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>Month</th><th className="text-right">Invoiced</th><th className="text-right">Collected</th><th className="text-right">Expenses</th><th className="text-right">Net</th></tr></thead>
                  <tbody>
                    {data.months.map((m) => (
                      <tr key={m.label}>
                        <td>{m.label}</td>
                        <td className="text-right num">{fmtINR0(m.invoiced)}</td>
                        <td className="text-right num">{fmtINR0(m.collected)}</td>
                        <td className="text-right num">{fmtINR0(m.expenses)}</td>
                        <td className={cx("text-right font-medium num", m.net < 0 && "text-tape")}>{fmtINR0(m.net)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td>Total</td>
                      <td className="text-right num">{fmtINR0(data.totals.invoiced)}</td>
                      <td className="text-right num">{fmtINR0(data.totals.collected)}</td>
                      <td className="text-right num">{fmtINR0(data.totals.expenses)}</td>
                      <td className="text-right num">{fmtINR0(data.totals.net)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Panel>
            <div className="space-y-5">
              <Panel title="Collections by mode">
                {data.by_mode.length === 0 ? <p className="text-sm text-muted">No payments this year.</p> : (
                  <ul className="space-y-2.5">
                    {[...data.by_mode].sort((a, b) => b.amount - a.amount).map((m) => (
                      <li key={m.mode} className="text-sm">
                        <div className="flex justify-between"><span className="text-ink-soft">{label(m.mode)}</span><span className="num">{fmtINR0(m.amount)}</span></div>
                        <div className="mt-1 h-2 rounded-r bg-paper">
                          <div className="h-2 rounded-r" style={{ width: `${(m.amount / modeMax) * 100}%`, background: "#10b981" }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="Top clients by fees received" flush>
                {data.top_clients.length === 0 ? <Empty title="No payments this year" /> : (
                  <ol className="divide-y divide-rule">
                    {data.top_clients.map((c) => (
                      <li key={c.client_id} className="flex justify-between gap-3 px-4 py-2 text-sm">
                        <Link href={`/clients/${c.client_id}`} className="truncate text-navy hover:underline">{c.name}</Link>
                        <span className="num">{fmtINR0(c.amount)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            </div>
          </div>

          <Panel title="Outstanding by client" flush>
            {!outstanding ? <Loading /> : outstanding.length === 0 ? <Empty title="Nothing outstanding" /> : (
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>Client</th><th>Phone</th><th className="text-right">Open invoices</th><th>Oldest due</th><th className="text-right">Balance</th></tr></thead>
                  <tbody>
                    {outstanding.map((o) => (
                      <tr key={o.client_id}>
                        <td><Link href={`/clients/${o.client_id}`} className="text-navy hover:underline">{o.name}</Link></td>
                        <td className="text-ink-soft">{o.phone || "—"}</td>
                        <td className="text-right num">{o.open_invoices}</td>
                        <td className={o.days_overdue > 0 ? "text-tape" : "text-ink-soft"}>
                          {fmtDate(o.oldest_due)}{o.days_overdue > 0 && <span className="text-xs">, {o.days_overdue} days overdue</span>}
                        </td>
                        <td className="text-right font-medium num">{fmtINR(o.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
