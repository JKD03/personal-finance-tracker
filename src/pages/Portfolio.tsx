import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { motion } from 'framer-motion';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, FolderPlus, GitCompare, MoreHorizontal, Pencil, Plus, Search } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useMemo, useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { setInvestmentArchived, createCategory } from '../lib/db/repo';
import type { AssetSummary } from '../lib/finance/portfolio';
import { formatDate, formatGrams, formatINR, formatPct, formatUSD } from '../lib/format';
import type { Investment } from '../lib/types';
import { Badge, Button, Card, Delta, Field, Input, PageHeader, SectionTitle, Segmented } from '../components/ui/primitives';
import { Dot, menuContentClass, menuItemClass, XirrValue } from '../components/shared';
import { AddInvestmentDialog } from '../components/AddInvestmentDialog';
import { ConfirmDialog, GlassDialog } from '../components/ui/dialog';
import { cn } from '../components/ui/cn';
import { EChart } from '../components/charts/EChart';
import { holdingsMapOption } from '../components/charts/options';
import InvestmentDetail from './InvestmentDetail';

export default function Portfolio({ param }: { param: string | null }) {
  if (param && /^\d+$/.test(param)) return <InvestmentDetail id={Number(param)} />;
  return <PortfolioTable />;
}

function PortfolioTable() {
  const { model, mutate, toast, dataset } = useApp();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'current', desc: true }]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Investment | null>(null);
  const [catOpen, setCatOpen] = useState(false);

  const data = useMemo(
    () =>
      model.assets.filter((a) => (showArchived || !a.investment.archived) && (cat === 'all' || String(a.investment.categoryId) === cat) && (!q.trim() || a.investment.name.toLowerCase().includes(q.trim().toLowerCase()) || (a.category?.name ?? '').toLowerCase().includes(q.trim().toLowerCase()))),
    [model.assets, showArchived, cat, q],
  );

  const columns = useMemo<ColumnDef<AssetSummary>[]>(
    () => [
      {
        id: 'select',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`Select ${row.original.investment.name} to compare`}
            checked={selected.has(row.original.investment.id)}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setSelected((s) => { const n = new Set(s); e.target.checked ? n.add(row.original.investment.id) : n.delete(row.original.investment.id); return n; })}
            className="h-4 w-4 cursor-pointer accent-[rgb(var(--accent))]"
          />
        ),
      },
      {
        id: 'name',
        header: 'Investment',
        accessorFn: (a) => a.investment.name,
        cell: ({ row }) => {
          const a = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <Dot color={a.category?.color ?? '#8E8E93'} />
              <span className="font-medium text-ink">{a.investment.name}</span>
              {a.investment.currency === 'USD' && <Badge tone="accent">USD</Badge>}
              {a.investment.unitType === 'grams' && <Badge tone="warn">grams</Badge>}
              {a.investment.archived && <Badge>Archived</Badge>}
            </div>
          );
        },
      },
      { id: 'category', header: 'Category', accessorFn: (a) => a.category?.name ?? '', cell: (c) => <span className="text-ink2">{c.getValue<string>()}</span> },
      { id: 'invested', header: 'Invested', accessorFn: (a) => a.invested ?? -Infinity, cell: ({ row }) => <Money a={row.original} field="invested" /> },
      { id: 'current', header: 'Current value', accessorFn: (a) => a.current ?? -Infinity, cell: ({ row }) => <Money a={row.original} field="current" bold /> },
      { id: 'profit', header: 'Profit / loss', accessorFn: (a) => a.profit ?? -Infinity, cell: ({ row }) => <Delta value={row.original.profit}>{row.original.profit === null ? <span className="text-ink3">—</span> : formatINR(row.original.profit, { sign: true })}</Delta> },
      { id: 'absReturn', header: 'Return', accessorFn: (a) => a.absReturn ?? -Infinity, cell: ({ row }) => <Delta value={row.original.absReturn} className="font-medium">{row.original.absReturn === null ? <span className="text-ink3">—</span> : formatPct(row.original.absReturn, { sign: true })}</Delta> },
      { id: 'xirr', header: 'XIRR', accessorFn: (a) => a.xirr.rate ?? -Infinity, cell: ({ row }) => <XirrValue x={row.original.xirr} compact /> },
      { id: 'allocation', header: 'Allocation', accessorFn: (a) => a.allocation ?? -1, cell: ({ row }) => <AllocBar v={row.original.allocation} color={row.original.category?.color} /> },
      { id: 'date', header: 'Latest valuation', accessorFn: (a) => a.latest?.date ?? a.latestComplete?.date ?? '', cell: (c) => <span className="text-ink2">{formatDate(c.getValue<string>() || null)}</span> },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button onClick={(e) => e.stopPropagation()} aria-label="Investment options" className="flex h-7 w-7 items-center justify-center rounded-full text-ink3 hover:bg-ink/5 hover:text-ink">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass} onClick={(e) => e.stopPropagation()}>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setEditing(row.original.investment)}>
                  <Pencil className="h-4 w-4" /> Edit
                </DropdownMenu.Item>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => (row.original.investment.archived ? unarchive(row.original.investment) : setArchiveTarget(row.original.investment))}>
                  {row.original.investment.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} {row.original.investment.archived ? 'Restore' : 'Archive'}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ),
      },
    ],
    [selected], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const table = useReactTable({ data, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });

  const unarchive = async (inv: Investment) => {
    try {
      await mutate(null, (p) => setInvestmentArchived(p.db, inv.id, false));
      toast({ tone: 'success', title: `${inv.name} restored`, detail: 'It will appear in the Entry Sheet again.' });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not restore', detail: errorMessage(e) });
    }
  };

  const lt = model.latestTotals;
  const valued = useMemo(() => model.assets.filter((a) => a.latest?.complete && (a.current ?? 0) > 0), [model.assets]);
  const map = useMemo(() => holdingsMapOption(valued), [valued]);
  const numericCols = new Set(['invested', 'current', 'profit', 'absReturn', 'xirr', 'allocation']);

  return (
    <div>
      <PageHeader
        eyebrow="Portfolio"
        title="Your investments"
        subtitle={`${model.assets.filter((a) => !a.investment.archived).length} active holdings · valued ${formatDate(model.latest?.date)}`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setCatOpen(true)}>
              <FolderPlus className="h-4 w-4" /> New category
            </Button>
            <Button disabled={selected.size < 2} onClick={() => navigate('analytics', `compare:${[...selected].join(',')}`)}>
              <GitCompare className="h-4 w-4" /> Compare{selected.size ? ` (${selected.size})` : ''}
            </Button>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" /> Add investment
            </Button>
          </div>
        }
      />

      {valued.length > 1 && (
        <Card className="mb-6 p-6">
          <SectionTitle
            title="Holdings map"
            subtitle="Tile size is current value. Click a tile to open it."
            right={
              <div className="flex items-center gap-2 text-[12px] text-ink2">
                Loss <span className="h-2 w-28 rounded-full bg-[linear-gradient(90deg,rgb(var(--neg)/0.6),rgb(var(--ink3)/0.2),rgb(var(--pos)/0.6))]" /> Gain
              </div>
            }
          />
          <EChart option={map} height={300} label="Holdings sized by value and tinted by return" onClick={(p) => { const a = valued.find((x) => x.investment.name === p.name); if (a) navigate('portfolio', a.investment.id); }} />
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search investments" className="rounded-full pl-9" />
        </div>
        <div className="thin-scroll flex max-w-full items-center gap-1.5 overflow-x-auto p-1">
          {[{ id: 'all', name: 'All' }, ...dataset.categories.filter((c) => model.assets.some((a) => a.investment.categoryId === c.id))].map((c) => (
            <button key={c.id} onClick={() => setCat(String(c.id))} className={cn('h-8 shrink-0 rounded-full px-3.5 text-[12.5px] font-medium transition-colors', cat === String(c.id) ? 'lg-btn lg-tint [--tint:#0066d6]' : 'lg-btn text-ink2 hover:text-ink')}>
              {c.name}
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-[13px] text-ink2">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[rgb(var(--accent))]" /> Show archived
        </label>
      </div>

      <Card className="overflow-hidden">
        <div className="thin-scroll overflow-x-auto">
          <table className="w-full min-w-[1080px] text-[13.5px]">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-line bg-bg3">
                  {hg.headers.map((h) => {
                    const sorted = h.column.getIsSorted();
                    return (
                      <th key={h.id} className={cn('h-10 whitespace-nowrap px-4 text-[12px] font-medium text-ink2', numericCols.has(h.id) ? 'text-right' : 'text-left', h.id === 'select' && 'w-10 pr-0', h.id === 'actions' && 'w-10')}>
                        {h.column.getCanSort() ? (
                          <button onClick={h.column.getToggleSortingHandler()} className={cn('inline-flex items-center gap-1 hover:text-ink', sorted && 'text-ink')}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sorted === 'asc' ? <ArrowUp className="h-3 w-3" /> : sorted === 'desc' ? <ArrowDown className="h-3 w-3" /> : null}
                          </button>
                        ) : (
                          flexRender(h.column.columnDef.header, h.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row, i) => (
                <motion.tr key={row.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i * 0.015, 0.25) }} onClick={() => navigate('portfolio', row.original.investment.id)} className={cn('cursor-pointer border-b border-line/60 transition-colors hover:bg-bg3', row.original.investment.archived && 'opacity-60')}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className={cn('num h-[52px] whitespace-nowrap px-4', numericCols.has(cell.column.id) && 'text-right', cell.column.id === 'select' && 'pr-0')}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </motion.tr>
              ))}
              {!data.length && (
                <tr>
                  <td colSpan={columns.length} className="py-16 text-center text-ink2">
                    No investments match.
                  </td>
                </tr>
              )}
            </tbody>
            {lt && cat === 'all' && !q && (
              <tfoot>
                <tr className="bg-bg3 font-semibold">
                  <td />
                  <td className="px-4 py-3">Total (INR-valued holdings)</td>
                  <td />
                  <td className="num px-4 text-right">{formatINR(lt.invested)}</td>
                  <td className="num px-4 text-right">{formatINR(lt.current)}</td>
                  <td className="num px-4 text-right"><Delta value={lt.profit}>{formatINR(lt.profit, { sign: true })}</Delta></td>
                  <td className="num px-4 text-right"><Delta value={lt.absReturn}>{formatPct(lt.absReturn, { sign: true })}</Delta></td>
                  <td className="num px-4 text-right"><XirrValue x={model.xirr} compact /></td>
                  <td className="num px-4 text-right">100%</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>
      <p className="mt-3 text-[12px] text-ink3">Tick two or more investments to compare them. Archived investments keep all their history; they are only hidden from new snapshots.</p>

      <AddInvestmentDialog open={addOpen || !!editing} editing={editing} onOpenChange={(o) => { if (!o) { setAddOpen(false); setEditing(null); } }} />
      <ConfirmDialog
        open={!!archiveTarget}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive ${archiveTarget?.name}?`}
        description="It will no longer appear in the Entry Sheet. All of its historical valuations are kept and still count in past snapshots. You can restore it at any time."
        confirmLabel="Archive"
        onConfirm={async () => {
          if (!archiveTarget) return;
          try {
            await mutate('before-archive', (p) => setInvestmentArchived(p.db, archiveTarget.id, true));
            toast({ tone: 'success', title: `${archiveTarget.name} archived` });
          } catch (e) {
            toast({ tone: 'error', title: 'Could not archive', detail: errorMessage(e) });
          }
        }}
      />
      <NewCategoryDialog open={catOpen} onOpenChange={setCatOpen} />
    </div>
  );
}

function Money({ a, field, bold }: { a: AssetSummary; field: 'invested' | 'current'; bold?: boolean }) {
  const v = a[field];
  if (v !== null) return <span className={cn(bold && 'font-medium')}>{formatINR(v)}</span>;
  const p = a.latest;
  if (a.investment.currency === 'USD' && p) {
    const n = field === 'invested' ? p.investedNative : p.currentNative;
    return <span className="text-ink2">{formatUSD(n)}</span>;
  }
  if (a.investment.unitType === 'grams' && p?.quantity !== null && p?.quantity !== undefined) return <span className="text-ink2">{field === 'current' ? formatGrams(p.quantity) : '—'}</span>;
  return <span className="text-ink3">—</span>;
}

function AllocBar({ v, color }: { v: number | null; color?: string }) {
  if (v === null) return <span className="text-ink3">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-bg2">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(2, v * 100)}%`, background: color ?? 'rgb(var(--accent))' }} />
      </span>
      <span className="w-12 text-right">{formatPct(v, { decimals: 1 })}</span>
    </span>
  );
}

export function NewCategoryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { mutate, toast, dataset } = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'market' | 'fixed'>('market');
  const [color, setColor] = useState('#5E5CE6');
  const colors = ['#0071E3', '#5E5CE6', '#34C759', '#FF9F0A', '#FF375F', '#30B0C7', '#AF52DE', '#C9A227', '#64D2FF', '#8E8E93'];
  return (
    <GlassDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New category"
      width={440}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            onClick={async () => {
              if (dataset.categories.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) return toast({ tone: 'error', title: 'That category already exists' });
              try {
                await mutate(null, (p) => createCategory(p.db, { name, color, kind }));
                toast({ tone: 'success', title: `Category “${name.trim()}” created` });
                setName('');
                onOpenChange(false);
              } catch (e) {
                toast({ tone: 'error', title: 'Could not create category', detail: errorMessage(e) });
              }
            }}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Real Estate" />
        </Field>
        <Field label="Type" hint="Fixed-return holdings (FD, RD, PPF) are checked for unexpected value drops.">
          <Segmented value={kind} onChange={setKind} options={[{ value: 'market', label: 'Market-linked' }, { value: 'fixed', label: 'Fixed return' }]} />
        </Field>
        <Field label="Colour">
          <div className="flex gap-2">
            {colors.map((c) => (
              <button key={c} onClick={() => setColor(c)} aria-label={c} className={cn('h-7 w-7 rounded-full transition-transform', color === c && 'scale-110 ring-2 ring-offset-2 ring-offset-bg')} style={{ background: c, ['--tw-ring-color' as string]: c }} />
            ))}
          </div>
        </Field>
      </div>
    </GlassDialog>
  );
}

