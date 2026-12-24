import { motion } from 'framer-motion';
import { BarChart3, CalendarRange, FileText, FolderOpen, History as HistoryIcon, Layers, PieChart, Receipt, Table2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { buildHistoryWorkbook, buildReport, REPORTS, reportToCsv, reportToPdf, reportToXlsx, type ReportId } from '../lib/export/xlsx';
import { formatDate } from '../lib/format';
import { Card, PageHeader, Button } from '../components/ui/primitives';
import { cn } from '../components/ui/cn';

const ICONS: Record<ReportId, typeof FileText> = { summary: Layers, performance: BarChart3, monthly: CalendarRange, annual: Table2, history: HistoryIcon, ledger: Receipt, allocation: PieChart };

export default function Reports() {
  const { model, dataset, platform, toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [lastPath, setLastPath] = useState<string | null>(null);

  const run = async (id: ReportId, fmt: 'xlsx' | 'csv' | 'pdf') => {
    if (!platform) return;
    setBusy(`${id}-${fmt}`);
    try {
      const r = buildReport(id, model, dataset);
      const stamp = model.latest?.date ?? new Date().toISOString().slice(0, 10);
      const base = `${r.title.replace(/[^\w]+/g, '_')}_${stamp}`;
      let bytes: Uint8Array;
      if (fmt === 'xlsx') {
        const wb = id === 'history' ? await buildHistoryWorkbook(model) : await reportToXlsx(r);
        bytes = new Uint8Array(await wb.xlsx.writeBuffer());
      } else if (fmt === 'csv') {
        bytes = new TextEncoder().encode(reportToCsv(r));
      } else {
        bytes = await reportToPdf(r);
      }
      const path = await platform.saveExport(`${base}.${fmt}`, bytes);
      setLastPath(path);
      toast({ tone: 'success', title: `${r.title} exported`, detail: path ?? `${base}.${fmt} downloaded` });
    } catch (e) {
      toast({ tone: 'error', title: 'Export failed', detail: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Export your figures"
        subtitle={`Clean Excel workbooks with proper number formats, plain CSV, or print-ready PDF. Figures as of ${formatDate(model.latest?.date)}.`}
        right={
          platform?.kind === 'desktop' && (
            <Button onClick={async () => { const info = await platform.info(); platform.reveal(lastPath ?? info.exportsDir).catch((e) => toast({ tone: 'error', title: 'Could not open folder', detail: errorMessage(e) })); }}>
              <FolderOpen className="h-4 w-4" /> Open exports folder
            </Button>
          )
        }
      />
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {REPORTS.map((r, i) => {
          const Icon = ICONS[r.id];
          return (
            <motion.div key={r.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, type: 'spring', stiffness: 300, damping: 30 }}>
              <Card data-tilt className="flex h-full flex-col p-6">
                <div className="flex items-start gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl lg-btn text-accent">
                    <Icon className="h-5 w-5" strokeWidth={1.8} />
                  </div>
                  <div>
                    <div className="text-[16px] font-semibold tracking-[-0.01em]">{r.title}</div>
                    <div className="mt-1 text-[13px] leading-snug text-ink2">{r.description}</div>
                  </div>
                </div>
                <div className="mt-auto flex gap-2 pt-5">
                  {(['xlsx', 'csv', 'pdf'] as const).map((f) => (
                    <button key={f} disabled={!!busy} onClick={() => run(r.id, f)} className={cn('h-8 flex-1 rounded-full text-[12.5px] font-semibold uppercase tracking-wide transition-colors disabled:opacity-50', 'lit lg-btn active:scale-95', f === 'xlsx' ? 'lg-tint [--tint:#0066d6]' : 'text-ink')}>
                      {busy === `${r.id}-${f}` ? '…' : f}
                    </button>
                  ))}
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>
      <p className="mt-6 text-[12px] text-ink3">Exports are saved to your finance_tracker exports folder on this computer. Nothing is uploaded anywhere. PDF files show amounts as “Rs” because the built-in PDF fonts have no ₹ symbol.</p>
    </div>
  );
}
