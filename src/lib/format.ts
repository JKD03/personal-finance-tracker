// Indian-locale number, currency and date formatting.

const MINUS = '−';

const inrFormatters = new Map<number, Intl.NumberFormat>();
function inrFmt(decimals: number) {
  let f = inrFormatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    inrFormatters.set(decimals, f);
  }
  return f;
}

/** Group digits Indian-style: 1234567 → "12,34,567". */
export function formatIndianNumber(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return '—';
  const s = inrFmt(decimals).format(Math.abs(n));
  return n < 0 && Math.abs(n) >= 0.5 * 10 ** -decimals ? `${MINUS}${s}` : s;
}

export interface MoneyOptions {
  decimals?: number;
  /** Prefix positive values with "+". */
  sign?: boolean;
}

/** ₹12,34,567 */
export function formatINR(n: number | null | undefined, opts: MoneyOptions = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const decimals = opts.decimals ?? 0;
  const body = inrFmt(decimals).format(Math.abs(n));
  const isNeg = n < 0 && Math.abs(n) >= 0.5 * 10 ** -decimals;
  const isPos = n > 0 && Math.abs(n) >= 0.5 * 10 ** -decimals;
  if (isNeg) return `${MINUS}₹${body}`;
  if (opts.sign && isPos) return `+₹${body}`;
  return `₹${body}`;
}

/** Compact Indian notation for axes: ₹12.1L, ₹1.25Cr, ₹45K. */
export function formatINRCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const sign = n < 0 ? MINUS : '';
  const trim = (x: number, d: number) => x.toFixed(d).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7, 2)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5, 2)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3, 1)}K`;
  return `${sign}₹${trim(a, 0)}`;
}

const usdFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function formatUSD(n: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const body = usdFmt.format(Math.abs(n));
  if (n < 0) return `${MINUS}$${body}`;
  if (opts.sign && n > 0) return `+$${body}`;
  return `$${body}`;
}

export function formatGrams(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })} g`;
}

/** 0.0534 → "5.34%" */
export function formatPct(x: number | null | undefined, opts: { decimals?: number; sign?: boolean } = {}): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  const decimals = opts.decimals ?? 2;
  const v = x * 100;
  const body = Math.abs(v).toFixed(decimals);
  const zero = Number(body) === 0;
  if (v < 0 && !zero) return `${MINUS}${body}%`;
  if (opts.sign && v > 0 && !zero) return `+${body}%`;
  return `${body}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-09-21" → "21 Sep 2026" */
export function formatDate(iso: string | null | undefined, style: 'short' | 'medium' | 'axis' = 'medium'): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  if (style === 'axis') return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${String(y).slice(2)}`;
  if (style === 'short') return `${d} ${MONTHS[m - 1]}`;
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-09" → "September 2026" (or "Sep 2026" when short). */
export function formatMonth(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number);
  return `${(short ? MONTHS : MONTHS_LONG)[m - 1]} ${y}`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Parse user-typed numbers: "1,21,000", "₹ 5,000.50", "$750", "1.22g", "(500)" → number. */
export function parseNumberInput(raw: string): number | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (s === '' || s === '-' || s === '—') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[₹$,\s]|INR|USD|Rs\.?|g$|gm$|gms$|grams?$/gi, '').replace(/−/g, '-');
  if (s === '') return null;
  if (!/^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s) && !/^-?\d+\.$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

export function addDaysISO(iso: string, days: number): string {
  const t = Date.parse(iso + 'T00:00:00Z') + Math.round(days) * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function isValidISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
