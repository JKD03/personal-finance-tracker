// Excel / CSV / PDF report generation.
import type ExcelJS from 'exceljs';
import type { Model } from '../finance/portfolio';
import type { Dataset } from '../types';
import { formatDate, formatGrams, formatIndianNumber, formatMonth, formatPct, formatUSD } from '../format';

export type ColType = 'inr' | 'pct' | 'date' | 'text' | 'usd' | 'grams' | 'num' | 'rate';
export interface Column {
  header: string;
  key: string;
  type: ColType;
  width?: number;
}
export interface Sheet {
  name: string;
  title?: string;
  columns: Column[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
  notes?: string[];
}
export interface Report {
  id: ReportId;
  title: string;
  sheets: Sheet[];
}
export type ReportId = 'summary' | 'performance' | 'monthly' | 'annual' | 'history' | 'ledger' | 'allocation';

export const REPORTS: { id: ReportId; title: string; description: string }[] = [
  { id: 'summary', title: 'Portfolio summary', description: 'Headline figures and every holding at the latest valuation.' },
  { id: 'performance', title: 'Investment-wise performance', description: 'Invested, current value, profit, absolute return and XIRR per holding.' },
  { id: 'monthly', title: 'Monthly report', description: 'Market gain, time-weighted return, contributions and withdrawals by month.' },
  { id: 'annual', title: 'Annual report', description: 'The same figures aggregated by calendar year.' },
  { id: 'history', title: 'Complete valuation history', description: 'Every snapshot in an Invested | Current Value layout.' },
  { id: 'ledger', title: 'Transaction ledger', description: 'All dated transactions recorded in the optional ledger.' },
  { id: 'allocation', title: 'Asset allocation', description: 'Category split by invested amount and by current value.' },
];

const xirrLabel = (k: string) => (k === 'exact' ? 'Exact' : k === 'estimated' ? 'Estimated' : 'Unavailable');

export function buildReport(id: ReportId, m: Model, ds: Dataset): Report {
  const lt = m.latestTotals;
  const asOf = m.latest ? formatDate(m.latest.date) : '—';
  const holdingRows = m.assets
    .filter((a) => a.points.length)
    .map((a) => ({
      name: a.investment.name,
      category: a.category?.name ?? '',
      currency: a.investment.currency === 'USD' ? 'USD' : a.investment.unitType === 'grams' ? 'grams' : 'INR',
      invested: a.invested,
      current: a.current,
      profit: a.profit,
      absReturn: a.absReturn,
      xirr: a.xirr.rate,
      xirrKind: xirrLabel(a.xirr.kind),
      allocation: a.allocation,
      usdCurrent: a.latest?.currentNative ?? null,
      grams: a.latest?.quantity ?? null,
      date: a.latest?.date ?? a.latestComplete?.date ?? null,
      status: a.investment.archived ? 'Archived' : 'Active',
    }));

  switch (id) {
    case 'summary':
    case 'performance': {
      const summary: Sheet = {
        name: 'Summary',
        title: `finance_tracker — Portfolio summary as of ${asOf}`,
        columns: [
          { header: 'Measure', key: 'k', type: 'text', width: 34 },
          { header: 'Value', key: 'v', type: 'text', width: 26 },
        ],
        rows: [
          { k: 'Valuation date', v: asOf },
          { k: 'Current portfolio value (INR holdings)', v: lt ? '₹' + formatIndianNumber(lt.current) : '—' },
          { k: 'Total invested', v: lt ? '₹' + formatIndianNumber(lt.invested) : '—' },
          { k: 'Net profit', v: lt ? '₹' + formatIndianNumber(lt.profit) : '—' },
          { k: 'Absolute return', v: formatPct(lt?.absReturn) },
          { k: `Portfolio XIRR (${xirrLabel(m.xirr.kind).toLowerCase()})`, v: formatPct(m.xirr.rate) },
          { k: 'Time-weighted return (cumulative)', v: formatPct(m.twr.cumulative) },
          { k: 'USD holdings (not converted)', v: lt && lt.usdCurrent ? formatUSD(lt.usdCurrent) : '—' },
          { k: 'Gold held (grams)', v: lt && lt.grams ? formatGrams(lt.grams) : '—' },
        ],
        notes: [
          'Totals include only holdings with both an INR invested amount and an INR current value on the valuation date.',
          m.xirr.reason ?? '',
        ].filter(Boolean),
      };
      const perf: Sheet = {
        name: 'Holdings',
        title: `Investment-wise performance — ${asOf}`,
        columns: [
          { header: 'Investment', key: 'name', type: 'text', width: 22 },
          { header: 'Category', key: 'category', type: 'text', width: 18 },
          { header: 'Unit', key: 'currency', type: 'text', width: 8 },
          { header: 'Invested', key: 'invested', type: 'inr', width: 14 },
          { header: 'Current value', key: 'current', type: 'inr', width: 14 },
          { header: 'Profit / loss', key: 'profit', type: 'inr', width: 14 },
          { header: 'Absolute return', key: 'absReturn', type: 'pct', width: 12 },
          { header: 'XIRR', key: 'xirr', type: 'pct', width: 10 },
          { header: 'XIRR basis', key: 'xirrKind', type: 'text', width: 12 },
          { header: 'Allocation', key: 'allocation', type: 'pct', width: 10 },
          { header: 'USD value', key: 'usdCurrent', type: 'usd', width: 11 },
          { header: 'Grams', key: 'grams', type: 'grams', width: 9 },
          { header: 'Latest valuation', key: 'date', type: 'date', width: 14 },
        ],
        rows: holdingRows,
        totals: lt ? { name: 'Total', invested: lt.invested, current: lt.current, profit: lt.profit, absReturn: lt.absReturn, allocation: 1 } : undefined,
      };
      return { id, title: id === 'summary' ? 'Portfolio summary' : 'Investment-wise performance', sheets: id === 'summary' ? [summary, perf] : [perf, summary] };
    }
    case 'monthly':
      return {
        id,
        title: 'Monthly report',
        sheets: [
          {
            name: 'Monthly',
            title: 'Monthly performance (each snapshot period is attributed to the month it ends in)',
            columns: [
              { header: 'Month', key: 'month', type: 'text', width: 16 },
              { header: 'Market gain', key: 'gain', type: 'inr', width: 14 },
              { header: 'Time-weighted return', key: 'ret', type: 'pct', width: 14 },
              { header: 'New investments', key: 'contributions', type: 'inr', width: 15 },
              { header: 'Withdrawals', key: 'withdrawals', type: 'inr', width: 13 },
              { header: 'Value at month end', key: 'endValue', type: 'inr', width: 16 },
            ],
            rows: m.months.map((x) => ({ ...x, month: formatMonth(x.month) })),
          },
          {
            name: 'Periods',
            title: 'Snapshot-to-snapshot periods',
            columns: [
              { header: 'From', key: 'from', type: 'date', width: 13 },
              { header: 'To', key: 'to', type: 'date', width: 13 },
              { header: 'Days', key: 'days', type: 'num', width: 7 },
              { header: 'Start value', key: 'startValue', type: 'inr', width: 14 },
              { header: 'End value', key: 'endValue', type: 'inr', width: 14 },
              { header: 'Net contributions', key: 'netFlow', type: 'inr', width: 15 },
              { header: 'Market gain', key: 'gain', type: 'inr', width: 13 },
              { header: 'Return', key: 'ret', type: 'pct', width: 10 },
            ],
            rows: m.periods as unknown as Record<string, unknown>[],
            notes: ['Contributions are inferred from changes in invested amount and assumed to occur mid-period unless dated ledger transactions exist.'],
          },
        ],
      };
    case 'annual': {
      const years = new Map<string, { gain: number; rets: number[]; contributions: number; withdrawals: number; endValue: number }>();
      for (const p of m.periods) {
        const y = p.to.slice(0, 4);
        const e = years.get(y) ?? { gain: 0, rets: [], contributions: 0, withdrawals: 0, endValue: 0 };
        e.gain += p.gain;
        if (p.ret !== null) e.rets.push(p.ret);
        e.contributions += p.contributions;
        e.withdrawals += p.withdrawals;
        e.endValue = p.endValue;
        years.set(y, e);
      }
      const yearEndTotals = new Map<string, { invested: number; current: number }>();
      for (const t of m.totals) yearEndTotals.set(t.snapshot.date.slice(0, 4), { invested: t.invested, current: t.current });
      return {
        id,
        title: 'Annual report',
        sheets: [
          {
            name: 'Annual',
            title: 'Annual performance',
            columns: [
              { header: 'Year', key: 'year', type: 'text', width: 8 },
              { header: 'Market gain', key: 'gain', type: 'inr', width: 14 },
              { header: 'Time-weighted return', key: 'ret', type: 'pct', width: 14 },
              { header: 'New investments', key: 'contributions', type: 'inr', width: 15 },
              { header: 'Withdrawals', key: 'withdrawals', type: 'inr', width: 13 },
              { header: 'Invested at last snapshot', key: 'invested', type: 'inr', width: 18 },
              { header: 'Value at last snapshot', key: 'current', type: 'inr', width: 18 },
            ],
            rows: [...years.entries()].map(([year, e]) => ({
              year,
              gain: e.gain,
              ret: e.rets.length ? e.rets.reduce((a, r) => a * (1 + r), 1) - 1 : null,
              contributions: e.contributions,
              withdrawals: e.withdrawals,
              invested: yearEndTotals.get(year)?.invested ?? null,
              current: yearEndTotals.get(year)?.current ?? null,
            })),
          },
        ],
      };
    }
    case 'history': {
      const cols: Column[] = [{ header: 'Investment', key: 'name', type: 'text', width: 20 }];
      for (const s of m.snapshots) {
        cols.push({ header: `${formatDate(s.date)} Invested`, key: `i_${s.id}`, type: 'text', width: 13 });
        cols.push({ header: `${formatDate(s.date)} Current`, key: `c_${s.id}`, type: 'text', width: 13 });
      }
      const rows = m.assets
        .filter((a) => a.points.length)
        .map((a) => {
          const r: Record<string, unknown> = { name: a.investment.name };
          for (const p of a.points) {
            const [iv, cv] = cellPair(a.investment.currency, a.investment.unitType, p.raw);
            r[`i_${p.snapshotId}`] = iv;
            r[`c_${p.snapshotId}`] = cv;
          }
          return r;
        });
      const totals: Record<string, unknown> = { name: 'Total (INR holdings)' };
      for (const t of m.totals) {
        totals[`i_${t.snapshot.id}`] = t.invested;
        totals[`c_${t.snapshot.id}`] = t.current;
      }
      return { id, title: 'Complete valuation history', sheets: [{ name: 'Valuation History', columns: cols, rows, totals }] };
    }
    case 'ledger': {
      const nameById = new Map(ds.investments.map((i) => [i.id, i.name]));
      return {
        id,
        title: 'Transaction ledger',
        sheets: [
          {
            name: 'Ledger',
            title: 'Transaction ledger',
            columns: [
              { header: 'Date', key: 'date', type: 'date', width: 13 },
              { header: 'Investment', key: 'name', type: 'text', width: 22 },
              { header: 'Type', key: 'type', type: 'text', width: 11 },
              { header: 'Amount', key: 'amount', type: 'inr', width: 14 },
              { header: 'Note', key: 'note', type: 'text', width: 30 },
            ],
            rows: ds.transactions.map((t) => ({ date: t.date, name: nameById.get(t.investmentId) ?? '', type: t.type === 'invest' ? 'Investment' : t.type === 'withdraw' ? 'Withdrawal' : 'Income', amount: t.amount, note: t.note ?? '' })),
            notes: ds.transactions.length ? [] : ['No transactions have been recorded. The ledger is optional — snapshots alone drive all reports.'],
          },
        ],
      };
    }
    case 'allocation':
      return {
        id,
        title: 'Asset allocation',
        sheets: [
          {
            name: 'Allocation',
            title: `Asset allocation — ${asOf}`,
            columns: [
              { header: 'Category', key: 'label', type: 'text', width: 20 },
              { header: 'Invested', key: 'invested', type: 'inr', width: 14 },
              { header: 'Share of invested', key: 'investedShare', type: 'pct', width: 14 },
              { header: 'Current value', key: 'current', type: 'inr', width: 14 },
              { header: 'Share of value', key: 'currentShare', type: 'pct', width: 14 },
            ],
            rows: m.allocationByCategory as unknown as Record<string, unknown>[],
            totals: lt ? { label: 'Total', invested: lt.invested, investedShare: 1, current: lt.current, currentShare: 1 } : undefined,
            notes: lt && (lt.usdCurrent || lt.grams) ? [`Not included: ${[lt.usdCurrent ? formatUSD(lt.usdCurrent) + ' in USD holdings' : '', lt.grams ? formatGrams(lt.grams) + ' of gold' : ''].filter(Boolean).join(' and ')} (no INR valuation recorded).`] : [],
          },
        ],
      };
  }
}

function cellPair(currency: string, unitType: string, v: { invested: number | null; current: number | null; investedNative: number | null; currentNative: number | null; quantity: number | null }): [unknown, unknown] {
  if (currency === 'USD' && v.invested === null && v.current === null) return [v.investedNative === null ? null : `${v.investedNative}$`, v.currentNative === null ? null : `${v.currentNative}$`];
  if (unitType === 'grams' && v.invested === null && v.current === null) return [v.quantity === null ? null : `${v.quantity}g`, v.quantity === null ? null : `${v.quantity}g`];
  return [v.invested, v.current];
}

// ---------------- XLSX ----------------
const INR_FMT = '[>=10000000]"₹"#\\,##\\,##\\,##0;[>=100000]"₹"#\\,##\\,##0;"₹"#,##0';
const BLUE = 'FF0071E3';
const GREY = 'FF6E6E73';

async function excel() {
  const mod = await import('exceljs');
  return (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS);
}

function numFmt(t: ColType) {
  switch (t) {
    case 'inr':
      return INR_FMT;
    case 'pct':
      return '0.00%';
    case 'usd':
      return '"$"#,##0.00';
    case 'grams':
      return '0.0000" g"';
    case 'rate':
      return '0.0000';
    case 'num':
      return '0';
    default:
      return undefined;
  }
}

export async function reportToXlsx(r: Report): Promise<ExcelJS.Workbook> {
  const X = await excel();
  const wb = new X.Workbook();
  wb.creator = 'finance_tracker';
  wb.created = new Date();
  for (const s of r.sheets) addTableSheet(wb, s);
  return wb;
}

function addTableSheet(wb: ExcelJS.Workbook, s: Sheet) {
  const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: s.title ? 3 : 1 }] });
  let rowNo = 1;
  if (s.title) {
    ws.getCell(1, 1).value = s.title;
    ws.getCell(1, 1).font = { size: 14, bold: true, color: { argb: 'FF1D1D1F' } };
    rowNo = 3;
  }
  const header = ws.getRow(rowNo);
  s.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    cell.alignment = { vertical: 'middle', horizontal: c.type === 'text' || c.type === 'date' ? 'left' : 'right', wrapText: true };
    ws.getColumn(i + 1).width = c.width ?? 14;
  });
  header.height = 22;
  const write = (rec: Record<string, unknown>, bold = false) => {
    rowNo++;
    const row = ws.getRow(rowNo);
    s.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      let v = rec[c.key];
      if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) v = null;
      if (c.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        cell.value = new Date(v + 'T00:00:00Z');
        cell.numFmt = 'dd-mmm-yyyy';
      } else {
        cell.value = v as ExcelJS.CellValue;
        const f = typeof v === 'number' ? numFmt(c.type) : undefined;
        if (f) cell.numFmt = f;
      }
      if (bold) cell.font = { bold: true };
      if (typeof v === 'number' && (c.key === 'profit' || c.key === 'gain') && v !== 0) cell.font = { bold, color: { argb: v > 0 ? 'FF16834A' : 'FFD93025' } };
    });
  };
  s.rows.forEach((r) => write(r));
  if (s.totals) {
    write(s.totals, true);
    ws.getRow(rowNo).eachCell((c) => (c.border = { top: { style: 'thin', color: { argb: 'FF1D1D1F' } } }));
  }
  if (s.notes?.length) {
    rowNo++;
    for (const n of s.notes) {
      rowNo++;
      ws.getCell(rowNo, 1).value = n;
      ws.getCell(rowNo, 1).font = { italic: true, color: { argb: GREY } };
    }
  }
}

