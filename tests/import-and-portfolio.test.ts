import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { canonicalInvestment, parseCell, parseEntryWorkbook, parseTrackerWorkbook } from '../src/lib/import/tracker';
import { applyTrackerImport } from '../src/lib/import/applyImport';
import { loadDataset, createSnapshot, setSnapshotRates, DuplicateSnapshotError, createInvestment, addTransaction, correctSnapshot, deleteSnapshot, setInvestmentArchived } from '../src/lib/db/repo';
import { buildModel } from '../src/lib/finance/portfolio';
import { buildInsights } from '../src/lib/finance/insights';
import { checkIntegrity, migrate, SCHEMA_VERSION } from '../src/lib/db/schema';
import { SqlJsDriver } from '../src/lib/db/sqljsDriver';
import { buildHistoryWorkbook } from '../src/lib/export/xlsx';
import { formatINR } from '../src/lib/format';
import { buildTrackerWorkbook, DATES, freshDb, LATEST, PREVIOUS, SHEET_TOTALS } from './fixtures';

async function roundTrip(wb: ExcelJS.Workbook) {
  const buf = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf as ArrayBuffer);
  return back;
}

describe('spreadsheet cell parsing', () => {
  it('reads INR, USD, grams, formulas and blanks', () => {
    expect(parseCell(17000)).toMatchObject({ value: 17000, unit: 'inr' });
    expect(parseCell('105.5$')).toMatchObject({ value: 105.5, unit: 'usd' });
    expect(parseCell('$200')).toMatchObject({ value: 200, unit: 'usd' });
    expect(parseCell('2.5g')).toMatchObject({ value: 2.5, unit: 'grams' });
    expect(parseCell('0g')).toMatchObject({ value: 0, unit: 'grams' });
    expect(parseCell({ formula: 'SUM(1+2)', result: 3 })).toMatchObject({ value: 3, formula: 'SUM(1+2)' });
    expect(parseCell('None')).toMatchObject({ value: null });
    expect(parseCell(null)).toMatchObject({ value: null });
    expect(parseCell({ error: '#DIV/0!' }).value).toBeNull();
  });
});

describe('tracker import', () => {
  it('finds all six snapshots and thirteen holdings', async () => {
    const wb = await roundTrip(buildTrackerWorkbook());
    const r = parseTrackerWorkbook(wb);
    expect(r.snapshots.map((s) => s.date)).toEqual(DATES);
    expect(r.investments).toHaveLength(13);
    const us = r.investments.find((i) => i.name === 'US Stocks')!;
    expect(us.currency).toBe('USD');
    expect(r.investments.find((i) => i.name === 'Gold Coins')!.unitType).toBe('grams');
    const sep = r.snapshots.at(-1)!;
    expect(sep.rows.find((x) => x.name === 'US Stocks')).toMatchObject({ investedNative: 200, currentNative: 220, invested: null });
    expect(sep.rows.find((x) => x.name === 'Digital Gold')).toMatchObject({ quantity: 0.75 });
    expect(sep.rows.find((x) => x.name === 'Mutual Funds')).toMatchObject({ invested: 17000, current: 18200 });
  });

  it('reconciles every total with the spreadsheet (US stocks and grams excluded)', async () => {
    const r = parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook()));
    expect(r.reconciliation).toHaveLength(6);
    r.reconciliation.forEach((rec, i) => {
      expect(rec.computedInvested).toBe(SHEET_TOTALS[i][0]);
      expect(rec.computedCurrent).toBe(SHEET_TOTALS[i][1]);
      expect(rec.matches).toBe(true);
    });
    const sep = r.reconciliation.at(-1)!;
    expect(sep.computedInvested).toBe(LATEST.invested);
    expect(sep.computedCurrent).toBe(LATEST.current);
    expect(sep.explanation.some((e) => e.includes('US Stocks'))).toBe(true);
  });

  it('flags the known data issues in the older block', async () => {
    const r = parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook({ includeOldBlock: true })));
    expect(r.snapshots).toHaveLength(10);
    const jan = r.snapshots.find((s) => s.date === '2022-12-15')!;
    const nps = jan.rows.find((x) => x.name === 'NPS')!;
    expect(nps.invested).toBeNull();
    expect(nps.current).toBe(1800);
    expect(nps.note).toMatch(/^review:/);
    const mar = r.snapshots.find((s) => s.date === '2022-03-05')!;
    expect(mar.rows.find((x) => x.name === 'Mutual Funds')!.note).toMatch(/includes the current value 4700/);
    const janRec = r.reconciliation.find((x) => x.date === '2022-12-15')!;
    expect(janRec.matches).toBe(false);
    expect(janRec.explanation.join(' ')).toMatch(/NPS has only a current figure/);
  });

  it('imports into the database and never overwrites existing snapshots', async () => {
    const { db } = await freshDb();
    const plan = parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook()));
    const first = await applyTrackerImport(db, plan);
    expect(first.createdSnapshots).toEqual(DATES);
    expect(first.createdInvestments).toHaveLength(13);
    const again = await applyTrackerImport(db, plan);
    expect(again.createdSnapshots).toEqual([]);
    expect(again.skippedSnapshots).toEqual(DATES);
    const ds = await loadDataset(db);
    expect(ds.snapshots).toHaveLength(6);
    expect(ds.values).toHaveLength(6 * 13);
  });

  it('reads a simple Investment / Invested / Current Value table for the entry sheet', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Entry');
    ws.addRow(['Investment', 'Invested', 'Current Value']);
    ws.addRow(['Mutual Funds', 250000, 265000]);
    ws.addRow(['US Stocks', '800$', '850$']);
    ws.addRow(['Total', 1, 1]);
    const r = parseEntryWorkbook(await roundTrip(wb));
    expect(r.rows).toHaveLength(2);
    expect(r.rows[1]).toMatchObject({ name: 'US Stocks', investedNative: 800, currentNative: 850 });
  });
});

