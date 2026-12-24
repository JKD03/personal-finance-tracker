import { AnimatePresence, motion } from 'framer-motion';
import { Copy, FileSpreadsheet, Plus, Redo2, Save, Undo2, CalendarDays, MoreHorizontal, EyeOff, Eye, AlertTriangle, CheckCircle2 } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { createSnapshot, DuplicateSnapshotError } from '../lib/db/repo';
import { formatDate, formatINR, formatIndianNumber, formatPct, formatUSD, isValidISODate, parseNumberInput, todayISO } from '../lib/format';
import type { Investment, Snapshot, SnapshotValue } from '../lib/types';
import { Badge, Button, Card, Delta, Input, Tip } from '../components/ui/primitives';
import { GlassPill, GlassTray, menuContentClass, menuItemClass } from '../components/shared';
import { AddInvestmentDialog } from '../components/AddInvestmentDialog';
import { cn } from '../components/ui/cn';
import { GlassDialog } from '../components/ui/dialog';
import { canonicalInvestment, normaliseName, parseEntryWorkbook, type ParsedRow } from '../lib/import/tracker';

type ColKey = 'qty' | 'invested' | 'current';
const COLS: ColKey[] = ['qty', 'invested', 'current'];

interface Row {
  investmentId: number;
  included: boolean;
  qty: string;
  invested: string;
  current: string;
}

interface Draft {
  baseSnapshotId: number | null;
  date: string;
  usdInr: string;
  goldPerGram: string;
  rows: Row[];
}

// The unsaved draft survives tab switches (kept in memory only — never written to localStorage).
let savedDraft: Draft | null = null;

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

function rowFromValue(inv: Investment, v: SnapshotValue | undefined): Row {
  if (!v) return { investmentId: inv.id, included: true, qty: '', invested: '', current: '' };
  if (inv.currency === 'USD') return { investmentId: inv.id, included: true, qty: '', invested: str(v.investedNative ?? v.invested), current: str(v.currentNative ?? v.current) };
  return { investmentId: inv.id, included: true, qty: str(v.quantity), invested: str(v.invested), current: str(v.current) };
}

function draftFromSnapshot(investments: Investment[], latest: Snapshot | null, values: SnapshotValue[]): Draft {
  const vals = new Map(values.filter((v) => v.snapshotId === latest?.id).map((v) => [v.investmentId, v]));
  const active = investments.filter((i) => !i.archived || vals.has(i.id));
  return {
    baseSnapshotId: latest?.id ?? null,
    date: todayISO(),
    usdInr: str(latest?.usdInr),
    goldPerGram: str(latest?.goldPerGram),
    rows: active.map((i) => rowFromValue(i, vals.get(i.id))),
  };
}

