import { CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { parseTrackerWorkbook, type TrackerParseResult } from '../lib/import/tracker';
import { applyTrackerImport } from '../lib/import/applyImport';
import { formatDate, formatINR } from '../lib/format';
import { GlassDialog } from './ui/dialog';
import { Badge, Button } from './ui/primitives';
import { cn } from './ui/cn';

/** File picker + preview for importing a multi-date tracker workbook (e.g. tracker.xlsx). */
export function useTrackerImport(onDone?: () => void) {
  const { dataset, mutate, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<(TrackerParseResult & { fileName: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  const open = () => fileRef.current?.click();
  const onFile = async (f: File) => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
      const parsed = parseTrackerWorkbook(wb);
      if (!parsed.snapshots.length) {
        toast({ tone: 'error', title: 'No dated snapshots found', detail: 'Expected a row of dates above “Invested | Amount” (or “Invested | Current Value”) column pairs, with investment names on the left.' });
        return;
      }
      setPlan({ ...parsed, fileName: f.name });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not read that workbook', detail: errorMessage(e) });
    }
  };

  const existing = new Set(dataset.snapshots.map((s) => s.date));
  const existingInv = new Set(dataset.investments.map((i) => i.name.toLowerCase()));

  const run = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const out = await mutate('before-excel-import', (p) => applyTrackerImport(p.db, plan));
      toast({ tone: 'success', title: `Imported ${out.createdSnapshots.length} snapshot${out.createdSnapshots.length === 1 ? '' : 's'}`, detail: [out.createdInvestments.length ? `${out.createdInvestments.length} investments created` : '', out.skippedSnapshots.length ? `${out.skippedSnapshots.length} existing dates left untouched` : ''].filter(Boolean).join(' · ') || undefined });
      setPlan(null);
      onDone?.();
    } catch (e) {
      toast({ tone: 'error', title: 'Import failed — nothing was changed', detail: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const element = (
    <>
      <input ref={fileRef} type="file" accept=".xlsx,.xlsm" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <GlassDialog
        open={!!plan}
        onOpenChange={(o) => !o && setPlan(null)}
        title="Import valuation history"
        description={plan ? `${plan.fileName} · ${plan.snapshots.length} dated snapshots found` : undefined}
        width={680}
        footer={
          <>
            <Button onClick={() => setPlan(null)}>Cancel</Button>
            <Button variant="primary" onClick={run} disabled={busy || !plan || plan.snapshots.every((s) => existing.has(s.date))}>
              {busy ? 'Importing…' : `Import ${plan ? plan.snapshots.filter((s) => !existing.has(s.date)).length : 0} snapshots`}
            </Button>
          </>
        }
      >
        {plan && (
          <div className="space-y-5 pb-2 text-[13px]">
            <section>
              <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink3">Snapshots</h3>
              <div className="overflow-hidden rounded-xl border border-line/70">
                <table className="w-full">
                  <thead>
                    <tr className="bg-bg3 text-[11.5px] text-ink2">
                      <th className="h-8 px-3 text-left font-medium">Date</th>
                      <th className="px-3 text-right font-medium">Sheet total (inv / cur)</th>
                      <th className="px-3 text-right font-medium">finance_tracker INR total</th>
                      <th className="px-3 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.snapshots.map((s) => {
                      const rec = plan.reconciliation.find((r) => r.date === s.date);
                      return (
                        <tr key={s.date} className="border-t border-line/60">
                          <td className="num h-9 px-3">{formatDate(s.date)}</td>
                          <td className="num px-3 text-right text-ink2">{rec ? `${formatINR(rec.sheetInvested)} / ${formatINR(rec.sheetCurrent)}` : '—'}</td>
                          <td className="num px-3 text-right">
                            {rec ? (
                              <span className={cn('inline-flex items-center gap-1', rec.matches ? 'text-pos' : 'text-warn')}>
                                {rec.matches ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                                {formatINR(rec.computedInvested)} / {formatINR(rec.computedCurrent)}
                              </span>
                            ) : '—'}
                          </td>
                          <td className="px-3 text-right">{existing.has(s.date) ? <Badge>Exists · skipped</Badge> : <Badge tone="accent">New</Badge>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
            <section>
              <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink3">Investments</h3>
              <div className="flex flex-wrap gap-1.5">
                {plan.investments.map((i) => (
                  <span key={i.name} className="inline-flex items-center gap-1.5 rounded-full bg-bg2 px-2.5 py-1 text-[12px]">
                    {i.name}
                    <span className="text-ink3">· {i.categoryName}{i.currency === 'USD' ? ' · USD' : ''}{i.unitType === 'grams' ? ' · grams' : ''}</span>
                    {!existingInv.has(i.name.toLowerCase()) && <span className="text-accent">new</span>}
                  </span>
                ))}
              </div>
            </section>
            <section>
              <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink3">Reconciliation & data checks</h3>
              <ul className="space-y-1.5 text-ink2">
                <li>• USD holdings are kept in dollars and gram holdings in grams. They are not added to INR totals until you record a USD→INR rate or an INR valuation — no rates are invented.</li>
                <li>• Totals include only rows with both an invested amount and a current value.</li>
                {plan.reconciliation.filter((r) => !r.matches).map((r) => (
                  <li key={r.date} className="text-ink">
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-warn" />
                    <b>{formatDate(r.date)}:</b> {r.explanation.filter((e) => !/USD|grams/.test(e)).join(' ')}
                  </li>
                ))}
                {plan.snapshots.flatMap((s) => s.rows.filter((r) => r.note?.startsWith('review:')).map((r) => (
                  <li key={s.date + r.name} className="text-ink">
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-warn" />
                    <b>{formatDate(s.date)} · {r.name}:</b> {r.note!.replace(/^review:\s*/, '')}
                  </li>
                )))}
                {plan.issues.map((i) => <li key={i}>• {i}</li>)}
              </ul>
              <p className="mt-2 text-[12px] text-ink3">Flagged values are imported exactly as recorded and listed under History → Data checks for you to correct.</p>
            </section>
          </div>
        )}
      </GlassDialog>
    </>
  );
  return { open, element };
}

export function ImportHistoryButton({ variant = 'secondary' }: { variant?: 'primary' | 'secondary' }) {
  const { open, element } = useTrackerImport();
  return (
    <>
      <Button variant={variant} onClick={open}>
        <FileSpreadsheet className="h-4 w-4" /> Import history from Excel
      </Button>
      {element}
    </>
  );
}