describe('portfolio model on the sample history', async () => {
  const { db } = await freshDb();
  await applyTrackerImport(db, parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook())));
  const ds = await loadDataset(db);
  const m = buildModel(ds);

  it('computes the latest totals exactly as the spreadsheet', () => {
    expect(m.latest!.date).toBe('2023-10-20');
    expect(m.latestTotals!.invested).toBe(LATEST.invested);
    expect(m.latestTotals!.current).toBe(LATEST.current);
    expect(m.latestTotals!.profit).toBe(LATEST.current - LATEST.invested);
    expect(m.latestTotals!.absReturn!).toBeCloseTo(LATEST.current / LATEST.invested - 1, 10);
    expect(m.latestTotals!.usdCurrent).toBe(220);
    expect(m.latestTotals!.grams).toBeCloseTo(0.75 + 2.5, 6);
    const excludedNames = m.latestTotals!.excluded.map((e) => ds.investments.find((i) => i.id === e.investmentId)!.name).sort();
    expect(excludedNames).toEqual(['Digital Gold', 'Gold Coins', 'US Stocks']);
  });

  it('matches all six historical totals', () => {
    m.totals.forEach((t, i) => {
      expect(t.invested).toBe(SHEET_TOTALS[i][0]);
      expect(t.current).toBe(SHEET_TOTALS[i][1]);
    });
  });

  it('computes asset allocation that sums to 100%', () => {
    const sum = m.allocationByCategory.reduce((s, a) => s + a.currentShare, 0);
    expect(sum).toBeCloseTo(1, 10);
    const inv = m.allocationByCategory.reduce((s, a) => s + a.investedShare, 0);
    expect(inv).toBeCloseTo(1, 10);
    const fd = m.allocationByCategory.find((a) => a.label === 'Fixed Deposits')!;
    expect(fd.invested).toBe(30000);
  });

  it('separates contributions from market gains in every period', () => {
    expect(m.periods).toHaveLength(5);
    for (const p of m.periods) {
      // Value change = contributions − withdrawals + market gain.
      expect(p.endValue - p.startValue).toBeCloseTo(p.netFlow + p.gain, 2);
    }
    const last = m.periods.at(-1)!;
    expect(last.from).toBe('2023-08-10');
    expect(last.endValue).toBe(LATEST.current);
    // Net new money between Aug and Sep: latest − previous invested.
    expect(last.netFlow).toBe(LATEST.invested - PREVIOUS.invested);
    expect(last.gain).toBe(LATEST.current - PREVIOUS.current - (LATEST.invested - PREVIOUS.invested));
  });

  it('ranks Gold MF as the strongest performer and generates factual insights', () => {
    const ranked = m.assets.filter((a) => a.absReturn !== null).sort((a, b) => b.absReturn! - a.absReturn!);
    expect(ranked[0].investment.name.toLowerCase()).toBe('gold mf');
    const ins = buildInsights(m);
    expect(ins.find((i) => i.id === 'top-performer')!.title.toLowerCase()).toContain('gold mf');
    expect(ins.find((i) => i.id === 'largest-category')!.title).toContain('Fixed Deposits');
    expect(ins.find((i) => i.id === 'profit-change')!.detail).toContain(formatINR(LATEST.current - LATEST.invested));
  });

  it('marks snapshot-based XIRR as estimated, never exact', () => {
    expect(m.xirr.kind).toBe('estimated');
    expect(m.xirr.rate).not.toBeNull();
    const fd = m.assets.find((a) => a.investment.name === 'FD')!;
    expect(fd.xirr.kind).toBe('estimated');
    expect(fd.xirr.rate!).toBeCloseTo(0, 8);
    const usd = m.assets.find((a) => a.investment.name === 'US Stocks')!;
    expect(usd.xirr.kind).toBe('unavailable');
  });

  it('flags USD holdings without exchange rates and quantity-only gold', () => {
    expect(m.flags.some((f) => f.code === 'missing-fx')).toBe(true);
    expect(m.flags.filter((f) => f.code === 'quantity-only').length).toBe(2);
  });

  it('includes US stocks once an exchange rate is recorded', async () => {
    const sep = ds.snapshots.find((s) => s.date === '2023-10-20')!;
    await setSnapshotRates(db, sep.id, 80, null);
    const m2 = buildModel(await loadDataset(db));
    expect(m2.latestTotals!.invested).toBe(LATEST.invested + 200 * 80);
    expect(m2.latestTotals!.current).toBe(LATEST.current + 220 * 80);
    await setSnapshotRates(db, sep.id, null, null);
  });
});

