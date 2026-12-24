import { AlertTriangle, Download, Info, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useEffect, useMemo, useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { correctSnapshot, deleteSnapshot } from '../lib/db/repo';
import type { Model } from '../lib/finance/portfolio';
import { formatDate, formatGrams, formatINR, formatIndianNumber, formatPct, formatUSD, isValidISODate, parseNumberInput } from '../lib/format';
import type { Snapshot } from '../lib/types';
import { Badge, Button, Card, Delta, Field, Input, Notice, PageHeader, Segmented, SectionTitle } from '../components/ui/primitives';
import { ConfirmDialog, GlassDialog } from '../components/ui/dialog';
import { Dot, menuContentClass, menuItemClass } from '../components/shared';
import { ImportHistoryButton } from '../components/TrackerImport';
import { buildHistoryWorkbook } from '../lib/export/xlsx';
import { cn } from '../components/ui/cn';

type View = 'snapshots' | 'sheet' | 'compare' | 'checks';

export default function History({ param }: { param: string | null }) {
  const { model, platform, toast } = useApp();
  const [view, setView] = useState<View>(param === 'checks' ? 'checks' : param === 'sheet' ? 'sheet' : param === 'compare' ? 'compare' : 'snapshots');
  useEffect(() => { if (param === 'checks') setView('checks'); }, [param]);
  const warnings = model.flags.filter((f) => f.severity === 'warning').length;

  const exportHistory = async () => {
    try {
      const wb = await buildHistoryWorkbook(model);
      const buf = new Uint8Array(await wb.xlsx.writeBuffer());
      const path = await platform!.saveExport('Valuation_History.xlsx', buf);
      toast({ tone: 'success', title: 'Valuation history exported', detail: path ?? 'Downloaded' });
      if (path) platform!.reveal(path).catch(() => {});
    } catch (e) {
      toast({ tone: 'error', title: 'Export failed', detail: errorMessage(e) });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="History"
        title="Every snapshot, preserved"
        subtitle={`${model.snapshots.length} valuations from ${formatDate(model.snapshots[0]?.date)} to ${formatDate(model.latest?.date)}. Saving a new snapshot never changes an old one.`}
        right={
          <div className="flex gap-2">
            <ImportHistoryButton />
            <Button onClick={exportHistory}>
              <Download className="h-4 w-4" /> Export history
            </Button>
          </div>
        }
      />
      <div className="mb-6">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'snapshots', label: 'Snapshots' },
            { value: 'sheet', label: 'Spreadsheet view' },
            { value: 'compare', label: 'Compare dates' },
            { value: 'checks', label: <span className="flex items-center gap-1.5">Data checks {warnings > 0 && <span className="rounded-full bg-warn/15 px-1.5 text-[11px] text-warn">{warnings}</span>}</span> },
          ]}
        />
      </div>
      {view === 'snapshots' && <SnapshotList m={model} onCompare={() => setView('compare')} />}
      {view === 'sheet' && <SheetView m={model} />}
      {view === 'compare' && <CompareDates m={model} />}
      {view === 'checks' && <DataChecks m={model} />}
    </div>
  );
}

