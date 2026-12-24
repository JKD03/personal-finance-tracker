// Return primitives: absolute return, Modified Dietz period returns and time-weighted chaining.

export function absoluteReturn(invested: number | null, current: number | null): number | null {
  if (invested === null || current === null) return null;
  if (!(invested > 0)) return null;
  return (current - invested) / invested;
}

export interface DatedFlow {
  /** Positive = money added to the holding, negative = money taken out. */
  amount: number;
  /** Fraction of the period remaining after the flow (1 = at start, 0 = at end). */
  weight: number;
}

export interface DietzResult {
  gain: number;
  /** null when the capital base is zero or negative (return undefined). */
  ret: number | null;
  base: number;
}

/**
 * Modified Dietz return for a single period:
 *   gain = V1 − V0 − ΣCF
 *   r    = gain / (V0 + Σ wᵢ·CFᵢ)
 * Cash flows are external contributions (positive) and withdrawals (negative), so market
 * movement is separated from new money.
 */
export function modifiedDietz(v0: number, v1: number, flows: DatedFlow[]): DietzResult {
  const net = flows.reduce((s, f) => s + f.amount, 0);
  const base = v0 + flows.reduce((s, f) => s + f.weight * f.amount, 0);
  const gain = v1 - v0 - net;
  return { gain, base, ret: base > 1e-9 ? gain / base : null };
}

/** Chain sub-period returns geometrically: Π(1 + rᵢ) − 1. Null returns are skipped. */
export function chainReturns(rets: (number | null)[]): number | null {
  const valid = rets.filter((r): r is number => r !== null && Number.isFinite(r));
  if (!valid.length) return null;
  return valid.reduce((acc, r) => acc * (1 + r), 1) - 1;
}

/** Annualise a cumulative return over `days`. Returns null for spans under a year (would overstate). */
export function annualise(cumulative: number | null, days: number, minDays = 365): number | null {
  if (cumulative === null || days < minDays || cumulative <= -1) return null;
  return Math.pow(1 + cumulative, 365 / days) - 1;
}