describe('ledger-based XIRR', () => {
  it('is exact when the ledger reconciles with recorded invested amounts', async () => {
    const { db } = await freshDb();
    const id = await createInvestment(db, { name: 'Test Fund', categoryId: 1, currency: 'INR', unitType: 'currency' });
    await addTransaction(db, { investmentId: id, date: '2025-01-01', type: 'invest', amount: 10000 });
    await createSnapshot(db, { date: '2025-01-01', usdInr: null, goldPerGram: null, rows: [{ investmentId: id, invested: 10000, current: 10000 }] });
    await createSnapshot(db, { date: '2026-01-01', usdInr: null, goldPerGram: null, rows: [{ investmentId: id, invested: 10000, current: 11200 }] });
    const m = buildModel(await loadDataset(db));
    const a = m.assetById.get(id)!;
    expect(a.xirr.kind).toBe('exact');
    expect(a.xirr.rate!).toBeCloseTo(0.12, 8);
  });
});

describe('database', () => {
  it('migrates a fresh database and is idempotent', async () => {
    const { db } = await freshDb();
    const again = await migrate(db);
    expect(again.from).toBe(SCHEMA_VERSION);
    const cats = (await loadDataset(db)).categories;
    expect(cats.map((c) => c.name)).toContain('International');
    expect((await checkIntegrity(db)).ok).toBe(true);
  });

  it('rejects duplicate snapshot dates', async () => {
    const { db } = await freshDb();
    const id = await createInvestment(db, { name: 'FD', categoryId: 3, currency: 'INR', unitType: 'currency' });
    const s = { date: '2026-10-01', usdInr: null, goldPerGram: null, rows: [{ investmentId: id, invested: 1, current: 1 }] };
    await createSnapshot(db, s);
    await expect(createSnapshot(db, s)).rejects.toBeInstanceOf(DuplicateSnapshotError);
    expect((await loadDataset(db)).snapshots).toHaveLength(1);
  });

  it('rolls back a failed snapshot save completely', async () => {
    const { db } = await freshDb();
    await expect(createSnapshot(db, { date: '2026-10-01', usdInr: null, goldPerGram: null, rows: [{ investmentId: 999, invested: 1, current: 1 }] })).rejects.toThrow();
    expect((await loadDataset(db)).snapshots).toHaveLength(0);
  });

  it('keeps history when an investment is archived, and corrections/deletions are explicit', async () => {
    const { db } = await freshDb();
    const id = await createInvestment(db, { name: 'Gold MF', categoryId: 5, currency: 'INR', unitType: 'currency' });
    const sid = await createSnapshot(db, { date: '2026-10-01', usdInr: null, goldPerGram: null, rows: [{ investmentId: id, invested: 100, current: 120 }] });
    await setInvestmentArchived(db, id, true);
    let ds = await loadDataset(db);
    expect(ds.values).toHaveLength(1);
    await correctSnapshot(db, sid, { usdInr: null, goldPerGram: null, rows: [{ investmentId: id, invested: 100, current: 125 }] });
    ds = await loadDataset(db);
    expect(ds.values[0].current).toBe(125);
    await deleteSnapshot(db, sid);
    expect((await loadDataset(db)).snapshots).toHaveLength(0);
  });

  it('backs up and restores the full database', async () => {
    const { SQL, db } = await freshDb();
    await applyTrackerImport(db, parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook())));
    const backup = db.export();
    const ds = await loadDataset(db);
    await deleteSnapshot(db, ds.snapshots[0].id);
    expect((await loadDataset(db)).snapshots).toHaveLength(5);
    const restored = await SqlJsDriver.create(SQL, backup);
    await migrate(restored);
    expect((await checkIntegrity(restored)).ok).toBe(true);
    const back = await loadDataset(restored);
    expect(back.snapshots).toHaveLength(6);
    expect(buildModel(back).latestTotals!.current).toBe(LATEST.current);
  });
});

