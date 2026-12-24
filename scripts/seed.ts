// One-off importer: creates %LOCALAPPDATA%\finance_tracker\finance_tracker.db from a tracker workbook,
// using exactly the same parser and import code as the app's "Import history from Excel".
// Refuses to run if a database already exists — it never overwrites data.
//
//   npm run seed -- "C:\path\to\tracker.xlsx"
import ExcelJS from 'exceljs';
import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import { SqlJsDriver } from '../src/lib/db/sqljsDriver';
import { migrate, checkIntegrity } from '../src/lib/db/schema';
import { parseTrackerWorkbook } from '../src/lib/import/tracker';
import { applyTrackerImport } from '../src/lib/import/applyImport';
import { loadDataset } from '../src/lib/db/repo';
import { buildModel } from '../src/lib/finance/portfolio';

async function main() {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) throw new Error('Usage: npm run seed -- <path to tracker .xlsx>');
  const dir = process.env.FINANCE_TRACKER_DATA_DIR ?? path.join(process.env.LOCALAPPDATA ?? '', 'finance_tracker');
  const dbPath = path.join(dir, 'finance_tracker.db');
  if (fs.existsSync(dbPath)) throw new Error(`${dbPath} already exists — refusing to overwrite. Use the app's Import instead.`);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const plan = parseTrackerWorkbook(wb);
  const SQL = await initSqlJs();
  const db = await SqlJsDriver.create(SQL);
  await migrate(db);
  const out = await applyTrackerImport(db, plan);
  const integrity = await checkIntegrity(db);
  if (!integrity.ok) throw new Error('Integrity check failed: ' + JSON.stringify(integrity));
  const m = buildModel(await loadDataset(db));

  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'exports'), { recursive: true });
  fs.writeFileSync(dbPath, db.export());

  console.log(`Created ${dbPath}`);
  console.log(`Snapshots: ${out.createdSnapshots.length} (${out.createdSnapshots[0]} → ${out.createdSnapshots.at(-1)})`);
  console.log(`Investments: ${out.createdInvestments.join(', ')}`);
  console.log(`Latest: invested ₹${m.latestTotals!.invested.toLocaleString('en-IN')}, current ₹${m.latestTotals!.current.toLocaleString('en-IN')}, profit ₹${m.latestTotals!.profit.toLocaleString('en-IN')}`);
  for (const r of plan.reconciliation) console.log(`  ${r.date}  sheet ${r.sheetInvested}/${r.sheetCurrent}  app ${r.computedInvested}/${r.computedCurrent}  ${r.matches ? 'OK' : 'DIFFERS: ' + r.explanation[0]}`);
  console.log(`Flags needing review: ${m.flags.filter((f) => f.severity === 'warning').length}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
