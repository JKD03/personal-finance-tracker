import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Calendar, Check, ChevronDown } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Lens } from './glass/Lens';
import { Badge, Tip } from './ui/primitives';
import { cn } from './ui/cn';
import { formatDate, formatPct } from '../lib/format';
import { buildModel, type XirrEstimate } from '../lib/finance/portfolio';
import type { Dataset, Snapshot } from '../lib/types';

/** XIRR value with an explicit Exact / Estimated / unavailable label. Never shows an estimate as exact. */
export function XirrValue({ x, compact, className }: { x: XirrEstimate; compact?: boolean; className?: string }) {
  if (x.kind === 'unavailable')
    return (
      <Tip content={x.reason}>
        <span className={cn('cursor-help text-ink3', className)}>—</span>
      </Tip>
    );
  const tone = x.rate! > 5e-5 ? 'text-pos' : x.rate! < -5e-5 ? 'text-neg' : 'text-ink';
  return (
    <Tip content={<span>{x.kind === 'exact' ? 'Calculated from your dated transaction ledger.' : x.reason}{x.multipleRoots ? ' These cash flows have more than one solution; the rate closest to zero is shown.' : ''}</span>}>
      <span className={cn('inline-flex cursor-help items-center gap-1.5', className)}>
        <span className={cn('num', tone)}>
          {x.kind === 'estimated' ? '≈ ' : ''}
          {formatPct(x.rate, { sign: true })}
        </span>
        {!compact && <Badge tone={x.kind === 'exact' ? 'pos' : 'neutral'}>{x.kind === 'exact' ? 'Exact' : 'Estimated'}</Badge>}
      </span>
    </Tip>
  );
}

/** A row of floating glass controls. */
export function GlassTray({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('inline-flex flex-wrap items-center gap-2.5', className)}>{children}</div>;
}

/** One refracting glass control. */
export function GlassPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('lit relative isolate flex h-11 items-center rounded-full transition-transform duration-500 [transition-timing-function:var(--spring)] hover:scale-[1.03] active:scale-[0.97]', className)}>
      <Lens radius={22} bezel={15} strength={42} blur={5} />
      {children}
    </div>
  );
}

export const menuContentClass = 'pop lg-float z-[80] min-w-[220px] overflow-hidden rounded-[22px] p-1.5';
export const menuItemClass = 'flex cursor-default select-none items-center gap-2 rounded-[16px] px-3 py-2 text-[13px] text-ink outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-white';

/** Choose which snapshot to view. Rendered inside a glass pill. */
export function SnapshotPicker({ snapshots, value, onChange, label = 'As of' }: { snapshots: Snapshot[]; value: string | null; onChange: (date: string) => void; label?: string }) {
  const sorted = useMemo(() => [...snapshots].sort((a, b) => (a.date < b.date ? 1 : -1)), [snapshots]);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button className="flex h-full items-center gap-2 rounded-full px-4 text-[13px] text-ink outline-none">
          <Calendar className="h-4 w-4 text-accent" strokeWidth={2} />
          <span className="text-ink2">{label}</span>
          <span className="num font-medium">{value ? formatDate(value) : '—'}</span>
          <ChevronDown className="h-3.5 w-3.5 text-ink2" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={8} align="start" className={cn(menuContentClass, 'thin-scroll max-h-[360px] overflow-y-auto')}>
          {sorted.map((s, i) => (
            <DropdownMenu.Item key={s.id} className={menuItemClass} onSelect={() => onChange(s.date)}>
              <span className="w-4">{value === s.date && <Check className="h-3.5 w-3.5" />}</span>
              <span className="num flex-1">{formatDate(s.date)}</span>
              {i === 0 && <span className="text-[11px] opacity-70">Latest</span>}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The portfolio model as it stood on a given snapshot date (later snapshots ignored). */
export function useModelAsOf(ds: Dataset, date: string | null) {
  return useMemo(() => {
    if (!date) return buildModel(ds);
    const snaps = ds.snapshots.filter((s) => s.date <= date);
    const ids = new Set(snaps.map((s) => s.id));
    return buildModel({ ...ds, snapshots: snaps, values: ds.values.filter((v) => ids.has(v.snapshotId)), transactions: ds.transactions.filter((t) => t.date <= date) });
  }, [ds, date]);
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <span className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />;
}

export function Stat({ label, value, sub, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-[12px] font-medium text-ink2">{label}</div>
      <div className="num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-ink2">{sub}</div>}
    </div>
  );
}
