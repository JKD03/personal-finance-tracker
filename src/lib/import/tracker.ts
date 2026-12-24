// Parser for the "investment tracker" spreadsheet layout:
//
//   (date row)        10-Jan-2023        15-Mar-2023   ...
//   (header row)      Invested | Amount  Invested | Amount
//   Mutual Funds      10000    | 10100   12000    | 11800 
//   US Stocks         100$     | 105.5$  ...
//   Gold Coins        2g       | 2g      ...
//   Total (...)       =SUM(..)
//
// Works on any ExcelJS workbook, in Node (tests, seed script) and the browser.
import type ExcelJS from 'exceljs';
import type { Currency, UnitType } from '../types';
import { isValidISODate } from '../format';

export interface ParsedCell {
  value: number | null;
  unit: 'inr' | 'usd' | 'grams';
  formula?: string;
  raw?: string;
  note?: string;
}

export interface ParsedRow {
  name: string;
  invested: number | null;
  current: number | null;
  investedNative: number | null;
  currentNative: number | null;
  quantity: number | null;
  note: string | null;
}

export interface ParsedSnapshot {
  date: string;
  sheet: string;
  rows: ParsedRow[];
  /** Values from the sheet's own "Total" row, when present, for reconciliation. */
  sheetTotal: { invested: number | null; current: number | null; label: string } | null;
}

export interface ParsedInvestment {
  name: string;
  categoryName: string;
  currency: Currency;
  unitType: UnitType;
}

export interface Reconciliation {
  date: string;
  sheetLabel: string;
  sheetInvested: number | null;
  sheetCurrent: number | null;
  computedInvested: number;
  computedCurrent: number;
  matches: boolean;
  explanation: string[];
}

export interface TrackerParseResult {
  snapshots: ParsedSnapshot[];
  investments: ParsedInvestment[];
  issues: string[];
  reconciliation: Reconciliation[];
}

/** Guess a category from the kind of investment a name describes. First match wins. */
const KINDS: [RegExp, string, Currency?][] = [
  [/\bus\b|\busa\b|nasdaq|s&p/i, 'International', 'USD'],
  [/\bppf\b|provident/i, 'PPF'],
  [/\bnps\b|pension/i, 'NPS'],
  [/\bfd\b|fixed deposit/i, 'Fixed Deposits'],
  [/\brd\b|recurring/i, 'Recurring Deposits'],
  [/silver/i, 'Silver'],
  [/gold/i, 'Gold'],
  [/insurance|\bulip\b|\blic\b|assur|\baia\b/i, 'Insurance'],
  [/\bmf\b|mutual|fund|\bsip\b/i, 'Mutual Funds'],
  [/stock|equity|share/i, 'Equity'],
];

export const normaliseName = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export function canonicalInvestment(name: string): ParsedInvestment | null {
  const hit = KINDS.find(([re]) => re.test(name));
  return hit ? { name: name.trim(), categoryName: hit[1], currency: hit[2] ?? 'INR', unitType: 'currency' } : null;
}

const NULL_WORDS = new Set(['', '-', '—', 'none', 'na', 'n/a', 'nil', 'null']);

function plainText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if (typeof o.text === 'string') return o.text;
    if ('result' in o) return plainText(o.result);
  }
  return null;
}

