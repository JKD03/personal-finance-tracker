export interface Settings {
  theme: 'light' | 'dark';
  liquidGlass: boolean;
  reduceMotion: boolean;
  autoBackup: boolean;
  backupRetention: number;
  /** Show paise in the entry sheet and tables. */
  showDecimals: boolean;
  onboarded: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  liquidGlass: true,
  reduceMotion: false,
  autoBackup: true,
  backupRetention: 30,
  showDecimals: false,
  onboarded: false,
};

export function normaliseSettings(raw: Record<string, unknown>): Settings {
  const s = { ...DEFAULT_SETTINGS };
  if (raw.theme === 'light' || raw.theme === 'dark') s.theme = raw.theme;
  for (const k of ['liquidGlass', 'reduceMotion', 'autoBackup', 'showDecimals', 'onboarded'] as const) if (typeof raw[k] === 'boolean') s[k] = raw[k] as boolean;
  if (typeof raw.backupRetention === 'number' && raw.backupRetention >= 1 && raw.backupRetention <= 500) s.backupRetention = Math.round(raw.backupRetention);
  return s;
}
