// All reads and writes to the finance_tracker database.
import type { Category, CategoryKind, Currency, Dataset, Investment, Snapshot, SnapshotValue, Transaction, TxnType, UnitType } from '../types';
import type { DbDriver, Statement } from './driver';

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function loadDataset(db: DbDriver): Promise<Dataset> {
  const [cats, invs, snaps, vals, txns] = await Promise.all([
    db.select<any>('SELECT * FROM categories ORDER BY sort_order, name'),
    db.select<any>('SELECT * FROM investments ORDER BY sort_order, id'),
    db.select<any>('SELECT * FROM snapshots ORDER BY valuation_date'),
    db.select<any>('SELECT * FROM snapshot_values'),
    db.select<any>('SELECT * FROM transactions ORDER BY txn_date, id'),
  ]);
  return {
    categories: cats.map((c): Category => ({ id: c.id, name: c.name, color: c.color, kind: c.kind, sortOrder: c.sort_order, archived: !!c.archived })),
    investments: invs.map(
      (i): Investment => ({
        id: i.id,
        name: i.name,
        categoryId: i.category_id,
        currency: i.currency,
        unitType: i.unit_type,
        archived: !!i.archived,
        sortOrder: i.sort_order,
        notes: i.notes ?? null,
        inceptionDate: i.inception_date ?? null,
      }),
    ),
    snapshots: snaps.map((s): Snapshot => ({ id: s.id, date: s.valuation_date, usdInr: num(s.usd_inr), goldPerGram: num(s.gold_per_gram), notes: s.notes ?? null, source: s.source })),
    values: vals.map(
      (v): SnapshotValue => ({
        snapshotId: v.snapshot_id,
        investmentId: v.investment_id,
        invested: num(v.invested),
        current: num(v.current_value),
        investedNative: num(v.invested_native),
        currentNative: num(v.current_native),
        quantity: num(v.quantity),
        note: v.note ?? null,
      }),
    ),
    transactions: txns.map((t): Transaction => ({ id: t.id, investmentId: t.investment_id, date: t.txn_date, type: t.type, amount: Number(t.amount), note: t.note ?? null })),
  };
}

// ---------- Categories ----------
export async function createCategory(db: DbDriver, c: { name: string; color: string; kind: CategoryKind }) {
  const name = c.name.trim();
  if (!name) throw new Error('Category name is required.');
  const max = await db.select<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories');
  const r = await db.execute('INSERT INTO categories (name, color, kind, sort_order) VALUES (?, ?, ?, ?)', [name, c.color, c.kind, Number(max[0].m) + 1]);
  return r.lastInsertId;
}
export async function updateCategory(db: DbDriver, id: number, c: { name: string; color: string; kind: CategoryKind; archived: boolean }) {
  await db.execute('UPDATE categories SET name = ?, color = ?, kind = ?, archived = ? WHERE id = ?', [c.name.trim(), c.color, c.kind, c.archived ? 1 : 0, id]);
}

// ---------- Investments ----------
export interface InvestmentInput {
  name: string;
  categoryId: number;
  currency: Currency;
  unitType: UnitType;
  notes?: string | null;
  inceptionDate?: string | null;
}
export async function createInvestment(db: DbDriver, i: InvestmentInput) {
  const name = i.name.trim();
  if (!name) throw new Error('Investment name is required.');
  const exists = await db.select('SELECT id FROM investments WHERE name = ? COLLATE NOCASE', [name]);
  if (exists.length) throw new Error(`An investment called "${name}" already exists.`);
  const max = await db.select<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM investments');
  const r = await db.execute(
    'INSERT INTO investments (name, category_id, currency, unit_type, notes, inception_date, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name, i.categoryId, i.currency, i.unitType, i.notes ?? null, i.inceptionDate ?? null, Number(max[0].m) + 1],
  );
  return r.lastInsertId;
}
export async function updateInvestment(db: DbDriver, id: number, i: InvestmentInput & { archived?: boolean }) {
  await db.execute('UPDATE investments SET name = ?, category_id = ?, currency = ?, unit_type = ?, notes = ?, inception_date = ?, archived = COALESCE(?, archived) WHERE id = ?', [
    i.name.trim(),
    i.categoryId,
    i.currency,
    i.unitType,
    i.notes ?? null,
    i.inceptionDate ?? null,
    i.archived === undefined ? null : i.archived ? 1 : 0,
    id,
  ]);
}
/** Archiving hides a holding from new snapshots. Its history is always kept. */
export async function setInvestmentArchived(db: DbDriver, id: number, archived: boolean) {
  await db.execute('UPDATE investments SET archived = ? WHERE id = ?', [archived ? 1 : 0, id]);
}
export async function reorderInvestments(db: DbDriver, orderedIds: number[]) {
  await db.batch(orderedIds.map((id, i) => ({ sql: 'UPDATE investments SET sort_order = ? WHERE id = ?', params: [i + 1, id] })));
}

