import type { DbDriver } from './driver';

/** Version 1 colours → current ones. Three of the old ones were near-identical greys. */
const RECOLOUR: [name: string, from: string, to: string][] = [
  ['Mutual Funds', '#0071E3', '#1F7AE0'],
  ['Equity', '#5E5CE6', '#4D5FD6'],
  ['Fixed Deposits', '#8E8E93', '#0D9D90'],
  ['Recurring Deposits', '#AEAEB2', '#A044B4'],
  ['Gold', '#C9A227', '#C08A00'],
  ['Silver', '#9BA4AE', '#7452D8'],
  ['PPF', '#30B0C7', '#E8622A'],
  ['NPS', '#34C759', '#1C9AC4'],
  ['Insurance', '#FF9F0A', '#D94A90'],
  ['International', '#BF5AF2', '#D93A3A'],
  ['Other Assets', '#64D2FF', '#82B635'],
];

/** Default categories, matching the allocation groups in the specification. */
export const DEFAULT_CATEGORIES: { name: string; color: string; kind: 'market' | 'fixed' }[] = [
  { name: 'Mutual Funds', color: '#1F7AE0', kind: 'market' },
  { name: 'Equity', color: '#4D5FD6', kind: 'market' },
  { name: 'Fixed Deposits', color: '#0D9D90', kind: 'fixed' },
  { name: 'Recurring Deposits', color: '#A044B4', kind: 'fixed' },
  { name: 'Gold', color: '#C08A00', kind: 'market' },
  { name: 'Silver', color: '#7452D8', kind: 'market' },
  { name: 'PPF', color: '#E8622A', kind: 'fixed' },
  { name: 'NPS', color: '#1C9AC4', kind: 'market' },
  { name: 'Insurance', color: '#D94A90', kind: 'market' },
  { name: 'International', color: '#D93A3A', kind: 'market' },
  { name: 'Other Assets', color: '#82B635', kind: 'market' },
];

interface Migration {
  version: number;
  name: string;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS categories (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         name TEXT NOT NULL UNIQUE COLLATE NOCASE,
         color TEXT NOT NULL DEFAULT '#8E8E93',
         kind TEXT NOT NULL DEFAULT 'market' CHECK (kind IN ('market','fixed')),
         sort_order INTEGER NOT NULL DEFAULT 0,
         archived INTEGER NOT NULL DEFAULT 0
       )`,
      `CREATE TABLE IF NOT EXISTS investments (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         name TEXT NOT NULL UNIQUE COLLATE NOCASE,
         category_id INTEGER NOT NULL REFERENCES categories(id),
         currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR','USD')),
         unit_type TEXT NOT NULL DEFAULT 'currency' CHECK (unit_type IN ('currency','grams','units')),
         archived INTEGER NOT NULL DEFAULT 0,
         sort_order INTEGER NOT NULL DEFAULT 0,
         notes TEXT,
         inception_date TEXT,
         created_at TEXT NOT NULL DEFAULT (datetime('now'))
       )`,
      `CREATE TABLE IF NOT EXISTS snapshots (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         valuation_date TEXT NOT NULL UNIQUE,
         usd_inr REAL CHECK (usd_inr IS NULL OR usd_inr > 0),
         gold_per_gram REAL CHECK (gold_per_gram IS NULL OR gold_per_gram > 0),
         notes TEXT,
         source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','import')),
         created_at TEXT NOT NULL DEFAULT (datetime('now')),
         updated_at TEXT
       )`,
      `CREATE TABLE IF NOT EXISTS snapshot_values (
         snapshot_id INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
         investment_id INTEGER NOT NULL REFERENCES investments(id),
         invested REAL,
         current_value REAL,
         invested_native REAL,
         current_native REAL,
         quantity REAL,
         note TEXT,
         PRIMARY KEY (snapshot_id, investment_id)
       )`,
      `CREATE TABLE IF NOT EXISTS transactions (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         investment_id INTEGER NOT NULL REFERENCES investments(id),
         txn_date TEXT NOT NULL,
         type TEXT NOT NULL CHECK (type IN ('invest','withdraw','income')),
         amount REAL NOT NULL CHECK (amount > 0),
         note TEXT,
         created_at TEXT NOT NULL DEFAULT (datetime('now'))
       )`,
      `CREATE INDEX IF NOT EXISTS idx_values_investment ON snapshot_values(investment_id)`,
      `CREATE INDEX IF NOT EXISTS idx_txn_investment ON transactions(investment_id, txn_date)`,
      ...DEFAULT_CATEGORIES.map(
        (c, i) => `INSERT OR IGNORE INTO categories (name, color, kind, sort_order) VALUES ('${c.name}', '${c.color}', '${c.kind}', ${i})`,
      ),
    ],
  },
  {
    version: 2,
    name: 'distinguishable category colours',
    // Only categories still using the original default change; colours you picked are kept.
    statements: RECOLOUR.map(([name, from, to]) => `UPDATE categories SET color = '${to}' WHERE name = '${name}' AND upper(color) = '${from}'`),
  },
];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Bring the database up to the latest schema version. Safe to run on every start. */
export async function migrate(db: DbDriver): Promise<{ from: number; to: number }> {
  await db.execute(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const row = await db.select<{ value: string }>(`SELECT value FROM meta WHERE key = 'schema_version'`);
  const from = row.length ? Number(row[0].value) : 0;
  if (from > SCHEMA_VERSION) throw new Error(`This database was created by a newer version of finance_tracker (schema ${from}). Please update the app.`);
  for (const m of MIGRATIONS) {
    if (m.version <= from) continue;
    await db.batch([
      ...m.statements.map((sql) => ({ sql })),
      { sql: `INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, params: [String(m.version)] },
    ]);
  }
  return { from, to: SCHEMA_VERSION };
}

export interface IntegrityReport {
  ok: boolean;
  integrity: string;
  foreignKeyViolations: number;
  orphanValues: number;
}

export async function checkIntegrity(db: DbDriver): Promise<IntegrityReport> {
  const integ = await db.select<{ integrity_check: string }>('PRAGMA integrity_check');
  const fk = await db.select('PRAGMA foreign_key_check');
  const orphans = await db.select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM snapshot_values v LEFT JOIN snapshots s ON s.id = v.snapshot_id LEFT JOIN investments i ON i.id = v.investment_id WHERE s.id IS NULL OR i.id IS NULL`,
  );
  const integrity = integ.map((r) => Object.values(r as object)[0]).join('; ');
  const orphanValues = Number(orphans[0]?.n ?? 0);
  return { ok: integrity === 'ok' && fk.length === 0 && orphanValues === 0, integrity, foreignKeyViolations: fk.length, orphanValues };
}