export function parseCell(v: unknown): ParsedCell {
  if (v === null || v === undefined) return { value: null, unit: 'inr' };
  if (typeof v === 'number') return { value: v, unit: 'inr' };
  if (v instanceof Date) return { value: null, unit: 'inr', note: 'date in value cell' };
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('error' in o) return { value: null, unit: 'inr', note: `spreadsheet error ${String(o.error)}` };
    if ('formula' in o || 'sharedFormula' in o) {
      const res = o.result;
      const inner = parseCell(res ?? null);
      return { ...inner, formula: String(o.formula ?? o.sharedFormula ?? '') };
    }
    const t = plainText(v);
    return t === null ? { value: null, unit: 'inr' } : parseCell(t);
  }
  if (typeof v === 'string') {
    const raw = v.trim();
    if (NULL_WORDS.has(raw.toLowerCase())) return { value: null, unit: 'inr', raw, note: raw ? `recorded as "${raw}"` : undefined };
    const usd = raw.match(/^\$?\s*(-?[\d,]*\.?\d+)\s*\$?$/);
    if (usd && raw.includes('$')) return { value: Number(usd[1].replace(/,/g, '')), unit: 'usd', raw };
    const grams = raw.match(/^(-?[\d,]*\.?\d+)\s*(g|gm|gms|gram|grams)$/i);
    if (grams) return { value: Number(grams[1].replace(/,/g, '')), unit: 'grams', raw };
    const num = raw.replace(/[₹,\s]|Rs\.?/gi, '');
    if (/^-?\d*\.?\d+$/.test(num)) return { value: Number(num), unit: 'inr', raw };
    return { value: null, unit: 'inr', raw, note: `unreadable value "${raw}"` };
  }
  return { value: null, unit: 'inr' };
}

