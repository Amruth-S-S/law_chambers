"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { useApi, useDebounced } from "@/lib/hooks";
import type { CaseLookup, ClientLookup, Ref, UserBrief } from "@/lib/types";
import { cx } from "./ui";

interface Option {
  id: number;
  primary: string;
  secondary?: string | null;
}

function Typeahead({
  load,
  onPick,
  placeholder,
  exclude = [],
}: {
  load: (q: string) => Promise<Option[]>;
  onPick: (o: Option) => void;
  placeholder?: string;
  exclude?: number[];
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<Option[]>([]);
  const [hi, setHi] = useState(0);
  const dq = useDebounced(q, 200);
  const box = useRef<HTMLDivElement>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!open) return;
    let live = true;
    loadRef.current(dq.trim()).then((r) => live && (setOpts(r.filter((o) => !exclude.includes(o.id))), setHi(0))).catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq, open, exclude.join(",")]);

  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (o: Option) => {
    onPick(o);
    setQ("");
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <input
        className="input"
        value={q}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(h + 1, opts.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter" && open && opts[hi]) {
            e.preventDefault();
            pick(opts[hi]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-rule bg-surface py-1 shadow-lg" role="listbox">
          {opts.length === 0 && <li className="px-3 py-2 text-sm text-muted">{q ? "No matches" : "Start typing to search"}</li>}
          {opts.map((o, i) => (
            <li
              key={o.id}
              role="option"
              aria-selected={i === hi}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setHi(i)}
              className={cx("cursor-pointer px-3 py-1.5", i === hi && "bg-navy-wash")}
            >
              <span className="block text-sm text-ink">{o.primary}</span>
              {o.secondary && <span className="block truncate text-xs text-muted">{o.secondary}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Chip({ text, onClear }: { text: string; onClear?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-rule-strong bg-paper px-2 py-1 text-sm text-ink">
      <span className="truncate">{text}</span>
      {onClear && (
        <button type="button" onClick={onClear} className="rounded text-muted hover:text-tape" aria-label={`Remove ${text}`}>
          <X className="size-3.5" />
        </button>
      )}
    </span>
  );
}

const loadClients = async (q: string): Promise<Option[]> =>
  (await api<ClientLookup[]>("/clients/lookup", { query: { q } })).map((c) => ({ id: c.id, primary: c.name, secondary: c.phone }));

export function ClientPicker({ value, onChange, placeholder = "Search clients" }: {
  value: Ref | null;
  onChange: (v: Ref | null) => void;
  placeholder?: string;
}) {
  if (value)
    return (
      <div className="flex min-h-[38px] items-center">
        <Chip text={value.name} onClear={() => onChange(null)} />
      </div>
    );
  return <Typeahead load={loadClients} placeholder={placeholder} onPick={(o) => onChange({ id: o.id, name: o.primary })} />;
}

export function ClientMultiPicker({ value, onChange }: { value: Ref[]; onChange: (v: Ref[]) => void }) {
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((c) => (
            <Chip key={c.id} text={c.name} onClear={() => onChange(value.filter((x) => x.id !== c.id))} />
          ))}
        </div>
      )}
      <Typeahead
        load={loadClients}
        placeholder={value.length ? "Add another client" : "Search clients"}
        exclude={value.map((v) => v.id)}
        onPick={(o) => onChange([...value, { id: o.id, name: o.primary }])}
      />
    </div>
  );
}

export interface CaseRef {
  id: number;
  case_number: string;
  title?: string;
  client_ids?: number[];
}

export function CasePicker({ value, onChange, clientId, placeholder = "Search case number or title" }: {
  value: CaseRef | null;
  onChange: (v: CaseRef | null) => void;
  clientId?: number | null;
  placeholder?: string;
}) {
  if (value)
    return (
      <div className="flex min-h-[38px] items-center">
        <Chip text={value.title ? `${value.case_number} — ${value.title}` : value.case_number} onClear={() => onChange(null)} />
      </div>
    );
  return (
    <Typeahead
      placeholder={placeholder}
      load={async (q) =>
        (await api<CaseLookup[]>("/cases/lookup", { query: { q, client_id: clientId || undefined } })).map((c) => ({
          id: c.id,
          primary: c.case_number,
          secondary: `${c.title} — ${c.court_name}`,
          _c: c,
        }))
      }
      onPick={(o) => {
        const c = (o as Option & { _c: CaseLookup })._c;
        onChange({ id: c.id, case_number: c.case_number, title: c.title, client_ids: c.client_ids });
      }}
    />
  );
}

export function UserSelect({ value, onChange, blank = "Unassigned" }: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  blank?: string;
}) {
  const { data } = useApi<UserBrief[]>("/users/lookup");
  return (
    <select className="input" value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{blank}</option>
      {(data || []).map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </select>
  );
}
