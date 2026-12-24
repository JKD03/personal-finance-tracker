import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { addTransaction, deleteTransaction } from '../lib/db/repo';
import type { SnapshotTotals } from '../lib/finance/portfolio';
import { formatDate, formatGrams, formatINR, formatPct, formatUSD, isValidISODate, parseNumberInput, todayISO } from '../lib/format';
import type { TxnType } from '../lib/types';
import { Badge, Button, Card, Delta, Empty, Field, Input, Notice, SectionTitle, Select } from '../components/ui/primitives';
import { Stat, XirrValue } from '../components/shared';
import { EChart } from '../components/charts/EChart';
import { growthOption } from '../components/charts/options';
import { AddInvestmentDialog } from '../components/AddInvestmentDialog';
import { cn } from '../components/ui/cn';

export default function InvestmentDetail({ id }: { id: number }) {
  const { model, dataset, mutate, toast } = useApp();
  const a = model.assetById.get(id);
  const [editOpen, setEditOpen] = useState(false);
  const [txn, setTxn] = useState({ date: todayISO(), type: 'invest' as TxnType, amount: '', note: '' });

  const pseudoTotals = useMemo<SnapshotTotals[]>(() => {
    if (!a) return [];
    const snaps = new Map(model.snapshots.map((s) => [s.id, s]));
    return a.points
      .filter((p) => p.complete)
      .map((p) => ({ snapshot: snaps.get(p.snapshotId)!, invested: p.invested!, current: p.current!, profit: p.current! - p.invested!, absReturn: p.invested! > 0 ? (p.current! - p.invested!) / p.invested! : null, includedIds: [], excluded: [], usdInvested: 0, usdCurrent: 0, grams: 0 }));
  }, [a, model.snapshots]);
  const chart = useMemo(() => growthOption(pseudoTotals), [pseudoTotals]);

  if (!a) return <Empty title="Investment not found" action={<Button onClick={() => navigate('portfolio')}>Back to portfolio</Button>} />;
  const inv = a.investment;
  const txns = dataset.transactions.filter((t) => t.investmentId === id);
  const flags = model.flags.filter((f) => f.investmentId === id);
  const usd = inv.currency === 'USD';
  const grams = inv.unitType === 'grams';
  const periodsById = new Map(a.periods.map((p) => [p.to, p]));

  const add = async () => {
    const amount = parseNumberInput(txn.amount);
    if (!isValidISODate(txn.date)) return toast({ tone: 'error', title: 'Enter a valid date' });
    if (!amount || amount <= 0) return toast({ tone: 'error', title: 'Enter an amount greater than zero' });
    try {
      await mutate(null, (p) => addTransaction(p.db, { investmentId: id, date: txn.date, type: txn.type, amount, note: txn.note || null }));
      setTxn((t) => ({ ...t, amount: '', note: '' }));
      toast({ tone: 'success', title: 'Transaction recorded' });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not add transaction', detail: errorMessage(e) });
    }
  };

  return (
    <div>
      <button onClick={() => navigate('portfolio')} className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-accent hover:underline">
        <ArrowLeft className="h-4 w-4" /> Portfolio
      </button>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 text-[13px] font-medium text-ink2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.category?.color }} />
            {a.category?.name}
            {usd && <Badge tone="accent">USD</Badge>}
            {grams && <Badge tone="warn">grams</Badge>}
            {inv.archived && <Badge>Archived</Badge>}
          </div>
          <h1 className="mt-1 text-[44px] font-semibold leading-[1.04] tracking-[-0.035em]">{inv.name}</h1>
          {inv.notes && <p className="mt-1 text-[14px] text-ink2">{inv.notes}</p>}
        </div>
        <Button onClick={() => setEditOpen(true)}>
          <Pencil className="h-4 w-4" /> Edit
        </Button>
      </div>

      <Card className="grid grid-cols-2 gap-6 p-6 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Invested" value={a.invested !== null ? formatINR(a.invested) : usd ? formatUSD(a.latest?.investedNative) : '—'} sub={a.latestComplete ? formatDate(a.latestComplete.date) : undefined} />
        <Stat label="Current value" value={a.current !== null ? formatINR(a.current) : usd ? formatUSD(a.latest?.currentNative) : grams ? formatGrams(a.latest?.quantity) : '—'} />
        <Stat label="Profit / loss" value={<Delta value={a.profit}>{formatINR(a.profit, { sign: true })}</Delta>} />
        <Stat label="Absolute return" value={<Delta value={a.absReturn}>{formatPct(a.absReturn, { sign: true })}</Delta>} />
        <Stat label="XIRR" value={<XirrValue x={a.xirr} compact />} sub={a.xirr.kind === 'unavailable' ? 'Unavailable' : a.xirr.kind === 'exact' ? 'Exact · ledger' : a.xirr.method === 'inception' ? 'Estimated · from start date' : 'Estimated · from snapshots'} />
        <Stat label="Time-weighted" value={<Delta value={a.twr}>{formatPct(a.twr, { sign: true })}</Delta>} sub="Since first snapshot" />
        <Stat label="Allocation" value={formatPct(a.allocation, { decimals: 1 })} sub="Of portfolio value" />
      </Card>

      {flags.length > 0 && (
        <div className="mt-4 space-y-2">
          {flags.map((f, i) => (
            <Notice key={i} tone={f.severity === 'warning' ? 'warn' : 'info'}>
              {f.message}
            </Notice>
          ))}
        </div>
      )}

      {pseudoTotals.length > 1 && (
        <Card className="mt-6 p-6">
          <SectionTitle title="Growth" subtitle="Invested amount and market value at each snapshot" />
          <EChart option={chart} height={300} />
        </Card>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card className="overflow-hidden">
          <div className="p-6 pb-3">
            <SectionTitle title="Valuation history" subtitle="Each snapshot, with market gain separated from contributions" className="mb-0" />
          </div>
          <div className="thin-scroll overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="border-y border-line bg-bg3 text-[12px] text-ink2">
                  <th className="h-9 px-5 text-left font-medium">Date</th>
                  {grams && <th className="px-3 text-right font-medium">Grams</th>}
                  <th className="px-3 text-right font-medium">Invested</th>
                  <th className="px-3 text-right font-medium">Current</th>
                  <th className="px-3 text-right font-medium">Profit</th>
                  <th className="px-3 text-right font-medium">Return</th>
                  <th className="px-3 text-right font-medium">Contribution</th>
                  <th className="px-5 text-right font-medium">Market gain</th>
                </tr>
              </thead>
              <tbody>
                {[...a.points].reverse().map((p) => {
                  const per = periodsById.get(p.date);
                  return (
                    <tr key={p.snapshotId} className="border-b border-line/60">
                      <td className="num h-10 px-5">{formatDate(p.date)}</td>
                      {grams && <td className="num px-3 text-right">{formatGrams(p.quantity)}</td>}
                      <td className="num px-3 text-right">{p.invested !== null ? formatINR(p.invested) : usd ? formatUSD(p.investedNative) : <span className="text-ink3">—</span>}</td>
                      <td className="num px-3 text-right font-medium">{p.current !== null ? formatINR(p.current) : usd ? formatUSD(p.currentNative) : <span className="text-ink3">—</span>}</td>
                      <td className="num px-3 text-right">{p.complete ? <Delta value={p.current! - p.invested!}>{formatINR(p.current! - p.invested!, { sign: true })}</Delta> : usd && p.investedNative !== null && p.currentNative !== null ? <Delta value={p.currentNative - p.investedNative}>{formatUSD(p.currentNative - p.investedNative, { sign: true })}</Delta> : <span className="text-ink3">—</span>}</td>
                      <td className="num px-3 text-right">{p.complete && p.invested! > 0 ? <Delta value={p.current! - p.invested!}>{formatPct((p.current! - p.invested!) / p.invested!)}</Delta> : usd && p.investedNative ? <Delta value={(p.currentNative ?? 0) - p.investedNative}>{formatPct(((p.currentNative ?? 0) - p.investedNative) / p.investedNative)}</Delta> : <span className="text-ink3">—</span>}</td>
                      <td className="num px-3 text-right text-ink2">{per ? formatINR(per.netFlow, { sign: true }) : ''}</td>
                      <td className="num px-5 text-right">{per ? <Delta value={per.gain}>{formatINR(per.gain, { sign: true })}</Delta> : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-6">
          <SectionTitle title="Transaction ledger" subtitle="Optional. Dated transactions make XIRR exact instead of estimated." />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={txn.date} onChange={(e) => setTxn({ ...txn, date: e.target.value })} />
            </Field>
            <Field label="Type">
              <Select value={txn.type} onChange={(e) => setTxn({ ...txn, type: e.target.value as TxnType })}>
                <option value="invest">Investment</option>
                <option value="withdraw">Withdrawal</option>
                <option value="income">Income / dividend paid out</option>
              </Select>
            </Field>
            <Field label="Amount (₹)">
              <Input value={txn.amount} onChange={(e) => setTxn({ ...txn, amount: e.target.value })} inputMode="decimal" placeholder="0" className="num text-right" onKeyDown={(e) => e.key === 'Enter' && add()} />
            </Field>
            <Field label="Note">
              <Input value={txn.note} onChange={(e) => setTxn({ ...txn, note: e.target.value })} placeholder="optional" />
            </Field>
          </div>
          <Button variant="primary" size="sm" className="mt-3" onClick={add}>
            <Plus className="h-4 w-4" /> Add transaction
          </Button>
          <div className="mt-5 divide-y divide-line/70">
            {txns.length === 0 && <div className="py-4 text-[13px] text-ink2">No transactions recorded. Snapshots alone are enough for routine tracking.</div>}
            {[...txns].reverse().map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className="num w-[96px] text-ink2">{formatDate(t.date)}</span>
                <span className={cn('flex-1', t.type === 'invest' ? 'text-ink' : 'text-pos')}>{t.type === 'invest' ? 'Investment' : t.type === 'withdraw' ? 'Withdrawal' : 'Income'}{t.note ? <span className="text-ink3"> · {t.note}</span> : null}</span>
                <span className="num font-medium">{formatINR(t.amount)}</span>
                <button
                  aria-label="Delete transaction"
                  className="rounded-full p-1.5 text-ink3 hover:bg-neg/10 hover:text-neg"
                  onClick={async () => {
                    try {
                      await mutate('before-delete-transaction', (p) => deleteTransaction(p.db, t.id));
                    } catch (e) {
                      toast({ tone: 'error', title: 'Could not delete', detail: errorMessage(e) });
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          {a.xirr.method === 'ledger' && a.xirr.reason && <Notice tone="warn" className="mt-3">{a.xirr.reason}</Notice>}
        </Card>
      </div>
      <AddInvestmentDialog open={editOpen} onOpenChange={setEditOpen} editing={inv} />
    </div>
  );
}