export default function EntrySheet() {
  const { dataset, model, mutate, toast, settings } = useApp();
  const invById = useMemo(() => new Map(dataset.investments.map((i) => [i.id, i])), [dataset.investments]);
  const catById = model.categoryById;
  const latest = model.latest;

  const [draft, setDraftState] = useState<Draft>(() => savedDraft ?? draftFromSnapshot(dataset.investments, latest, dataset.values));
  const setDraft = useCallback((d: Draft | ((prev: Draft) => Draft)) => {
    setDraftState((prev) => {
      const next = typeof d === 'function' ? d(prev) : d;
      savedDraft = next;
      return next;
    });
  }, []);

  // Undo / redo of row edits.
  const undoStack = useRef<Row[][]>([]);
  const redoStack = useRef<Row[][]>([]);
  const [, forceTick] = useState(0);
  const commitRows = useCallback(
    (next: Row[] | ((prev: Row[]) => Row[])) => {
      setDraft((d) => {
        const rows = typeof next === 'function' ? next(d.rows) : next;
        if (rows === d.rows) return d;
        undoStack.current.push(d.rows);
        if (undoStack.current.length > 200) undoStack.current.shift();
        redoStack.current = [];
        return { ...d, rows };
      });
      forceTick((x) => x + 1);
    },
    [setDraft],
  );
  const undo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    setDraft((d) => {
      redoStack.current.push(d.rows);
      return { ...d, rows: prev };
    });
    forceTick((x) => x + 1);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    setDraft((d) => {
      undoStack.current.push(d.rows);
      return { ...d, rows: next };
    });
    forceTick((x) => x + 1);
  };

  // New investments created elsewhere appear in the sheet automatically.
  useEffect(() => {
    setDraft((d) => {
      const have = new Set(d.rows.map((r) => r.investmentId));
      const added = dataset.investments.filter((i) => !i.archived && !have.has(i.id));
      return added.length ? { ...d, rows: [...d.rows, ...added.map((i) => rowFromValue(i, undefined))] } : d;
    });
  }, [dataset.investments, setDraft]);

  const prevVals = useMemo(() => new Map(dataset.values.filter((v) => v.snapshotId === latest?.id).map((v) => [v.investmentId, v])), [dataset.values, latest]);
  const rate = parseNumberInput(draft.usdInr);
  const goldPrice = parseNumberInput(draft.goldPerGram);

  // ---------- Per-row computation ----------
  const calc = useMemo(
    () =>
      draft.rows.map((r) => {
        const inv = invById.get(r.investmentId)!;
        const q = parseNumberInput(r.qty);
        const i = parseNumberInput(r.invested);
        let c = parseNumberInput(r.current);
        const errors: Partial<Record<ColKey, string>> = {};
        for (const k of COLS) {
          const raw = r[k].trim();
          if (raw && parseNumberInput(raw) === null) errors[k] = 'Not a number';
          else if ((parseNumberInput(raw) ?? 0) < 0) errors[k] = 'Cannot be negative';
        }
        let derivedCurrent = false;
        if (inv.unitType === 'grams' && c === null && q !== null && goldPrice) {
          c = Math.round(q * goldPrice * 100) / 100;
          derivedCurrent = true;
        }
        const usd = inv.currency === 'USD';
        const inrInvested = usd ? (i !== null && rate ? i * rate : null) : i;
        const inrCurrent = usd ? (c !== null && rate ? c * rate : null) : c;
        const profitNative = i !== null && c !== null ? c - i : null;
        const ret = i !== null && c !== null && i > 0 ? (c - i) / i : null;
        const prev = prevVals.get(r.investmentId);
        const prevCurrent = prev ? (usd ? prev.currentNative : prev.current) : null;
        const change = c !== null && prevCurrent !== null && prevCurrent !== undefined ? c - prevCurrent : null;
        const warnings: string[] = [];
        if (i !== null && i > 0 && c === 0) warnings.push('Current value is 0 while money is invested.');
        if (change !== null && prevCurrent && Math.abs(change / prevCurrent) > 0.5) warnings.push(`Value changed by ${formatPct(change / prevCurrent, { decimals: 0, sign: true })} since the last snapshot.`);
        const prevInvested = prev ? (usd ? prev.investedNative : prev.invested) : null;
        if (i !== null && prevInvested !== null && prevInvested !== undefined && i < prevInvested) warnings.push('Invested amount decreased — this is treated as a withdrawal.');
        const dirty = {
          qty: (prev ? str(prev.quantity) : '') !== r.qty,
          invested: (prev ? str(usd ? prev.investedNative ?? prev.invested : prev.invested) : '') !== r.invested,
          current: (prev ? str(usd ? prev.currentNative ?? prev.current : prev.current) : '') !== r.current,
        };
        const blank = !r.qty.trim() && !r.invested.trim() && !r.current.trim();
        return { inv, q, i, c, derivedCurrent, usd, inrInvested, inrCurrent, profitNative, ret, change, errors, warnings, dirty, blank, complete: inrInvested !== null && inrCurrent !== null };
      }),
    [draft.rows, invById, rate, goldPrice, prevVals],
  );

  const totals = useMemo(() => {
    let inv = 0, cur = 0, n = 0;
    const left: string[] = [];
    calc.forEach((c, idx) => {
      if (!draft.rows[idx].included || c.blank) return;
      if (c.complete) {
        inv += c.inrInvested!;
        cur += c.inrCurrent!;
        n++;
      } else left.push(c.inv.name);
    });
    return { inv, cur, profit: cur - inv, ret: inv > 0 ? (cur - inv) / inv : null, n, left };
  }, [calc, draft.rows]);

  const errorCount = calc.reduce((s, c, i) => s + (draft.rows[i].included ? Object.keys(c.errors).length : 0), 0);
  const dirtyCount = calc.reduce((s, c) => s + (c.dirty.qty || c.dirty.invested || c.dirty.current ? 1 : 0), 0);
  const dateExists = dataset.snapshots.some((s) => s.date === draft.date);
  const dateValid = isValidISODate(draft.date);

  // ---------- Selection & editing ----------
  const [sel, setSel] = useState<{ r: number; c: number }>({ r: 0, c: 1 });
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null);
  const [editing, setEditing] = useState<{ value: string } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLInputElement>(null);

  const editable = useCallback((r: number, c: number) => {
    const inv = invById.get(draft.rows[r]?.investmentId);
    if (!inv) return false;
    if (COLS[c] === 'qty') return inv.unitType !== 'currency';
    return true;
  }, [draft.rows, invById]);

  const range = useMemo(() => {
    const a = anchor ?? sel;
    return { r0: Math.min(a.r, sel.r), r1: Math.max(a.r, sel.r), c0: Math.min(a.c, sel.c), c1: Math.max(a.c, sel.c) };
  }, [anchor, sel]);

  const focusGrid = () => requestAnimationFrame(() => gridRef.current?.focus({ preventScroll: true }));

  const setCell = (r: number, c: number, value: string) => {
    commitRows((rows) => rows.map((row, i) => (i === r ? { ...row, [COLS[c]]: normaliseInput(value) } : row)));
  };

  const beginEdit = (initial?: string) => {
    if (!editable(sel.r, sel.c)) return;
    setEditing({ value: initial ?? draft.rows[sel.r][COLS[sel.c]] });
  };
  const commitEdit = (move: 'down' | 'right' | 'left' | 'up' | 'none' = 'none') => {
    if (!editing) return;
    if (editing.value !== draft.rows[sel.r][COLS[sel.c]]) setCell(sel.r, sel.c, editing.value);
    setEditing(null);
    moveSel(move);
    focusGrid();
  };

  const moveSel = (dir: 'down' | 'right' | 'left' | 'up' | 'none', extend = false, tabMode = false) => {
    if (dir === 'none') return;
    setSel((s) => {
      let { r, c } = s;
      const nRows = draft.rows.length;
      if (tabMode) {
        // Tab walks editable cells left→right, wrapping rows (Excel behaviour).
        const cells: { r: number; c: number }[] = [];
        for (let rr = 0; rr < nRows; rr++) for (let cc = 0; cc < 3; cc++) if (editable(rr, cc)) cells.push({ r: rr, c: cc });
        const pos = s.r * 3 + s.c;
        const next = dir === 'right' ? cells.find((x) => x.r * 3 + x.c > pos) : [...cells].reverse().find((x) => x.r * 3 + x.c < pos);
        return next ?? s;
      } else {
        if (dir === 'down') r = Math.min(nRows - 1, r + 1);
        if (dir === 'up') r = Math.max(0, r - 1);
        if (dir === 'right') c = Math.min(2, c + 1);
        if (dir === 'left') c = Math.max(0, c - 1);
      }
      return { r, c };
    });
    if (!extend) setAnchor(null);
  };

  useEffect(() => {
    // Keep the selected cell visible.
    const el = gridRef.current?.querySelector(`[data-cell="${sel.r}-${sel.c}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel]);

  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing !== null]);

  const copySelection = async () => {
    const lines: string[] = [];
    for (let r = range.r0; r <= range.r1; r++) {
      const cells: string[] = [];
      for (let c = range.c0; c <= range.c1; c++) cells.push(draft.rows[r][COLS[c]]);
      lines.push(cells.join('\t'));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast({ tone: 'info', title: `Copied ${(range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1)} cells` });
    } catch {
      /* clipboard unavailable */
    }
  };

  const clearSelection = () => {
    commitRows((rows) =>
      rows.map((row, r) => {
        if (r < range.r0 || r > range.r1) return row;
        const next = { ...row };
        for (let c = range.c0; c <= range.c1; c++) if (editable(r, c)) next[COLS[c]] = '';
        return next;
      }),
    );
  };

  const pasteText = (text: string) => {
    const matrix = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    if (!matrix.length) return;
    // Rows that start with an investment name are matched by name (paste straight from the old Excel sheet).
    const nameRows = matrix.filter((cells) => cells[0] && parseNumberInput(cells[0]) === null && cells[0].trim() !== '');
    if (nameRows.length && nameRows.length === matrix.length) {
      const index = new Map(draft.rows.map((row, i) => [normaliseName(invById.get(row.investmentId)!.name), i]));
      let matched = 0;
      const unmatched: string[] = [];
      {
        const next = draft.rows.map((r) => ({ ...r }));
        for (const cells of matrix) {
          const canonical = canonicalInvestment(cells[0])?.name ?? cells[0];
          const i = index.get(normaliseName(canonical));
          if (i === undefined) {
            unmatched.push(cells[0].trim());
            continue;
          }
          const nums = cells.slice(1).map((x) => x.trim()).filter((x) => x !== '');
          const inv = invById.get(next[i].investmentId)!;
          if (inv.unitType === 'grams') {
            if (nums[0] !== undefined) next[i].qty = normaliseInput(nums[0]);
          } else {
            if (nums[0] !== undefined) next[i].invested = normaliseInput(nums[0]);
            if (nums[1] !== undefined) next[i].current = normaliseInput(nums[1]);
          }
          matched++;
        }
        commitRows(next);
      }
      toast({ tone: unmatched.length ? 'info' : 'success', title: `Pasted ${matched} row${matched === 1 ? '' : 's'} by investment name`, detail: unmatched.length ? `Not found: ${unmatched.join(', ')}. Add them with “Add row” first.` : undefined });
      return;
    }
    let skipped = 0;
    {
      const next = draft.rows.map((r) => ({ ...r }));
      matrix.forEach((cells, dr) => {
        const r = sel.r + dr;
        if (r >= next.length) { skipped += cells.length; return; }
        cells.forEach((v, dc) => {
          const c = sel.c + dc;
          if (c > 2 || !editable(r, c)) { if (v.trim()) skipped++; return; }
          next[r][COLS[c]] = normaliseInput(v);
        });
      });
      commitRows(next);
    }
    setAnchor({ r: sel.r, c: sel.c });
    setSel({ r: Math.min(draft.rows.length - 1, sel.r + matrix.length - 1), c: Math.min(2, sel.c + Math.max(...matrix.map((m) => m.length)) - 1) });
    if (skipped) toast({ tone: 'info', title: `${skipped} pasted value${skipped > 1 ? 's were' : ' was'} outside editable cells and skipped` });
  };

  const onGridKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setAnchor({ r: 0, c: 0 }); setSel({ r: draft.rows.length - 1, c: 2 }); return; }
    if (mod) return; // let Ctrl+V reach onPaste
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); if (e.shiftKey && !anchor) setAnchor(sel); moveSel('down', e.shiftKey); return;
      case 'ArrowUp': e.preventDefault(); if (e.shiftKey && !anchor) setAnchor(sel); moveSel('up', e.shiftKey); return;
      case 'ArrowLeft': e.preventDefault(); if (e.shiftKey && !anchor) setAnchor(sel); moveSel('left', e.shiftKey); return;
      case 'ArrowRight': e.preventDefault(); if (e.shiftKey && !anchor) setAnchor(sel); moveSel('right', e.shiftKey); return;
      case 'Tab': e.preventDefault(); moveSel(e.shiftKey ? 'left' : 'right', false, true); return;
      case 'Enter': e.preventDefault(); if (e.shiftKey) moveSel('up'); else beginEdit(); return;
      case 'F2': e.preventDefault(); beginEdit(); return;
      case 'Delete':
      case 'Backspace': e.preventDefault(); clearSelection(); return;
      case 'Escape': setAnchor(null); return;
    }
    if (e.key.length === 1 && /[\d.,\-₹$(]/.test(e.key)) {
      e.preventDefault();
      beginEdit(e.key);
    }
  };

  const onEditKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); commitEdit(e.shiftKey ? 'up' : 'down'); }
    else if (e.key === 'Tab') { e.preventDefault(); if (editing && editing.value !== draft.rows[sel.r][COLS[sel.c]]) setCell(sel.r, sel.c, editing.value); setEditing(null); moveSel(e.shiftKey ? 'left' : 'right', false, true); focusGrid(); }
    else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); focusGrid(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); commitEdit(e.key === 'ArrowDown' ? 'down' : 'up'); }
  };

  // ---------- Toolbar actions ----------
  const [copyConfirm, setCopyConfirm] = useState(false);
  const copyPrevious = () => {
    const fresh = draftFromSnapshot(dataset.investments, latest, dataset.values);
    commitRows(fresh.rows);
    setDraft((d) => ({ ...d, usdInr: fresh.usdInr, goldPerGram: fresh.goldPerGram, baseSnapshotId: fresh.baseSnapshotId }));
    toast({ tone: 'success', title: latest ? `Copied values from ${formatDate(latest.date)}` : 'Sheet reset', detail: 'Change only what has moved, then save.' });
  };

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    if (!dateValid) return toast({ tone: 'error', title: 'Enter a valid valuation date' });
    if (dateExists) return toast({ tone: 'error', title: `A snapshot for ${formatDate(draft.date)} already exists`, detail: 'Snapshots are never overwritten. Pick another date, or correct the existing one from History.' });
    if (errorCount) return toast({ tone: 'error', title: `Fix ${errorCount} invalid cell${errorCount > 1 ? 's' : ''} before saving` });
    if (draft.usdInr.trim() && !(rate && rate > 0)) return toast({ tone: 'error', title: 'USD → INR rate must be a positive number' });
    if (draft.goldPerGram.trim() && !(goldPrice && goldPrice > 0)) return toast({ tone: 'error', title: 'Gold price must be a positive number' });
    const rows = draft.rows
      .map((r, idx) => ({ r, c: calc[idx] }))
      .filter(({ r, c }) => r.included && !c.blank)
      .map(({ r, c }) => {
        const inv = c.inv;
        const n = (s: string) => parseNumberInput(s);
        if (inv.currency === 'USD') return { investmentId: inv.id, invested: null, current: null, investedNative: n(r.invested), currentNative: n(r.current), quantity: null };
        return { investmentId: inv.id, invested: n(r.invested), current: n(r.current), quantity: inv.unitType === 'currency' ? null : n(r.qty) };
      });
    if (!rows.length) return toast({ tone: 'error', title: 'Nothing to save', detail: 'Enter at least one value.' });
    setSaving(true);
    try {
      await mutate('before-new-snapshot', (p) => createSnapshot(p.db, { date: draft.date, usdInr: rate && rate > 0 ? rate : null, goldPerGram: goldPrice && goldPrice > 0 ? goldPrice : null, rows }));
      savedDraft = null;
      undoStack.current = [];
      redoStack.current = [];
      toast({ tone: 'success', title: `Snapshot saved for ${formatDate(draft.date)}`, detail: `${rows.length} holdings · ${formatINR(totals.cur)} total value` });
      setSavedOpen(true);
    } catch (e) {
      toast({ tone: 'error', title: e instanceof DuplicateSnapshotError ? 'Snapshot already exists' : 'Could not save snapshot', detail: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };
  const [savedOpen, setSavedOpen] = useState(false);

  // After a save, re-baseline the sheet on the new latest snapshot.
  const lastBase = useRef(latest?.id ?? null);
  useEffect(() => {
    if (latest && latest.id !== lastBase.current && savedDraft === null) {
      lastBase.current = latest.id;
      setDraftState(draftFromSnapshot(dataset.investments, latest, dataset.values));
    }
  }, [latest, dataset.investments, dataset.values]);

  // ---------- Excel import into the sheet ----------
  const fileRef = useRef<HTMLInputElement>(null);
  const [importReview, setImportReview] = useState<{ rows: ParsedRow[]; unmatched: string[]; date: string | null } | null>(null);
  const onImportFile = async (f: File) => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
      const parsed = parseEntryWorkbook(wb);
      if (!parsed.rows.length) return toast({ tone: 'error', title: 'No investment rows found', detail: parsed.issues.join(' ') || 'Expected columns: Investment, Invested, Current Value.' });
      const index = new Map(draft.rows.map((row, i) => [normaliseName(invById.get(row.investmentId)!.name), i]));
      const unmatched = parsed.rows.filter((r) => !index.has(normaliseName(r.name))).map((r) => r.name);
      commitRows((rows) => {
        const next = rows.map((r) => ({ ...r }));
        for (const pr of parsed.rows) {
          const i = index.get(normaliseName(pr.name));
          if (i === undefined) continue;
          const inv = invById.get(next[i].investmentId)!;
          if (inv.currency === 'USD') {
            next[i].invested = str(pr.investedNative ?? pr.invested);
            next[i].current = str(pr.currentNative ?? pr.current);
          } else if (inv.unitType !== 'currency') {
            next[i].qty = str(pr.quantity);
            if (pr.invested !== null) next[i].invested = str(pr.invested);
            if (pr.current !== null) next[i].current = str(pr.current);
          } else {
            next[i].invested = str(pr.invested);
            next[i].current = str(pr.current);
          }
        }
        return next;
      });
      if (parsed.date && !dataset.snapshots.some((s) => s.date === parsed.date)) setDraft((d) => ({ ...d, date: parsed.date! }));
      setImportReview({ rows: parsed.rows, unmatched, date: parsed.date });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not read that workbook', detail: errorMessage(e) });
    }
  };

  const setIncluded = (r: number, included: boolean) => commitRows((rows) => rows.map((row, i) => (i === r ? { ...row, included } : row)));

  const fmtCell = (row: Row, col: ColKey, inv: Investment) => {
    const v = parseNumberInput(row[col]);
    if (v === null) return row[col];
    if (col === 'qty') return `${v.toLocaleString('en-IN', { maximumFractionDigits: 4 })}`;
    if (inv.currency === 'USD') return formatUSD(v).replace('$', '$ ');
    return formatIndianNumber(v, settings.showDecimals || !Number.isInteger(v) ? 2 : 0);
  };

  const hasSpecial = draft.rows.some((r) => invById.get(r.investmentId)?.unitType !== 'currency');
  const hasUsd = draft.rows.some((r) => invById.get(r.investmentId)?.currency === 'USD');

  return (
    <div className="mx-auto max-w-[1240px]">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="text-[13px] font-medium text-ink2">Entry Sheet</div>
          <h1 className="mt-1 text-[44px] font-semibold leading-[1.04] tracking-[-0.035em]">Update your figures</h1>
          <p className="mt-1.5 text-[14px] text-ink2">
            {latest ? <>Starting from your last snapshot, {formatDate(latest.date)}. Change what has moved, then save a new snapshot.</> : 'Enter invested amounts and current values, then save your first snapshot.'}
          </p>
        </div>
      </div>

      {/* Floating Liquid Glass controls */}
      <div className="sticky top-[76px] z-20 -mx-2 mb-3 flex flex-wrap items-center gap-3 px-2 py-1.5">
        <GlassTray>
          <GlassPill>
            <label className="flex h-full items-center gap-2 pl-4 pr-3 text-[13px]">
              <CalendarDays className="h-4 w-4 text-accent" />
              <span className="text-ink2">Valuation date</span>
              <input type="date" value={draft.date} max="2100-12-31" onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} className={cn('num h-7 rounded-md bg-transparent px-1 font-medium outline-none', ((dateExists && !(draft.date === latest?.date && dirtyCount === 0)) || !dateValid) && 'text-neg')} />
            </label>
          </GlassPill>
          <GlassPill>
            <div className="flex h-full items-center px-1.5">
              <ToolbarButton icon={<Copy className="h-4 w-4" />} label="Copy Previous Snapshot" onClick={() => (dirtyCount ? setCopyConfirm(true) : copyPrevious())} disabled={!latest} />
              <ToolbarButton icon={<Plus className="h-4 w-4" />} label="Add Row" onClick={() => setAddOpen(true)} />
              <ToolbarButton icon={<FileSpreadsheet className="h-4 w-4" />} label="Import Excel" onClick={() => fileRef.current?.click()} />
            </div>
          </GlassPill>
          
            <button onClick={save} disabled={saving} className="lit lg-btn lg-tint [--tint:#0066d6] h-11 transition-transform duration-500 [transition-timing-function:var(--spring)] hover:scale-105 active:scale-95 flex items-center gap-2 rounded-full px-5 text-[13px] font-semibold text-white disabled:opacity-50">
              <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save Snapshot'}
            </button>
        </GlassTray>
        <div className="ml-auto flex items-center gap-1">
          <IconBtn label="Undo (Ctrl+Z)" disabled={!undoStack.current.length} onClick={undo}><Undo2 className="h-4 w-4" /></IconBtn>
          <IconBtn label="Redo (Ctrl+Y)" disabled={!redoStack.current.length} onClick={redo}><Redo2 className="h-4 w-4" /></IconBtn>
        </div>
        <input ref={fileRef} type="file" accept=".xlsx,.xlsm" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportFile(f); e.target.value = ''; }} />
      </div>

      <AnimatePresence>
        {dateExists && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-3 overflow-hidden">
            {draft.date === latest?.date && dirtyCount === 0 ? (
              <div className="flex items-center gap-2 rounded-2xl bg-pos/[0.07] px-4 py-2.5 text-[13px] text-pos">
                <CheckCircle2 className="h-4 w-4" /> Your snapshot for {formatDate(draft.date)} is saved. To record another, choose a different valuation date.
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl bg-neg/[0.06] px-4 py-2.5 text-[13px] text-neg">
                <AlertTriangle className="h-4 w-4" /> A snapshot for {formatDate(draft.date)} already exists. Choose another date — existing snapshots are never overwritten.
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {(hasUsd || hasSpecial) && (
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 lg-card rounded-[22px] px-5 py-2.5 text-[13px]">
          {hasUsd && (
            <label className="flex items-center gap-2">
              <span className="text-ink2">USD → INR rate</span>
              <Input value={draft.usdInr} onChange={(e) => setDraft((d) => ({ ...d, usdInr: e.target.value }))} placeholder="e.g. 88.25" className="num h-8 w-[110px] text-right" inputMode="decimal" />
            </label>
          )}
          {hasSpecial && (
            <label className="flex items-center gap-2">
              <span className="text-ink2">Gold price ₹ / gram</span>
              <Input value={draft.goldPerGram} onChange={(e) => setDraft((d) => ({ ...d, goldPerGram: e.target.value }))} placeholder="optional" className="num h-8 w-[110px] text-right" inputMode="decimal" />
            </label>
          )}
          <span className="text-[12px] text-ink3">Used only to convert USD and gram holdings into INR totals. Leave blank if unknown — nothing is guessed.</span>
        </div>
      )}

      {/* The sheet */}
      <Card className="overflow-hidden ![--surface:rgb(255_255_255/0.8)] dark:![--surface:rgb(20_26_38/0.82)]">
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={onGridKey}
          onPaste={(e) => { if (editing) return; e.preventDefault(); pasteText(e.clipboardData.getData('text/plain')); }}
          onCopy={(e) => { if (editing) return; e.preventDefault(); copySelection(); }}
          className="thin-scroll max-h-[calc(100vh-var(--nav-h)-400px)] min-h-[260px] overflow-auto outline-none"
          aria-label="Investment entry sheet"
          role="grid"
        >
          <table className="sheet text-[13.5px]">
            <colgroup>
              <col style={{ width: 44 }} />
              <col style={{ width: 230 }} />
              <col style={{ width: hasSpecial ? 110 : 0 }} />
              <col style={{ width: 150 }} />
              <col style={{ width: 150 }} />
              <col style={{ width: 140 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 130 }} />
              <col style={{ width: 44 }} />
            </colgroup>
            <thead>
              <tr>
                <th className="text-center">#</th>
                <th className="px-3 text-left">Investment</th>
                <th className={cn('px-3 text-right', !hasSpecial && 'hidden')}>Quantity</th>
                <th className="px-3 text-right">Invested</th>
                <th className="px-3 text-right">Current Value</th>
                <th className="px-3 text-right">Profit</th>
                <th className="px-3 text-right">Return</th>
                <th className="px-3 text-right">Change</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.rows.map((row, r) => {
                const c = calc[r];
                const inv = c.inv;
                const cat = catById.get(inv.categoryId);
                return (
                  <tr key={row.investmentId} className={cn(!row.included && 'opacity-40')}>
                    <td className="text-center text-[11.5px] text-ink3">{r + 1}</td>
                    <td>
                      <div className="flex h-[37px] items-center gap-2.5 px-3">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: cat?.color ?? '#8E8E93' }} />
                        <span className="truncate font-medium text-ink">{inv.name}</span>
                        {inv.currency === 'USD' && <Badge tone="accent">USD</Badge>}
                        {inv.unitType === 'grams' && <Badge tone="warn">grams</Badge>}
                        {c.warnings.length > 0 && row.included && (
                          <Tip content={c.warnings.join(' ')}>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" />
                          </Tip>
                        )}
                      </div>
                    </td>
                    {COLS.map((col, ci) => {
                      const isSel = sel.r === r && sel.c === ci;
                      const inRange = r >= range.r0 && r <= range.r1 && ci >= range.c0 && ci <= range.c1 && (range.r0 !== range.r1 || range.c0 !== range.c1);
                      const canEdit = editable(r, ci);
                      const err = c.errors[col];
                      return (
                        <td key={col} className={cn(col === 'qty' && !hasSpecial && 'hidden')}>
                          <div
                            data-cell={`${r}-${ci}`}
                            data-selected={isSel}
                            data-inrange={inRange}
                            data-dirty={c.dirty[col] && canEdit}
                            onMouseDown={(e) => {
                              if (editing) commitEdit('none');
                              if (e.shiftKey) { if (!anchor) setAnchor(sel); } else setAnchor(null);
                              setSel({ r, c: ci });
                              focusGrid();
                            }}
                            onDoubleClick={() => beginEdit()}
                            className={cn('cell num justify-end', !canEdit && 'cursor-default text-ink3', err && 'text-neg')}
                          >
                            {isSel && editing ? (
                              <input ref={editRef} className="cell-input" value={editing.value} onChange={(e) => setEditing({ value: e.target.value })} onKeyDown={onEditKey} onBlur={() => commitEdit('none')} inputMode="decimal" />
                            ) : canEdit ? (
                              row[col] ? (
                                <Tip content={err}>
                                  <span>{fmtCell(row, col, inv)}</span>
                                </Tip>
                              ) : col === 'current' && c.derivedCurrent ? (
                                <span className="italic text-ink3">{formatIndianNumber(c.c!, 0)}</span>
                              ) : (
                                <span className="text-ink3/60">{col === 'qty' ? 'g' : inv.unitType === 'grams' ? '₹ optional' : ''}</span>
                              )
                            ) : (
                              <span className="text-ink3/50">·</span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td>
                      <div className="cell num cursor-default justify-end">
                        <Delta value={c.profitNative}>{c.profitNative === null ? '' : c.usd ? formatUSD(c.profitNative, { sign: true }) : formatINR(c.profitNative, { sign: true })}</Delta>
                      </div>
                    </td>
                    <td>
                      <div className="cell num cursor-default justify-end">
                        <Delta value={c.ret}>{c.ret === null ? '' : formatPct(c.ret)}</Delta>
                      </div>
                    </td>
                    <td>
                      <div className="cell num cursor-default justify-end text-[12.5px]">
                        <Delta value={c.change}>{c.change === null || Math.abs(c.change) < 1e-9 ? <span className="text-ink3">—</span> : c.usd ? formatUSD(c.change, { sign: true }) : formatINR(c.change, { sign: true })}</Delta>
                      </div>
                    </td>
                    <td>
                      <RowMenu included={row.included} onToggle={() => setIncluded(r, !row.included)} onOpen={() => navigate('portfolio', inv.id)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* Totals */}
        <div className="grid grid-cols-2 items-center gap-4 border-t border-line bg-bg3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
          <div className="col-span-2 text-[12.5px] text-ink2 sm:col-span-1">
            <span className="font-medium text-ink">Total</span> · {totals.n} INR-valued holding{totals.n === 1 ? '' : 's'}
            {totals.left.length > 0 && <span> · not in total: {totals.left.join(', ')}</span>}
            {dirtyCount > 0 && <span className="ml-2 text-accent">· {dirtyCount} changed</span>}
          </div>
          <TotalStat label="Invested" value={formatINR(totals.inv)} />
          <TotalStat label="Current value" value={formatINR(totals.cur)} />
          <TotalStat label="Profit" value={<Delta value={totals.profit}>{formatINR(totals.profit, { sign: true })}</Delta>} />
          <TotalStat label="Return" value={<Delta value={totals.ret}>{formatPct(totals.ret)}</Delta>} />
        </div>
      </Card>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink3">
        <span><Kbd>Enter</Kbd> edit / next row</span>
        <span><Kbd>Tab</Kbd> next cell</span>
        <span><Kbd>Ctrl</Kbd>+<Kbd>V</Kbd> paste from Excel (by position, or rows starting with investment names)</span>
        <span><Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd> undo</span>
        <span><Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> save</span>
        <span><Kbd>Del</Kbd> clear</span>
      </div>

      <AddInvestmentDialog open={addOpen} onOpenChange={setAddOpen} onCreated={() => { setTimeout(() => setSel({ r: draft.rows.length, c: 1 }), 50); }} />

      <GlassDialog open={copyConfirm} onOpenChange={setCopyConfirm} title="Replace your edits?" width={440} footer={<><Button onClick={() => setCopyConfirm(false)}>Keep editing</Button><Button variant="primary" onClick={() => { copyPrevious(); setCopyConfirm(false); }}>Copy previous snapshot</Button></>}>
        <p className="text-[14px] text-ink2">You have {dirtyCount} changed row{dirtyCount > 1 ? 's' : ''}. Copying the previous snapshot replaces them (you can undo with Ctrl+Z).</p>
      </GlassDialog>

      <GlassDialog open={!!importReview} onOpenChange={(o) => !o && setImportReview(null)} title="Workbook values loaded" width={500} footer={<Button variant="primary" onClick={() => setImportReview(null)}>Review sheet</Button>}>
        {importReview && (
          <div className="space-y-3 text-[14px] text-ink2">
            <p>{importReview.rows.length - importReview.unmatched.length} rows were filled into the sheet{importReview.date ? ` from the ${formatDate(importReview.date)} column` : ''}. Nothing is saved until you press Save Snapshot.</p>
            {importReview.unmatched.length > 0 && (
              <p className="rounded-xl bg-warn/[0.07] px-3 py-2 text-ink">
                Not in your investments: <b>{importReview.unmatched.join(', ')}</b>. Use <b>Add Row</b> to create them, then import again.
              </p>
            )}
          </div>
        )}
      </GlassDialog>

      <GlassDialog open={savedOpen} onOpenChange={setSavedOpen} title="Snapshot saved" description="Your previous snapshots are untouched. An automatic backup was taken first." width={420} footer={<><Button onClick={() => setSavedOpen(false)}>Stay here</Button><Button variant="primary" onClick={() => { setSavedOpen(false); navigate('overview'); }}>View insights</Button></>}>
        <div className="grid grid-cols-2 gap-4 py-1">
          <TotalStat label="Current value" value={formatINR(model.latestTotals?.current ?? null)} />
          <TotalStat label="Profit" value={<Delta value={model.latestTotals?.profit}>{formatINR(model.latestTotals?.profit ?? null, { sign: true })}</Delta>} />
        </div>
      </GlassDialog>
    </div>
  );
}

function normaliseInput(v: string): string {
  const t = v.trim();
  if (!t) return '';
  const n = parseNumberInput(t);
  return n === null ? t : String(n);
}

function ToolbarButton({ icon, label, onClick, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink transition-colors hover:bg-ink/5 disabled:opacity-40">
      <span className="text-accent">{icon}</span>
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}

function IconBtn({ label, children, onClick, disabled }: { label: string; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Tip content={label}>
      <button aria-label={label} onClick={onClick} disabled={disabled} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink2 transition-colors hover:bg-ink/5 hover:text-ink disabled:opacity-30">
        {children}
      </button>
    </Tip>
  );
}

function TotalStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="text-right">
      <div className="text-[11.5px] text-ink2">{label}</div>
      <div className="num text-[16px] font-semibold">{value}</div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-[5px] lg-btn px-1.5 py-[1px] font-sans text-[11px] text-ink2">{children}</kbd>;
}

function RowMenu({ included, onToggle, onOpen }: { included: boolean; onToggle: () => void; onOpen: () => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button aria-label="Row options" className="mx-auto flex h-7 w-7 items-center justify-center rounded-full text-ink3 hover:bg-ink/5 hover:text-ink">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
          <DropdownMenu.Item className={menuItemClass} onSelect={onToggle}>
            {included ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {included ? 'Leave out of this snapshot' : 'Include in this snapshot'}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItemClass} onSelect={onOpen}>
            Open investment details
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
