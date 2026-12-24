// Robust XIRR solver: Newton–Raphson with multiple seeds, bracketed bisection fallback,
// and detection of multiple internal rates of return.
//
// Convention (same as Excel): money you put in is negative, money you receive
// (withdrawals, income, and the terminal valuation) is positive. Year = 365 days.

export interface CashFlow {
  date: string; // YYYY-MM-DD
  amount: number;
}

export type XirrStatus = 'ok' | 'insufficient' | 'invalid' | 'no-solution';

export interface XirrResult {
  rate: number | null;
  status: XirrStatus;
  reason?: string;
  /** True when NPV(rate) crosses zero more than once — the rate is not unique. */
  multipleRoots: boolean;
  method?: 'newton' | 'bisection';
  /** Span between first and last cash flow, in days. */
  spanDays: number;
}

const DAY_MS = 86_400_000;

function toTime(iso: string): number {
  return Date.parse(iso + 'T00:00:00Z');
}

function npv(rate: number, amounts: number[], years: number[]): number {
  let s = 0;
  for (let i = 0; i < amounts.length; i++) s += amounts[i] / Math.pow(1 + rate, years[i]);
  return s;
}

function dnpv(rate: number, amounts: number[], years: number[]): number {
  let s = 0;
  for (let i = 0; i < amounts.length; i++) s -= (years[i] * amounts[i]) / Math.pow(1 + rate, years[i] + 1);
  return s;
}

/** Merge flows on the same date and drop exact zeros. */
export function normaliseFlows(flows: CashFlow[]): CashFlow[] {
  const byDate = new Map<string, number>();
  for (const f of flows) byDate.set(f.date, (byDate.get(f.date) ?? 0) + f.amount);
  return [...byDate.entries()]
    .map(([date, amount]) => ({ date, amount }))
    .filter((f) => Math.abs(f.amount) > 1e-9)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function xirr(input: CashFlow[], opts: { guess?: number; tolerance?: number; maxIterations?: number } = {}): XirrResult {
  const tolerance = opts.tolerance ?? 1e-10;
  const maxIter = opts.maxIterations ?? 100;

  for (const f of input) {
    if (!Number.isFinite(f.amount)) return { rate: null, status: 'invalid', reason: 'A cash flow amount is not a number.', multipleRoots: false, spanDays: 0 };
    if (!Number.isFinite(toTime(f.date))) return { rate: null, status: 'invalid', reason: `Invalid cash flow date "${f.date}".`, multipleRoots: false, spanDays: 0 };
  }

  const flows = normaliseFlows(input);
  if (flows.length < 2) return { rate: null, status: 'insufficient', reason: 'At least two cash flows on different dates are required.', multipleRoots: false, spanDays: 0 };
  const hasNeg = flows.some((f) => f.amount < 0);
  const hasPos = flows.some((f) => f.amount > 0);
  if (!hasNeg || !hasPos) return { rate: null, status: 'invalid', reason: 'Cash flows need at least one investment (negative) and one return or valuation (positive).', multipleRoots: false, spanDays: 0 };

  const t0 = toTime(flows[0].date);
  const spanDays = Math.round((toTime(flows[flows.length - 1].date) - t0) / DAY_MS);
  const amounts = flows.map((f) => f.amount);
  const years = flows.map((f) => (toTime(f.date) - t0) / DAY_MS / 365);

  // Scan NPV for sign changes over a wide rate grid to find every bracket.
  const grid: number[] = [];
  for (let r = -0.9999; r < -0.9; r += 0.005) grid.push(r);
  for (let r = -0.9; r < 1; r += 0.01) grid.push(r);
  for (let r = 1; r < 10; r += 0.1) grid.push(r);
  for (let r = 10; r <= 1000; r *= 1.15) grid.push(r);
  const brackets: [number, number][] = [];
  let prevR = grid[0];
  let prevV = npv(prevR, amounts, years);
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i];
    const v = npv(r, amounts, years);
    if (Number.isFinite(prevV) && Number.isFinite(v) && Math.sign(v) !== Math.sign(prevV) && v !== 0) brackets.push([prevR, r]);
    prevR = r;
    prevV = v;
  }
  const multipleRoots = brackets.length > 1;

  const accept = (r: number) => Number.isFinite(r) && r > -1 && Math.abs(npv(r, amounts, years)) < 1e-6 * Math.max(1, ...amounts.map(Math.abs));

  // Newton–Raphson from several seeds.
  const seeds = [opts.guess ?? 0.1, 0, 0.05, -0.5, 0.5, 1, 3, -0.9];
  let best: number | null = null;
  for (const seed of seeds) {
    let r = seed;
    let ok = false;
    for (let i = 0; i < maxIter; i++) {
      const f = npv(r, amounts, years);
      const d = dnpv(r, amounts, years);
      if (!Number.isFinite(f) || !Number.isFinite(d) || d === 0) break;
      let next = r - f / d;
      if (next <= -1) next = (r - 1) / 2; // stay in domain
      if (Math.abs(next - r) < tolerance) {
        r = next;
        ok = true;
        break;
      }
      r = next;
    }
    if (ok && accept(r)) {
      // Prefer the root closest to zero when several exist.
      if (best === null || Math.abs(r) < Math.abs(best)) best = r;
      if (!multipleRoots) break;
    }
  }
  if (best !== null) return { rate: best, status: 'ok', multipleRoots, method: 'newton', spanDays };

  // Bisection fallback on the bracket nearest zero.
  if (brackets.length) {
    brackets.sort((a, b) => Math.abs((a[0] + a[1]) / 2) - Math.abs((b[0] + b[1]) / 2));
    let [lo, hi] = brackets[0];
    let flo = npv(lo, amounts, years);
    for (let i = 0; i < 300; i++) {
      const mid = (lo + hi) / 2;
      const fm = npv(mid, amounts, years);
      if (Math.abs(fm) < 1e-9 || (hi - lo) / 2 < tolerance) return { rate: mid, status: 'ok', multipleRoots, method: 'bisection', spanDays };
      if (Math.sign(fm) === Math.sign(flo)) {
        lo = mid;
        flo = fm;
      } else hi = mid;
    }
    return { rate: (lo + hi) / 2, status: 'ok', multipleRoots, method: 'bisection', spanDays };
  }

  return { rate: null, status: 'no-solution', reason: 'No rate of return solves these cash flows.', multipleRoots: false, spanDays };
}