describe('Excel export', () => {
  it('exports history in the tracker layout and re-imports identically', async () => {
    const { db } = await freshDb();
    await applyTrackerImport(db, parseTrackerWorkbook(await roundTrip(buildTrackerWorkbook())));
    const m = buildModel(await loadDataset(db));
    const wb = await buildHistoryWorkbook(m);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'Valuation History', 'Snapshot Totals']);
    const parsed = parseTrackerWorkbook(await roundTrip(wb));
    expect(parsed.snapshots.map((s) => s.date)).toEqual(DATES);
    const sep = parsed.snapshots.at(-1)!;
    expect(sep.rows.find((r) => r.name.toLowerCase() === 'gold mf')).toMatchObject({ invested: 8500, current: 11000 });
    expect(sep.rows.find((r) => r.name === 'US Stocks')).toMatchObject({ investedNative: 200, currentNative: 220 });
    expect(sep.rows.find((r) => r.name === 'Gold Coins')).toMatchObject({ quantity: 2.5 });
  });
});

describe('recognising investments by name', () => {
  it('guesses a category and keeps the name as typed', () => {
    const cat = (n: string) => canonicalInvestment(n)?.categoryName;
    expect(cat('Gold MF')).toBe('Gold');
    expect(cat('Silver ETF')).toBe('Silver');
    expect(cat('Bluechip Mutual Fund')).toBe('Mutual Funds');
    expect(cat('Term Insurance')).toBe('Insurance');
    expect(cat('Bank FD')).toBe('Fixed Deposits');
    expect(canonicalInvestment('US Stocks')).toMatchObject({ name: 'US Stocks', categoryName: 'International', currency: 'USD' });
    expect(canonicalInvestment('Farm land')).toBeNull();
  });
});

describe('category colours', () => {
  it('upgrades old default colours but keeps ones the user picked', async () => {
    const { db } = await freshDb();
    await db.execute("UPDATE categories SET color = '#8E8E93' WHERE name = 'Fixed Deposits'");
    await db.execute("UPDATE categories SET color = '#123456' WHERE name = 'Gold'");
    await db.execute("UPDATE meta SET value = '1' WHERE key = 'schema_version'");
    await migrate(db);
    const colour = new Map((await loadDataset(db)).categories.map((c) => [c.name, c.color]));
    expect(colour.get('Fixed Deposits')).toBe('#0D9D90');
    expect(colour.get('Gold')).toBe('#123456');
  });
});
