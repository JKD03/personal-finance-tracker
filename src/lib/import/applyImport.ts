// Writes a parsed tracker workbook into the database. Existing snapshot dates are skipped,
// never overwritten.
import type { DbDriver } from '../db/driver';
import { createCategory, createInvestment, createSnapshot, loadDataset } from '../db/repo';
import { DEFAULT_CATEGORIES } from '../db/schema';
import { normaliseName, type TrackerParseResult } from './tracker';

export interface ImportOutcome {
  createdSnapshots: string[];
  skippedSnapshots: string[];
  createdInvestments: string[];
  createdCategories: string[];
}

export async function applyTrackerImport(db: DbDriver, plan: TrackerParseResult, only?: Set<string>): Promise<ImportOutcome> {
  const out: ImportOutcome = { createdSnapshots: [], skippedSnapshots: [], createdInvestments: [], createdCategories: [] };
  let ds = await loadDataset(db);
  const catByName = new Map(ds.categories.map((c) => [normaliseName(c.name), c.id]));
  const invByName = new Map(ds.investments.map((i) => [normaliseName(i.name), i.id]));

  for (const pi of plan.investments) {
    if (invByName.has(normaliseName(pi.name))) continue;
    let catId = catByName.get(normaliseName(pi.categoryName));
    if (catId === undefined) {
      const def = DEFAULT_CATEGORIES.find((c) => normaliseName(c.name) === normaliseName(pi.categoryName));
      catId = await createCategory(db, { name: pi.categoryName, color: def?.color ?? '#64D2FF', kind: def?.kind ?? 'market' });
      catByName.set(normaliseName(pi.categoryName), catId);
      out.createdCategories.push(pi.categoryName);
    }
    const id = await createInvestment(db, { name: pi.name, categoryId: catId, currency: pi.currency, unitType: pi.unitType });
    invByName.set(normaliseName(pi.name), id);
    out.createdInvestments.push(pi.name);
  }

  ds = await loadDataset(db);
  const existingDates = new Set(ds.snapshots.map((s) => s.date));
  for (const s of plan.snapshots) {
    if (only && !only.has(s.date)) continue;
    if (existingDates.has(s.date)) {
      out.skippedSnapshots.push(s.date);
      continue;
    }
    await createSnapshot(db, {
      date: s.date,
      usdInr: null,
      goldPerGram: null,
      source: 'import',
      notes: `Imported from sheet "${s.sheet}"`,
      rows: s.rows.map((r) => ({
        investmentId: invByName.get(normaliseName(r.name))!,
        invested: r.invested,
        current: r.current,
        investedNative: r.investedNative,
        currentNative: r.currentNative,
        quantity: r.quantity,
        note: r.note,
      })),
    });
    out.createdSnapshots.push(s.date);
  }
  return out;
}
