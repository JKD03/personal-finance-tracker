import type { Database, SqlJsStatic } from 'sql.js';
import type { DbDriver, ExecResult, SqlParam, Statement } from './driver';

/** In-memory SQLite driver (sql.js). Used for automated tests and the browser preview. */
export class SqlJsDriver implements DbDriver {
  readonly kind = 'memory' as const;
  constructor(public db: Database) {
    db.run('PRAGMA foreign_keys = ON');
  }

  static async create(SQL: SqlJsStatic, bytes?: Uint8Array) {
    return new SqlJsDriver(bytes ? new SQL.Database(bytes) : new SQL.Database());
  }

  async select<T>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const out: T[] = [];
      while (stmt.step()) out.push(stmt.getAsObject() as T);
      return out;
    } finally {
      stmt.free();
    }
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<ExecResult> {
    this.db.run(sql, params);
    const changes = this.db.getRowsModified();
    const id = this.db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0][0];
    return { changes, lastInsertId: Number(id ?? 0) };
  }

  async batch(statements: Statement[]): Promise<void> {
    this.db.run('BEGIN');
    try {
      for (const s of statements) this.db.run(s.sql, s.params ?? []);
      this.db.run('COMMIT');
    } catch (e) {
      this.db.run('ROLLBACK');
      throw e;
    }
  }

  export(): Uint8Array {
    return this.db.export();
  }
}