/**
 * Valuation history in the tracker layout: a date row above "Invested | Current Value"
 * column pairs. It re-imports into finance_tracker without loss.
 */
export async function buildHistoryWorkbook(m: Model): Promise<ExcelJS.Workbook> {
  const X = await excel();
  const wb = new X.Workbook();
  wb.creator = 'finance_tracker';
  const summary = buildReport('summary', m, { categories: [], investments: [], snapshots: [], values: [], transactions: [] }).sheets[0];
  addTableSheet(wb, summary);

  const ws = wb.addWorksheet('Valuation History', { views: [{ state: 'frozen', xSplit: 1, ySplit: 3 }] });
  ws.getCell(1, 1).value = 'finance_tracker — Valuation history';
  ws.getCell(1, 1).font = { size: 14, bold: true };
  ws.getColumn(1).width = 22;
  m.snapshots.forEach((s, i) => {
    const c = 2 + i * 2;
    for (const cc of [c, c + 1]) {
      const cell = ws.getCell(2, cc);
      cell.value = new Date(s.date + 'T00:00:00Z');
      cell.numFmt = 'dd-mmm-yyyy';
      cell.font = { bold: true };
      cell.alignment = { horizontal: 'center' };
      ws.getColumn(cc).width = 13;
    }
    ws.getCell(3, c).value = 'Invested';
    ws.getCell(3, c + 1).value = 'Current Value';
    for (const cc of [c, c + 1]) {
      ws.getCell(3, cc).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getCell(3, cc).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
      ws.getCell(3, cc).alignment = { horizontal: 'right' };
    }
  });
  ws.getCell(3, 1).value = 'Investment';
  ws.getCell(3, 1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getCell(3, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
  let r = 3;
  for (const a of m.assets.filter((x) => x.points.length)) {
    r++;
    ws.getCell(r, 1).value = a.investment.name;
    for (const p of a.points) {
      const idx = m.snapshots.findIndex((s) => s.id === p.snapshotId);
      const [iv, cv] = cellPair(a.investment.currency, a.investment.unitType, p.raw);
      const c = 2 + idx * 2;
      ws.getCell(r, c).value = iv as ExcelJS.CellValue;
      ws.getCell(r, c + 1).value = cv as ExcelJS.CellValue;
      if (typeof iv === 'number') ws.getCell(r, c).numFmt = INR_FMT;
      if (typeof cv === 'number') ws.getCell(r, c + 1).numFmt = INR_FMT;
      if (typeof iv === 'string') ws.getCell(r, c).alignment = { horizontal: 'right' };
      if (typeof cv === 'string') ws.getCell(r, c + 1).alignment = { horizontal: 'right' };
    }
  }
  r++;
  ws.getCell(r, 1).value = 'Total (INR holdings)';
  ws.getCell(r, 1).font = { bold: true };
  m.totals.forEach((t, i) => {
    const c = 2 + i * 2;
    ws.getCell(r, c).value = t.invested;
    ws.getCell(r, c + 1).value = t.current;
    for (const cc of [c, c + 1]) {
      ws.getCell(r, cc).numFmt = INR_FMT;
      ws.getCell(r, cc).font = { bold: true };
      ws.getCell(r, cc).border = { top: { style: 'thin' } };
    }
  });
  r++;
  ws.getCell(r, 1).value = 'Profit';
  m.totals.forEach((t, i) => {
    ws.getCell(r, 2 + i * 2 + 1).value = t.profit;
    ws.getCell(r, 2 + i * 2 + 1).numFmt = INR_FMT;
  });
  r++;
  ws.getCell(r, 1).value = 'Percentage';
  m.totals.forEach((t, i) => {
    ws.getCell(r, 2 + i * 2 + 1).value = t.absReturn;
    ws.getCell(r, 2 + i * 2 + 1).numFmt = '0.00%';
  });

  addTableSheet(wb, {
    name: 'Snapshot Totals',
    title: 'Totals per snapshot',
    columns: [
      { header: 'Valuation date', key: 'date', type: 'date', width: 14 },
      { header: 'Invested', key: 'invested', type: 'inr', width: 14 },
      { header: 'Current value', key: 'current', type: 'inr', width: 14 },
      { header: 'Profit', key: 'profit', type: 'inr', width: 13 },
      { header: 'Absolute return', key: 'absReturn', type: 'pct', width: 13 },
      { header: 'USD → INR', key: 'usdInr', type: 'rate', width: 11 },
      { header: 'USD holdings', key: 'usd', type: 'usd', width: 12 },
      { header: 'Gold (g)', key: 'grams', type: 'grams', width: 10 },
    ],
    rows: m.totals.map((t) => ({ date: t.snapshot.date, invested: t.invested, current: t.current, profit: t.profit, absReturn: t.absReturn, usdInr: t.snapshot.usdInr, usd: t.usdCurrent || null, grams: t.grams || null })),
  });
  return wb;
}

// ---------------- CSV ----------------
function csvValue(v: unknown, t: ColType): string {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return t === 'pct' ? (v * 100).toFixed(2) : String(Math.round(v * 100) / 100);
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function reportToCsv(r: Report): string {
  const parts: string[] = [];
  for (const s of r.sheets) {
    if (r.sheets.length > 1) parts.push(`# ${s.name}`);
    parts.push(s.columns.map((c) => csvValue(c.type === 'pct' ? `${c.header} (%)` : c.header, 'text')).join(','));
    for (const row of s.totals ? [...s.rows, s.totals] : s.rows) parts.push(s.columns.map((c) => csvValue(row[c.key], c.type)).join(','));
    parts.push('');
  }
  return '﻿' + parts.join('\r\n');
}

// ---------------- PDF ----------------
/** jsPDF's built-in fonts have no ₹ glyph, so PDF output uses "Rs". */
function pdfValue(v: unknown, t: ColType): string {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '—';
  if (typeof v !== 'number') return t === 'date' && typeof v === 'string' ? formatDate(v) : String(v).replace(/₹/g, 'Rs ').replace(/[—−]/g, (c) => (c === '−' ? '-' : '-'));
  switch (t) {
    case 'inr':
      return (v < 0 ? '-' : '') + 'Rs ' + formatIndianNumber(Math.abs(v));
    case 'pct':
      return formatPct(v).replace('−', '-');
    case 'usd':
      return formatUSD(v).replace('−', '-');
    case 'grams':
      return formatGrams(v);
    default:
      return String(v);
  }
}

export async function reportToPdf(r: Report): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const wide = r.sheets.some((s) => s.columns.length > 8);
  const doc = new jsPDF({ orientation: wide ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(29, 29, 31);
  doc.text('finance_tracker', 40, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(110, 110, 115);
  doc.text(`${r.title} · generated ${formatDate(new Date().toISOString().slice(0, 10))}`, 40, 66);
  let y = 86;
  for (const s of r.sheets) {
    // Very wide history tables are split into chunks of snapshot columns.
    const chunks: Column[][] = [];
    if (s.columns.length > 13) {
      const [first, ...rest] = s.columns;
      for (let i = 0; i < rest.length; i += 12) chunks.push([first, ...rest.slice(i, i + 12)]);
    } else chunks.push(s.columns);
    for (const cols of chunks) {
      if (s.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(29, 29, 31);
        doc.text(s.title.replace(/—/g, '-').replace(/₹/g, 'Rs '), 40, y);
        y += 10;
      }
      const body = s.rows.map((row) => cols.map((c) => pdfValue(row[c.key], c.type)));
      autoTable(doc, {
        startY: y,
        head: [cols.map((c) => c.header.replace(/→/g, '->'))],
        body,
        foot: s.totals ? [cols.map((c) => pdfValue(s.totals![c.key], c.type).replace(/^—$/, ''))] : undefined,
        styles: { font: 'helvetica', fontSize: cols.length > 9 ? 7 : 8.5, cellPadding: 4, textColor: [29, 29, 31], lineColor: [229, 229, 234], lineWidth: 0.5 },
        headStyles: { fillColor: [0, 113, 227], textColor: 255, fontStyle: 'bold' },
        footStyles: { fillColor: [245, 245, 247], textColor: [29, 29, 31], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [250, 250, 250] },
        columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: c.type === 'text' || c.type === 'date' ? 'left' : 'right' }])),
        margin: { left: 40, right: 40 },
        tableWidth: pageW - 80,
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
      if (y > doc.internal.pageSize.getHeight() - 80) {
        doc.addPage();
        y = 48;
      }
    }
    if (s.notes?.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(110, 110, 115);
      for (const n of s.notes) {
        const lines = doc.splitTextToSize(n.replace(/₹/g, 'Rs ').replace(/[—]/g, '-'), pageW - 80);
        doc.text(lines, 40, y);
        y += lines.length * 11 + 4;
      }
      y += 10;
    }
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