function SnapshotList({ m }: { m: Model; onCompare: () => void }) {
  const { mutate, toast } = useApp();
  const [del, setDel] = useState<Snapshot | null>(null);
  const [edit, setEdit] = useState<Snapshot | null>(null);
  const rows = [...m.totals].reverse();
  return (
    <>
      <Card className="overflow-hidden">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
              {['Valuation date', 'Total invested', 'Current value', 'Profit', 'Absolute return', 'Change in value', 'Holdings', 'Source', ''].map((h, i) => (
                <th key={i} className={cn('h-10 px-5 font-medium', i === 0 || i === 7 ? 'text-left' : 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => {
              const prev = rows[i + 1];
              return (
                <tr key={t.snapshot.id} className="border-b border-line/60 hover:bg-bg3">
                  <td className="num h-12 px-5 font-medium">
                    {formatDate(t.snapshot.date)}
                    {i === 0 && <Badge tone="accent" className="ml-2">Latest</Badge>}
                  </td>
                  <td className="num px-5 text-right">{formatINR(t.invested)}</td>
                  <td className="num px-5 text-right font-medium">{formatINR(t.current)}</td>
                  <td className="num px-5 text-right"><Delta value={t.profit}>{formatINR(t.profit, { sign: true })}</Delta></td>
                  <td className="num px-5 text-right"><Delta value={t.absReturn}>{formatPct(t.absReturn, { sign: true })}</Delta></td>
                  <td className="num px-5 text-right">{prev ? <Delta value={t.current - prev.current}>{formatINR(t.current - prev.current, { sign: true })}</Delta> : <span className="text-ink3">—</span>}</td>
                  <td className="num px-5 text-right text-ink2">
                    {t.includedIds.length}
                    {t.excluded.length > 0 && <span className="text-ink3"> +{t.excluded.length}</span>}
                  </td>
                  <td className="px-5 text-ink2">{t.snapshot.source === 'import' ? 'Excel import' : 'Entry sheet'}</td>
                  <td className="px-3 text-right">
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <button aria-label="Snapshot options" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink3 hover:bg-ink/5 hover:text-ink">
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                          <DropdownMenu.Item className={menuItemClass} onSelect={() => setEdit(t.snapshot)}>
                            <Pencil className="h-4 w-4" /> Correct values…
                          </DropdownMenu.Item>
                          <DropdownMenu.Item className={cn(menuItemClass, 'text-neg data-[highlighted]:bg-neg')} onSelect={() => setDel(t.snapshot)}>
                            <Trash2 className="h-4 w-4" /> Delete snapshot…
                          </DropdownMenu.Item>
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <p className="mt-3 text-[12px] text-ink3">“+n” holdings are recorded but not INR-valued on that date (USD without a rate, or grams without an INR value).</p>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={`Delete the ${del ? formatDate(del.date) : ''} snapshot?`}
        description={<>This permanently removes every value recorded on that date. An automatic backup is taken first, so it can be restored from Settings → Backup & restore.</>}
        confirmLabel="Delete snapshot"
        destructive
        requireText="delete"
        onConfirm={async () => {
          if (!del) return;
          try {
            await mutate('before-delete-snapshot', (p) => deleteSnapshot(p.db, del.id));
            toast({ tone: 'success', title: `Snapshot ${formatDate(del.date)} deleted`, detail: 'A backup was saved first.' });
          } catch (e) {
            toast({ tone: 'error', title: 'Could not delete', detail: errorMessage(e) });
          }
        }}
      />
      <CorrectSnapshotDialog snapshot={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function CorrectSnapshotDialog({ snapshot, onClose }: { snapshot: Snapshot | null; onClose: () => void }) {
  const { dataset, mutate, toast } = useApp();
  const [date, setDate] = useState('');
  const [usd, setUsd] = useState('');
  const [gold, setGold] = useState('');
  const [vals, setVals] = useState<Record<number, { invested: string; current: string; qty: string }>>({});
  const [busy, setBusy] = useState(false);
  const invs = dataset.investments.filter((i) => !i.archived || dataset.values.some((v) => v.snapshotId === snapshot?.id && v.investmentId === i.id));

  useEffect(() => {
    if (!snapshot) return;
    setDate(snapshot.date);
    setUsd(snapshot.usdInr?.toString() ?? '');
    setGold(snapshot.goldPerGram?.toString() ?? '');
    const v: Record<number, { invested: string; current: string; qty: string }> = {};
    for (const i of invs) {
      const x = dataset.values.find((y) => y.snapshotId === snapshot.id && y.investmentId === i.id);
      const usdInv = i.currency === 'USD';
      v[i.id] = { invested: String((usdInv ? x?.investedNative : x?.invested) ?? ''), current: String((usdInv ? x?.currentNative : x?.current) ?? ''), qty: String(x?.quantity ?? '') };
    }
    setVals(v);
  }, [snapshot]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!snapshot) return;
    if (!isValidISODate(date)) return toast({ tone: 'error', title: 'Enter a valid date' });
    const bad = Object.values(vals).some((v) => [v.invested, v.current, v.qty].some((s) => s.trim() && parseNumberInput(s) === null));
    if (bad) return toast({ tone: 'error', title: 'Some values are not numbers' });
    setBusy(true);
    try {
      const notes = new Map(dataset.values.filter((v) => v.snapshotId === snapshot.id).map((v) => [v.investmentId, v.note]));
      const rows = invs
        .map((i) => {
          const v = vals[i.id];
          if (!v || (!v.invested.trim() && !v.current.trim() && !v.qty.trim())) return null;
          const n = (s: string) => parseNumberInput(s);
          const note = notes.get(i.id)?.replace(/^review:/i, 'reviewed:') ?? null;
          return i.currency === 'USD'
            ? { investmentId: i.id, invested: null, current: null, investedNative: n(v.invested), currentNative: n(v.current), quantity: null, note }
            : { investmentId: i.id, invested: n(v.invested), current: n(v.current), quantity: i.unitType === 'currency' ? null : n(v.qty), note };
        })
        .filter((r): r is NonNullable<typeof r> => !!r);
      await mutate('before-correct-snapshot', (p) => correctSnapshot(p.db, snapshot.id, { date, usdInr: parseNumberInput(usd), goldPerGram: parseNumberInput(gold), notes: snapshot.notes, rows }));
      toast({ tone: 'success', title: `Snapshot ${formatDate(date)} corrected`, detail: 'A backup of the previous figures was saved first.' });
      onClose();
    } catch (e) {
      toast({ tone: 'error', title: 'Could not save correction', detail: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDialog
      open={!!snapshot}
      onOpenChange={(o) => !o && onClose()}
      title={`Correct snapshot · ${snapshot ? formatDate(snapshot.date) : ''}`}
      description="Use this to fix recording mistakes in history. An automatic backup is taken before anything changes."
      width={720}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save correction'}</Button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Field label="Valuation date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="USD → INR rate"><Input value={usd} onChange={(e) => setUsd(e.target.value)} placeholder="unknown" className="num text-right" /></Field>
        <Field label="Gold ₹ / gram"><Input value={gold} onChange={(e) => setGold(e.target.value)} placeholder="unknown" className="num text-right" /></Field>
      </div>
      <div className="overflow-hidden rounded-xl border border-line/70">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-bg3 text-[11.5px] text-ink2">
              <th className="h-8 px-3 text-left font-medium">Investment</th>
              <th className="px-2 text-right font-medium">Quantity</th>
              <th className="px-2 text-right font-medium">Invested</th>
              <th className="px-2 text-right font-medium">Current value</th>
            </tr>
          </thead>
          <tbody>
            {invs.map((i) => (
              <tr key={i.id} className="border-t border-line/60">
                <td className="px-3 py-1.5 font-medium">{i.name} {i.currency === 'USD' && <Badge tone="accent">USD</Badge>}</td>
                <td className="px-2 py-1.5">{i.unitType !== 'currency' ? <Input value={vals[i.id]?.qty ?? ''} onChange={(e) => setVals({ ...vals, [i.id]: { ...vals[i.id], qty: e.target.value } })} className="num h-8 text-right" placeholder="g" /> : <span className="block text-right text-ink3">·</span>}</td>
                <td className="px-2 py-1.5"><Input value={vals[i.id]?.invested ?? ''} onChange={(e) => setVals({ ...vals, [i.id]: { ...vals[i.id], invested: e.target.value } })} className="num h-8 text-right" /></td>
                <td className="px-2 py-1.5"><Input value={vals[i.id]?.current ?? ''} onChange={(e) => setVals({ ...vals, [i.id]: { ...vals[i.id], current: e.target.value } })} className="num h-8 text-right" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GlassDialog>
  );
}

/** Classic spreadsheet layout: each date shows Invested | Current Value. */
function SheetView({ m }: { m: Model }) {
  const [order, setOrder] = useState<'old' | 'new'>('old');
  const snaps = order === 'old' ? m.snapshots : [...m.snapshots].reverse();
  const totalsById = new Map(m.totals.map((t) => [t.snapshot.id, t]));
  const assets = m.assets.filter((a) => a.points.length);
  const cell = (a: (typeof assets)[number], snapId: number, which: 'invested' | 'current') => {
    const p = a.points.find((x) => x.snapshotId === snapId);
    if (!p) return <span className="text-ink3/50"> </span>;
    if (a.investment.currency === 'USD' && p.raw.invested === null && p.raw.current === null) {
      const v = which === 'invested' ? p.investedNative : p.currentNative;
      return v === null ? <span className="text-warn">—</span> : <span className="text-ink2">{formatUSD(v)}</span>;
    }
    if (a.investment.unitType === 'grams' && (which === 'invested' ? p.raw.invested : p.raw.current) === null) return <span className="text-ink2">{formatGrams(p.quantity)}</span>;
    const v = which === 'invested' ? p.raw.invested : p.raw.current;
    return v === null ? <span className="font-medium text-warn">missing</span> : formatIndianNumber(v, Number.isInteger(v) ? 0 : 2);
  };
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[13px] text-ink2">Exactly as recorded. USD and gram holdings are shown in their own units.</p>
        <Segmented size="sm" value={order} onChange={setOrder} options={[{ value: 'old', label: 'Oldest first' }, { value: 'new', label: 'Newest first' }]} />
      </div>
      <Card className="overflow-hidden">
        <div className="thin-scroll max-h-[calc(100vh-var(--nav-h)-300px)] overflow-auto">
          <table className="border-separate border-spacing-0 text-[12.5px]">
            <thead className="sticky top-0 z-10">
              <tr>
                <th rowSpan={2} className="sticky left-0 z-20 min-w-[170px] border-b border-r border-line bg-solid px-4 text-left text-[12px] font-medium text-ink2">Investment</th>
                {snaps.map((s) => (
                  <th key={s.id} colSpan={2} className="whitespace-nowrap border-b border-r border-line/70 bg-solid px-3 py-2 text-center text-[12px] font-semibold text-ink">{formatDate(s.date)}</th>
                ))}
              </tr>
              <tr>
                {snaps.map((s) => (
                  <th key={s.id} colSpan={2} className="border-b border-r border-line/70 bg-solid p-0">
                    <div className="grid grid-cols-2 text-[11px] font-medium text-ink2">
                      <span className="px-3 py-1.5 text-right">Invested</span>
                      <span className="border-l border-line/50 px-3 py-1.5 text-right">Current Value</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.investment.id} className="hover:[&>td]:bg-solid">
                  <td className="sticky left-0 z-[5] whitespace-nowrap border-b border-r border-line/70 bg-solid px-4 py-2 font-medium">
                    <span className="flex items-center gap-2"><Dot color={a.category?.color ?? '#8E8E93'} className="h-2 w-2" />{a.investment.name}</span>
                  </td>
                  {snaps.map((s) => (
                    <SheetPair key={s.id} left={cell(a, s.id, 'invested')} right={cell(a, s.id, 'current')} />
                  ))}
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="sticky left-0 z-[5] border-b border-r border-t-2 border-line border-t-ink/20 bg-solid px-4 py-2">Total</td>
                {snaps.map((s) => {
                  const t = totalsById.get(s.id)!;
                  return <SheetPair key={s.id} total left={formatIndianNumber(t.invested)} right={formatIndianNumber(t.current)} />;
                })}
              </tr>
              <tr>
                <td className="sticky left-0 z-[5] border-b border-r border-line/70 bg-solid px-4 py-2 text-ink2">Profit</td>
                {snaps.map((s) => {
                  const t = totalsById.get(s.id)!;
                  return <SheetPair key={s.id} left="" right={<Delta value={t.profit}>{formatIndianNumber(t.profit)}</Delta>} />;
                })}
              </tr>
              <tr>
                <td className="sticky left-0 z-[5] border-b border-r border-line/70 bg-solid px-4 py-2 text-ink2">Percentage</td>
                {snaps.map((s) => {
                  const t = totalsById.get(s.id)!;
                  return <SheetPair key={s.id} left="" right={<Delta value={t.absReturn}>{formatPct(t.absReturn)}</Delta>} />;
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-[12px] text-ink3">Totals include holdings with both an INR invested amount and an INR current value.</p>
    </>
  );
}

function SheetPair({ left, right, total }: { left: React.ReactNode; right: React.ReactNode; total?: boolean }) {
  return (
    <>
      <td className={cn('num whitespace-nowrap border-b border-line/60 px-3 py-2 text-right', total && 'border-t-2 border-t-ink/20 bg-bg3')}>{left}</td>
      <td className={cn('num whitespace-nowrap border-b border-l border-r border-line/60 border-l-line/40 border-r-line/70 px-3 py-2 text-right', total && 'border-t-2 border-t-ink/20 bg-bg3')}>{right}</td>
    </>
  );
}

function CompareDates({ m }: { m: Model }) {
  const dates = m.snapshots.map((s) => s.date);
  const [picked, setPicked] = useState<string[]>(() => dates.slice(-2));
  const sortedPicked = [...picked].sort();
  const snaps = sortedPicked.map((d) => m.snapshots.find((s) => s.date === d)!).filter(Boolean);
  const two = snaps.length === 2;
  const totals = snaps.map((s) => m.totals.find((t) => t.snapshot.id === s.id)!);
  const rows = useMemo(
    () =>
      m.assets
        .filter((a) => a.points.some((p) => snaps.some((s) => s.id === p.snapshotId)))
        .map((a) => ({ a, pts: snaps.map((s) => a.points.find((p) => p.snapshotId === s.id) ?? null) })),
    [m.assets, sortedPicked.join()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const toggle = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d].slice(-6)));

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="mb-3 text-[13px] text-ink2">Choose two dates for a detailed comparison, or up to six to see the trend.</div>
        <div className="flex flex-wrap gap-2">
          {dates.map((d) => (
            <button key={d} onClick={() => toggle(d)} className={cn('num h-8 rounded-full px-3 text-[12.5px] font-medium transition-colors', picked.includes(d) ? 'lg-btn lg-tint [--tint:#0066d6]' : 'lg-btn text-ink2 hover:text-ink')}>
              {formatDate(d)}
            </button>
          ))}
        </div>
      </Card>
      {snaps.length < 2 ? (
        <Notice>Select at least two dates.</Notice>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <CompareStat label="Invested" a={totals[0].invested} b={totals[totals.length - 1].invested} />
            <CompareStat label="Current value" a={totals[0].current} b={totals[totals.length - 1].current} />
            <CompareStat label="Profit" a={totals[0].profit} b={totals[totals.length - 1].profit} />
            <Card className="p-5">
              <div className="text-[12.5px] font-medium text-ink2">Absolute return</div>
              <div className="num mt-1 text-[20px] font-semibold">{formatPct(totals[0].absReturn)} → {formatPct(totals[totals.length - 1].absReturn)}</div>
              <div className="mt-1 text-[12.5px]"><Delta value={(totals[totals.length - 1].absReturn ?? 0) - (totals[0].absReturn ?? 0)}>{formatPct((totals[totals.length - 1].absReturn ?? 0) - (totals[0].absReturn ?? 0), { sign: true })} pts</Delta></div>
            </Card>
          </div>
          <Card className="overflow-hidden">
            <div className="thin-scroll overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
                    <th className="h-10 px-4 text-left font-medium">Investment</th>
                    {two ? (
                      <>
                        <th className="px-3 text-right font-medium">Invested {formatDate(snaps[0].date, 'short')}</th>
                        <th className="px-3 text-right font-medium">Invested {formatDate(snaps[1].date, 'short')}</th>
                        <th className="px-3 text-right font-medium">Contribution</th>
                        <th className="px-3 text-right font-medium">Value {formatDate(snaps[0].date, 'short')}</th>
                        <th className="px-3 text-right font-medium">Value {formatDate(snaps[1].date, 'short')}</th>
                        <th className="px-3 text-right font-medium">Change in value</th>
                        <th className="px-4 text-right font-medium">Market gain</th>
                      </>
                    ) : (
                      snaps.map((s) => <th key={s.id} className="px-3 text-right font-medium">{formatDate(s.date)}</th>)
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ a, pts }) => {
                    const [p0, p1] = [pts[0], pts[pts.length - 1]];
                    const ok = p0?.complete && p1?.complete;
                    const dInv = ok ? p1!.invested! - p0!.invested! : null;
                    const dCur = ok ? p1!.current! - p0!.current! : null;
                    return (
                      <tr key={a.investment.id} className="border-b border-line/60">
                        <td className="h-11 px-4 font-medium"><span className="flex items-center gap-2"><Dot color={a.category?.color ?? '#8E8E93'} className="h-2 w-2" />{a.investment.name}</span></td>
                        {two ? (
                          <>
                            <td className="num px-3 text-right text-ink2">{formatINR(p0?.invested ?? null)}</td>
                            <td className="num px-3 text-right">{formatINR(p1?.invested ?? null)}</td>
                            <td className="num px-3 text-right">{dInv === null ? '—' : <Delta value={dInv}>{formatINR(dInv, { sign: true })}</Delta>}</td>
                            <td className="num px-3 text-right text-ink2">{formatINR(p0?.current ?? null)}</td>
                            <td className="num px-3 text-right font-medium">{formatINR(p1?.current ?? null)}</td>
                            <td className="num px-3 text-right">{dCur === null ? '—' : <Delta value={dCur}>{formatINR(dCur, { sign: true })}</Delta>}</td>
                            <td className="num px-4 text-right font-medium">{dCur === null || dInv === null ? '—' : <Delta value={dCur - dInv}>{formatINR(dCur - dInv, { sign: true })}</Delta>}</td>
                          </>
                        ) : (
                          pts.map((p, i) => <td key={i} className="num px-3 text-right">{p?.complete ? formatINR(p.current) : a.investment.currency === 'USD' && p ? <span className="text-ink2">{formatUSD(p.currentNative)}</span> : '—'}</td>)
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function CompareStat({ label, a, b }: { label: string; a: number; b: number }) {
  return (
    <Card className="p-5">
      <div className="text-[12.5px] font-medium text-ink2">{label}</div>
      <div className="num mt-1 text-[20px] font-semibold">{formatINR(b)}</div>
      <div className="mt-1 text-[12.5px] text-ink2">
        from {formatINR(a)} · <Delta value={b - a}>{formatINR(b - a, { sign: true })}</Delta>
      </div>
    </Card>
  );
}

function DataChecks({ m }: { m: Model }) {
  const warnings = m.flags.filter((f) => f.severity === 'warning');
  const infos = m.flags.filter((f) => f.severity === 'info');
  return (
    <div className="space-y-6">
      <Card className="p-6">
        <SectionTitle title="Needs attention" subtitle="Values that are missing or inconsistent. They are kept as recorded and left out of totals where incomplete." />
        {warnings.length === 0 ? (
          <div className="text-[13.5px] text-pos">No problems found.</div>
        ) : (
          <ul className="divide-y divide-line/70">
            {warnings.map((f, i) => (
              <li key={i} className="flex items-start gap-3 py-3 text-[13.5px]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                <span className="flex-1">{f.message}</span>
                {f.code === 'missing-fx' ? (
                  <button className="shrink-0 text-[13px] font-medium text-accent hover:underline" onClick={() => navigate('settings', 'rates')}>Add rates</button>
                ) : f.snapshotId ? (
                  <span className="shrink-0 text-[12px] text-ink3">Fix via Snapshots → Correct values</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {infos.length > 0 && (
        <Card className="p-6">
          <SectionTitle title="For your information" />
          <ul className="divide-y divide-line/70">
            {infos.map((f, i) => (
              <li key={i} className="flex items-start gap-3 py-3 text-[13.5px] text-ink2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                {f.message}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="p-6">
        <SectionTitle title="How special assets are treated" />
        <div className="grid gap-4 text-[13.5px] leading-relaxed text-ink2 md:grid-cols-2">
          <p><b className="text-ink">US Stocks (USD).</b> Stored in dollars exactly as recorded. They join INR totals only for snapshots with a USD→INR rate, which you enter yourself. Until then they are shown in dollars and left out of totals.</p>
          <p><b className="text-ink">Gold held in grams.</b> Stored as quantities. To include them, enter the INR cost and current INR value (or a gold price per gram for that date). Until then they are shown in grams and excluded from INR totals.</p>
          <p><b className="text-ink">NPS.</b> Included in totals. Where the recorded current value equals the invested amount, its return shows as 0% for that date. Enter statement values to track its real performance.</p>
          <p><b className="text-ink">FD, RD, PPF.</b> Treated as fixed-return holdings. Accrued interest appears only if you record it. finance_tracker flags any drop in their recorded value between snapshots, since that usually means a typing mistake.</p>
        </div>
      </Card>
    </div>
  );
}