function toISODate(v: unknown): string | null {
  if (v instanceof Date && Number.isFinite(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && v && 'result' in (v as object)) return toISODate((v as { result: unknown }).result);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Excel serial date
    const t = Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000;
    return new Date(t).toISOString().slice(0, 10);
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (isValidISODate(s.slice(0, 10))) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ](\d{2,4})$/);
    if (m) {
      const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const mi = months.indexOf(m[2].slice(0, 3).toLowerCase());
      if (mi >= 0) {
        const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        const iso = `${y}-${String(mi + 1).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
        return isValidISODate(iso) ? iso : null;
      }
    }
    const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (dmy) {
      const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      return isValidISODate(iso) ? iso : null;
    }
  }
  return null;
}

const isHeader = (v: unknown, words: RegExp) => {
  const t = plainText(v);
  return t !== null && words.test(t.trim());
};
const INVESTED_RE = /^invested$/i;
const CURRENT_RE = /^(amount|current|current value|value|market value)$/i;

/** Detects a formula like =SUM(12+30+...+4700) whose terms include the paired current value. */
function suspiciousFormula(formula: string | undefined, pairValue: number | null): string | null {
  if (!formula || pairValue === null) return null;
  const nums = (formula.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (nums.length < 2) return null;
  if (nums.some((n) => Math.abs(n - pairValue) < 0.5))
    return `review: the invested formula (=${formula}) includes the current value ${pairValue} as one of its terms — please verify the invested amount.`;
  return null;
}

export function parseTrackerWorkbook(wb: ExcelJS.Workbook): TrackerParseResult {
  const snapshots: ParsedSnapshot[] = [];
  const issues: string[] = [];
  const invMap = new Map<string, ParsedInvestment>();
  const seenDates = new Set<string>();

  wb.eachSheet((ws) => {
    const maxRow = ws.rowCount;
    const maxCol = ws.columnCount;
    for (let r = 2; r <= maxRow; r++) {
      const row = ws.getRow(r);
      // Find Invested/Amount column pairs in this row.
      const pairs: number[] = [];
      for (let c = 1; c < maxCol; c++) {
        if (isHeader(row.getCell(c).value, INVESTED_RE) && isHeader(row.getCell(c + 1).value, CURRENT_RE)) pairs.push(c);
      }
      if (pairs.length === 0) continue;

      const dateRow = ws.getRow(r - 1);
      const blocks = pairs
        .map((c) => ({ col: c, date: toISODate(dateRow.getCell(c).value) ?? toISODate(dateRow.getCell(c + 1).value) }))
        .filter((b) => b.date !== null) as { col: number; date: string }[];
      if (!blocks.length) continue;

      // Name column: rightmost column left of the first pair holding text in the next row(s).
      const firstCol = blocks[0].col;
      let nameCol = -1;
      for (let c = firstCol - 1; c >= 1 && nameCol < 0; c--) {
        for (let rr = r + 1; rr <= Math.min(maxRow, r + 3); rr++) {
          const t = ws.getRow(rr).getCell(c).value;
          if (typeof t === 'string' && t.trim()) {
            nameCol = c;
            break;
          }
        }
      }
      if (nameCol < 0) continue;

      // Read data rows until the Total row or two blank rows.
      const dataRows: { name: string; rowNo: number }[] = [];
      let totalRowNo: number | null = null;
      let totalLabel = '';
      let blanks = 0;
      for (let rr = r + 1; rr <= maxRow; rr++) {
        const nameVal = plainText(ws.getRow(rr).getCell(nameCol).value)?.trim() ?? '';
        if (!nameVal) {
          if (++blanks >= 2) break;
          continue;
        }
        blanks = 0;
        if (/^total/i.test(nameVal)) {
          totalRowNo = rr;
          totalLabel = nameVal;
          break;
        }
        if (/^(profit|percentage|return)/i.test(nameVal)) break;
        dataRows.push({ name: nameVal, rowNo: rr });
      }

      for (const b of blocks) {
        if (seenDates.has(b.date)) {
          issues.push(`Duplicate snapshot date ${b.date} in sheet "${ws.name}" was skipped (the first occurrence was kept).`);
          continue;
        }
        seenDates.add(b.date);
        const rows: ParsedRow[] = [];
        for (const dr of dataRows) {
          const known = canonicalInvestment(dr.name);
          const inv = parseCell(ws.getRow(dr.rowNo).getCell(b.col).value);
          const cur = parseCell(ws.getRow(dr.rowNo).getCell(b.col + 1).value);
          const unit = inv.unit !== 'inr' ? inv.unit : cur.unit;
          const name = known?.name ?? dr.name;
          if (!invMap.has(normaliseName(name))) {
            invMap.set(normaliseName(name), {
              name,
              categoryName: known?.categoryName ?? 'Other Assets',
              currency: unit === 'usd' ? 'USD' : (known?.currency ?? 'INR'),
              unitType: unit === 'grams' ? 'grams' : 'currency',
            });
          }
          const notes: string[] = [];
          if (inv.note) notes.push(`invested ${inv.note}`);
          if (cur.note) notes.push(`current ${cur.note}`);
          const susp = suspiciousFormula(inv.formula, cur.value);
          const p: ParsedRow = { name, invested: null, current: null, investedNative: null, currentNative: null, quantity: null, note: null };
          if (unit === 'usd') {
            p.investedNative = inv.value;
            p.currentNative = cur.value;
          } else if (unit === 'grams') {
            p.quantity = cur.value ?? inv.value;
            if (inv.value !== null && cur.value !== null && Math.abs(inv.value - cur.value) > 1e-9) notes.push(`grams differ between columns (${inv.value} g vs ${cur.value} g); current column used`);
          } else {
            p.invested = inv.value;
            p.current = cur.value;
          }
          if (susp) p.note = susp;
          else if (notes.length && (p.invested === null) !== (p.current === null)) p.note = `review: ${notes.join('; ')} in the spreadsheet.`;
          else if (notes.length) p.note = notes.join('; ');
          rows.push(p);
        }
        let sheetTotal: ParsedSnapshot['sheetTotal'] = null;
        if (totalRowNo) {
          sheetTotal = {
            invested: parseCell(ws.getRow(totalRowNo).getCell(b.col).value).value,
            current: parseCell(ws.getRow(totalRowNo).getCell(b.col + 1).value).value,
            label: totalLabel,
          };
        }
        snapshots.push({ date: b.date, sheet: ws.name, rows, sheetTotal });
      }
    }
  });

  snapshots.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { snapshots, investments: [...invMap.values()], issues, reconciliation: reconcile(snapshots) };
}

/** Compare the sheet's own totals against the INR holdings finance_tracker will count. */
export function reconcile(snapshots: ParsedSnapshot[]): Reconciliation[] {
  return snapshots
    .filter((s) => s.sheetTotal)
    .map((s) => {
      let inv = 0, cur = 0;
      const explanation: string[] = [];
      for (const r of s.rows) {
        if (r.invested !== null && r.current !== null) {
          inv += r.invested;
          cur += r.current;
        } else if (r.invested !== null || r.current !== null) {
          explanation.push(`${r.name} has only ${r.invested !== null ? 'an invested' : 'a current'} figure (${r.invested ?? r.current}) and is excluded from both totals until corrected.`);
        }
      }
      for (const r of s.rows) {
        if (r.investedNative !== null || r.currentNative !== null) explanation.push(`${r.name} ($${r.currentNative ?? r.investedNative}) is in USD and needs a USD→INR rate before it can be added.`);
        if (r.quantity !== null && r.quantity > 0) explanation.push(`${r.name} (${r.quantity} g) is tracked in grams with no INR valuation.`);
      }
      const st = s.sheetTotal!;
      const matches = st.invested !== null && st.current !== null && Math.abs(st.invested - inv) < 1 && Math.abs(st.current - cur) < 1;
      if (!matches && st.invested !== null && st.current !== null) {
        const di = inv - st.invested;
        const dc = cur - st.current;
        explanation.unshift(`Sheet total differs by ₹${Math.round(di).toLocaleString('en-IN')} invested / ₹${Math.round(dc).toLocaleString('en-IN')} current.`);
      }
      return { date: s.date, sheetLabel: st.label, sheetInvested: st.invested, sheetCurrent: st.current, computedInvested: Math.round(inv * 100) / 100, computedCurrent: Math.round(cur * 100) / 100, matches, explanation };
    });
}

/**
 * Simple single-snapshot table: a header row with "Investment", "Invested" and "Current"/"Value"
 * columns. Used by the Entry Sheet's Import button. Falls back to the latest block of a tracker.
 */
export function parseEntryWorkbook(wb: ExcelJS.Workbook): { rows: ParsedRow[]; date: string | null; issues: string[] } {
  const tracker = parseTrackerWorkbook(wb);
  if (tracker.snapshots.length) {
    const last = tracker.snapshots[tracker.snapshots.length - 1];
    return { rows: last.rows, date: last.date, issues: tracker.issues };
  }
  const issues: string[] = [];
  let found: { rows: ParsedRow[] } | null = null;
  wb.eachSheet((ws) => {
    if (found) return;
    for (let r = 1; r <= Math.min(ws.rowCount, 30) && !found; r++) {
      const row = ws.getRow(r);
      let nameC = -1, invC = -1, curC = -1;
      for (let c = 1; c <= ws.columnCount; c++) {
        const t = plainText(row.getCell(c).value)?.trim().toLowerCase() ?? '';
        if (nameC < 0 && /^(investment|name|asset|holding)s?$/.test(t)) nameC = c;
        else if (invC < 0 && /^invested( amount)?$/.test(t)) invC = c;
        else if (curC < 0 && /^(current( value)?|value|amount|market value)$/.test(t)) curC = c;
      }
      if (nameC > 0 && invC > 0 && curC > 0) {
        const rows: ParsedRow[] = [];
        for (let rr = r + 1; rr <= ws.rowCount; rr++) {
          const name = plainText(ws.getRow(rr).getCell(nameC).value)?.trim();
          if (!name) continue;
          if (/^total/i.test(name)) break;
          const inv = parseCell(ws.getRow(rr).getCell(invC).value);
          const cur = parseCell(ws.getRow(rr).getCell(curC).value);
          const unit = inv.unit !== 'inr' ? inv.unit : cur.unit;
          const known = canonicalInvestment(name);
          rows.push({
            name: known?.name ?? name,
            invested: unit === 'inr' ? inv.value : null,
            current: unit === 'inr' ? cur.value : null,
            investedNative: unit === 'usd' ? inv.value : null,
            currentNative: unit === 'usd' ? cur.value : null,
            quantity: unit === 'grams' ? cur.value ?? inv.value : null,
            note: null,
          });
        }
        found = { rows };
      }
    }
  });
  if (!found) issues.push('No table with Investment / Invested / Current Value columns was found.');
  return { rows: (found as { rows: ParsedRow[] } | null)?.rows ?? [], date: null, issues };
}
