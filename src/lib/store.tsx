import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getPlatform, type AuthStatus, type Platform } from './platform';
import { checkIntegrity, migrate, type IntegrityReport } from './db/schema';
import { loadDataset } from './db/repo';
import { buildModel, type Model } from './finance/portfolio';
import { buildInsights, type Insight } from './finance/insights';
import { emptyDataset, type Dataset } from './types';
import { DEFAULT_SETTINGS, normaliseSettings, type Settings } from './settings';

export interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

interface AppState {
  ready: boolean;
  auth: AuthStatus | null;
  refreshAuth: () => Promise<void>;
  lock: () => Promise<void>;
  fatal: string | null;
  platform: Platform | null;
  dataset: Dataset;
  model: Model;
  insights: Insight[];
  settings: Settings;
  integrity: IntegrityReport | null;
  reload: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  /** Run a significant change: takes an automatic backup first (if enabled), then reloads. */
  mutate: <T>(reason: string | null, fn: (p: Platform) => Promise<T>) => Promise<T>;
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [dataset, setDataset] = useState<Dataset>(emptyDataset);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++toastId.current;
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === 'error' ? 9000 : 4500);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((x) => x.filter((y) => y.id !== id)), []);

  const reload = useCallback(async () => {
    const p = await getPlatform();
    setDataset(await loadDataset(p.db));
  }, []);

  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const refreshAuth = useCallback(async () => setAuth(await (await getPlatform()).auth.status()), []);
  const fail = (e: unknown) => setFatal(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    (async () => {
      const p = await getPlatform();
      setPlatform(p);
      setSettings(normaliseSettings(await p.readSettings()));
      await refreshAuth();
    })().catch(fail);
  }, [refreshAuth]);

  // Financial data is only read once a name is set and the app is unlocked.
  const open = !!auth?.name && auth.unlocked;
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const p = await getPlatform();
      await migrate(p.db);
      const report = await checkIntegrity(p.db);
      const ds = await loadDataset(p.db);
      if (cancelled) return;
      setIntegrity(report);
      setDataset(ds);
      setReady(true);
    })().catch(fail);
    return () => {
      cancelled = true;
    };
  }, [open]);

  const lock = useCallback(async () => {
    await (await getPlatform()).auth.lock();
    setReady(false);
    setDataset(emptyDataset());
    await refreshAuth();
  }, [refreshAuth]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch };
      setSettings(next);
      const p = await getPlatform();
      await p.writeSettings(next as unknown as Record<string, unknown>);
    },
    [],
  );

  const mutate = useCallback(
    async <T,>(reason: string | null, fn: (p: Platform) => Promise<T>): Promise<T> => {
      const p = await getPlatform();
      if (reason && settingsRef.current.autoBackup) {
        try {
          await p.backupCreate(reason, true, settingsRef.current.backupRetention);
        } catch (e) {
          throw new Error(`Automatic backup failed, so nothing was changed: ${e instanceof Error ? e.message : e}`);
        }
      }
      const result = await fn(p);
      await reload();
      return result;
    },
    [reload],
  );

  // Theme + motion preferences on <html>.
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.reduceMotion = String(settings.reduceMotion);
    document.documentElement.dataset.glass = settings.liquidGlass ? 'on' : 'off';
  }, [settings.theme, settings.reduceMotion, settings.liquidGlass]);

  const model = useMemo(() => buildModel(dataset), [dataset]);
  const insights = useMemo(() => buildInsights(model), [model]);

  const value: AppState = { ready, auth, refreshAuth, lock, fatal, platform, dataset, model, insights, settings, integrity, reload, updateSettings, mutate, toasts, toast, dismissToast };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : typeof e === 'string' ? e : 'Something went wrong.';
}
