// Platform bridge: the Tauri desktop shell in production, an in-memory preview in a browser.
import { invoke } from '@tauri-apps/api/core';
import type { DbDriver, ExecResult, SqlParam, Statement } from './db/driver';
import { SqlJsDriver } from './db/sqljsDriver';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
  dbPath: string;
  backupsDir: string;
  exportsDir: string;
  dbSize: number;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  created: string;
  reason: string;
  automatic: boolean;
}

export interface AuthStatus {
  name: string | null;
  protected: boolean;
  unlocked: boolean;
}

export interface Platform {
  auth: {
    status(): Promise<AuthStatus>;
    unlock(password: string): Promise<boolean>;
    lock(): Promise<void>;
    setName(name: string): Promise<void>;
    /** null removes the password. */
    setPassword(current: string, next: string | null): Promise<void>;
  };
  kind: 'desktop' | 'preview';
  db: DbDriver;
  info(): Promise<AppInfo>;
  readSettings(): Promise<Record<string, unknown>>;
  writeSettings(s: Record<string, unknown>): Promise<void>;
  backupCreate(reason: string, automatic: boolean, retention: number): Promise<BackupInfo>;
  backupList(): Promise<BackupInfo[]>;
  backupDelete(name: string): Promise<void>;
  backupRestore(name: string, retention: number): Promise<BackupInfo>;
  backupRestoreBytes(bytes: Uint8Array, retention: number): Promise<BackupInfo>;
  /** Saves a generated file. Returns its path on desktop, or null after a browser download. */
  saveExport(filename: string, bytes: Uint8Array): Promise<string | null>;
  reveal(path: string): Promise<void>;
}

// ---------------- Desktop (Tauri) ----------------
class TauriDriver implements DbDriver {
  readonly kind = 'tauri' as const;
  select<T>(sql: string, params: SqlParam[] = []) {
    return invoke<T[]>('db_select', { sql, params });
  }
  execute(sql: string, params: SqlParam[] = []) {
    return invoke<ExecResult>('db_execute', { sql, params });
  }
  batch(statements: Statement[]) {
    return invoke<void>('db_batch', { statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })) });
  }
}

function desktopPlatform(): Platform {
  return {
    kind: 'desktop',
    db: new TauriDriver(),
    auth: {
      status: () => invoke('auth_status'),
      unlock: (password) => invoke('auth_unlock', { password }),
      lock: () => invoke('auth_lock'),
      setName: (name) => invoke('auth_set_name', { name }),
      setPassword: (current, next) => invoke('auth_set_password', { current, new: next }),
    },
    info: () => invoke('app_info'),
    readSettings: () => invoke('settings_read'),
    writeSettings: (settings) => invoke('settings_write', { settings }),
    backupCreate: (reason, automatic, retention) => invoke('backup_create', { reason, automatic, retention }),
    backupList: () => invoke('backup_list'),
    backupDelete: (name) => invoke('backup_delete', { name }),
    backupRestore: (name, retention) => invoke('backup_restore', { name, retention }),
    backupRestoreBytes: (bytes, retention) => invoke('backup_restore_bytes', { bytes: Array.from(bytes), retention }),
    saveExport: (filename, bytes) => invoke('export_save', { filename, bytes: Array.from(bytes) }),
    reveal: (path) => invoke('reveal_path', { path }),
  };
}

// ---------------- Browser preview (in-memory, nothing persisted) ----------------
async function previewPlatform(): Promise<Platform> {
  const initSqlJs = (await import('sql.js')).default;
  const SQL = await initSqlJs({ locateFile: () => '/sql-wasm.wasm' });
  const driver = await SqlJsDriver.create(SQL);
  const backups: { info: BackupInfo; bytes: Uint8Array }[] = [];
  let settings: Record<string, unknown> = {};
  const me = { name: null as string | null, password: null as string | null, unlocked: true };
  const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
  const create = (reason: string, automatic: boolean, retention: number): BackupInfo => {
    const created = stamp();
    const name = `finance_tracker_${created.replace(/[: ]/g, '-')}_${automatic ? 'auto' : 'manual'}_${reason.replace(/\W+/g, '-')}_${backups.length + 1}.db`;
    const bytes = driver.export();
    const info: BackupInfo = { name, path: `memory://${name}`, size: bytes.byteLength, created, reason, automatic };
    backups.unshift({ info, bytes });
    const autos = backups.filter((b) => b.info.automatic);
    for (const old of autos.slice(Math.max(1, retention))) backups.splice(backups.indexOf(old), 1);
    return info;
  };
  const restoreBytes = async (bytes: Uint8Array, retention: number) => {
    const probe = new SQL.Database(bytes);
    try {
      const t = probe.exec("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('snapshots','snapshot_values','investments','categories','meta')");
      if (Number(t[0]?.values[0][0] ?? 0) < 5) throw new Error('This file is not a finance_tracker database.');
    } finally {
      probe.close();
    }
    const safety = create('before-restore', true, Math.max(2, retention));
    driver.db.close();
    driver.db = new SQL.Database(bytes);
    driver.db.run('PRAGMA foreign_keys = ON');
    return safety;
  };
  return {
    kind: 'preview',
    db: driver,
    auth: {
      status: async () => ({ name: me.name, protected: me.password !== null, unlocked: me.unlocked }),
      unlock: async (pw) => (me.unlocked = me.password === null || pw === me.password),
      lock: async () => {
        me.unlocked = me.password === null;
      },
      setName: async (name) => {
        me.name = name.trim();
      },
      setPassword: async (current, next) => {
        if (me.password !== null && current !== me.password) throw new Error('The current password is not correct.');
        me.password = next;
      },
    },
    info: async () => ({ name: 'finance_tracker', version: '1.0.0 (browser preview)', dataDir: 'In-memory preview — nothing is saved', dbPath: 'memory', backupsDir: 'memory', exportsDir: 'Browser downloads', dbSize: driver.export().byteLength }),
    readSettings: async () => settings,
    writeSettings: async (s) => {
      settings = { ...s };
    },
    backupCreate: async (r, a, ret) => create(r, a, ret),
    backupList: async () => backups.map((b) => b.info),
    backupDelete: async (name) => {
      const i = backups.findIndex((b) => b.info.name === name);
      if (i >= 0) backups.splice(i, 1);
    },
    backupRestore: async (name, retention) => {
      const b = backups.find((x) => x.info.name === name);
      if (!b) throw new Error('Backup not found.');
      return restoreBytes(b.bytes, retention);
    },
    backupRestoreBytes: restoreBytes,
    saveExport: async (filename, bytes) => {
      const blob = new Blob([bytes as BlobPart]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename.startsWith('finance_tracker') ? filename : `finance_tracker_${filename}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return null;
    },
    reveal: async () => {},
  };
}

let platformPromise: Promise<Platform> | null = null;
export function getPlatform(): Promise<Platform> {
  if (!platformPromise) platformPromise = isDesktop ? Promise.resolve(desktopPlatform()) : previewPlatform();
  return platformPromise;
}
