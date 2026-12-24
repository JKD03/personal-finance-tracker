// Database driver abstraction. In the desktop app the SQLite database lives in
// %LOCALAPPDATA%\finance_tracker\finance_tracker.db and is accessed through Rust (rusqlite).
// Tests and the browser preview use an in-memory SQLite (sql.js) with the same SQL.

export type SqlParam = string | number | null;
export interface Statement {
  sql: string;
  params?: SqlParam[];
}
export interface ExecResult {
  changes: number;
  lastInsertId: number;
}

export interface DbDriver {
  readonly kind: 'tauri' | 'memory';
  select<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  execute(sql: string, params?: SqlParam[]): Promise<ExecResult>;
  /** Runs all statements inside one transaction: either everything is written or nothing is. */
  batch(statements: Statement[]): Promise<void>;
}