// ---------- Snapshots ----------
export interface SnapshotRowInput {
  investmentId: number;
  invested: number | null;
  current: number | null;
  investedNative?: number | null;
  currentNative?: number | null;
  quantity?: number | null;
  note?: string | null;
}
export interface SnapshotInput {
  date: string;
  usdInr: number | null;
  goldPerGram: number | null;
  notes?: string | null;
  source?: 'manual' | 'import';
  rows: SnapshotRowInput[];
}

export class DuplicateSnapshotError extends Error {
  constructor(public date: string) {
    super(`A snapshot for ${date} already exists. Snapshots are never overwritten — choose another date, or correct the existing one from History.`);
  }
}

function valueStatement(dateParam: string, r: SnapshotRowInput): Statement {
  return {
    sql: `INSERT INTO snapshot_values (snapshot_id, investment_id, invested, current_value, invested_native, current_native, quantity, note)
          VALUES ((SELECT id FROM snapshots WHERE valuation_date = ?), ?, ?, ?, ?, ?, ?, ?)`,
    params: [dateParam, r.investmentId, r.invested, r.current, r.investedNative ?? null, r.currentNative ?? null, r.quantity ?? null, r.note ?? null],
  };
}

/** Creates a new snapshot atomically. Never overwrites an existing date. */
export async function createSnapshot(db: DbDriver, s: SnapshotInput) {
  const existing = await db.select('SELECT id FROM snapshots WHERE valuation_date = ?', [s.date]);
  if (existing.length) throw new DuplicateSnapshotError(s.date);
  await db.batch([
    { sql: 'INSERT INTO snapshots (valuation_date, usd_inr, gold_per_gram, notes, source) VALUES (?, ?, ?, ?, ?)', params: [s.date, s.usdInr, s.goldPerGram, s.notes ?? null, s.source ?? 'manual'] },
    ...s.rows.map((r) => valueStatement(s.date, r)),
  ]);
  const row = await db.select<{ id: number }>('SELECT id FROM snapshots WHERE valuation_date = ?', [s.date]);
  return row[0].id;
}

/** Explicit correction of a historical snapshot (from History, after confirmation + backup). */
export async function correctSnapshot(db: DbDriver, snapshotId: number, s: Omit<SnapshotInput, 'date' | 'source'> & { date?: string }) {
  const snap = await db.select<{ valuation_date: string }>('SELECT valuation_date FROM snapshots WHERE id = ?', [snapshotId]);
  if (!snap.length) throw new Error('Snapshot not found.');
  const date = s.date ?? snap[0].valuation_date;
  if (date !== snap[0].valuation_date) {
    const clash = await db.select('SELECT id FROM snapshots WHERE valuation_date = ? AND id <> ?', [date, snapshotId]);
    if (clash.length) throw new DuplicateSnapshotError(date);
  }
  await db.batch([
    { sql: `UPDATE snapshots SET valuation_date = ?, usd_inr = ?, gold_per_gram = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`, params: [date, s.usdInr, s.goldPerGram, s.notes ?? null, snapshotId] },
    { sql: 'DELETE FROM snapshot_values WHERE snapshot_id = ?', params: [snapshotId] },
    ...s.rows.map((r) => valueStatement(date, r)),
  ]);
}

export async function setSnapshotRates(db: DbDriver, snapshotId: number, usdInr: number | null, goldPerGram: number | null) {
  await db.execute(`UPDATE snapshots SET usd_inr = ?, gold_per_gram = ?, updated_at = datetime('now') WHERE id = ?`, [usdInr, goldPerGram, snapshotId]);
}

export async function deleteSnapshot(db: DbDriver, snapshotId: number) {
  await db.batch([
    { sql: 'DELETE FROM snapshot_values WHERE snapshot_id = ?', params: [snapshotId] },
    { sql: 'DELETE FROM snapshots WHERE id = ?', params: [snapshotId] },
  ]);
}

// ---------- Transactions (optional ledger) ----------
export async function addTransaction(db: DbDriver, t: { investmentId: number; date: string; type: TxnType; amount: number; note?: string | null }) {
  if (!(t.amount > 0)) throw new Error('Amount must be greater than zero.');
  const r = await db.execute('INSERT INTO transactions (investment_id, txn_date, type, amount, note) VALUES (?, ?, ?, ?, ?)', [t.investmentId, t.date, t.type, t.amount, t.note ?? null]);
  return r.lastInsertId;
}
export async function deleteTransaction(db: DbDriver, id: number) {
  await db.execute('DELETE FROM transactions WHERE id = ?', [id]);
}

export async function snapshotDateExists(db: DbDriver, date: string) {
  return (await db.select('SELECT 1 FROM snapshots WHERE valuation_date = ?', [date])).length > 0;
}
