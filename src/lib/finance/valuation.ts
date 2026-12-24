// Convert stored snapshot values into INR valuations without ever inventing numbers.
import type { Investment, Snapshot, SnapshotValue } from '../types';

export type ValueIssue =
  | 'missing-invested'
  | 'missing-current'
  | 'missing-fx'
  | 'quantity-only'
  | 'no-inr-cost';

export interface ResolvedValue {
  invested: number | null;
  current: number | null;
  /** Both INR invested and INR current are known, so the holding can enter INR totals. */
  complete: boolean;
  issues: ValueIssue[];
}

/**
 * Resolve the INR invested / current values for one holding on one snapshot.
 *  - INR holdings use the stored INR figures.
 *  - USD holdings are converted with the snapshot's USD→INR rate. An explicit INR figure
 *    entered by the user takes precedence. Without a rate they stay out of INR totals.
 *  - Gram/unit holdings need an INR valuation: either entered directly, or quantity × the
 *    snapshot's gold price per gram (grams only). An INR cost basis must be entered to
 *    compute profit.
 */
export function resolveValue(inv: Investment, snap: Snapshot, v: SnapshotValue): ResolvedValue {
  const issues: ValueIssue[] = [];
  let invested: number | null = v.invested;
  let current: number | null = v.current;

  if (inv.currency === 'USD') {
    const rate = snap.usdInr && snap.usdInr > 0 ? snap.usdInr : null;
    if (invested === null && v.investedNative !== null) invested = rate ? round2(v.investedNative * rate) : null;
    if (current === null && v.currentNative !== null) current = rate ? round2(v.currentNative * rate) : null;
    if (!rate && (v.investedNative !== null || v.currentNative !== null) && (invested === null || current === null)) issues.push('missing-fx');
  } else if (inv.unitType === 'grams' || inv.unitType === 'units') {
    if (current === null && v.quantity !== null && inv.unitType === 'grams' && snap.goldPerGram && snap.goldPerGram > 0) {
      current = round2(v.quantity * snap.goldPerGram);
    }
    if (v.quantity !== null && v.quantity > 0) {
      if (current === null) issues.push('quantity-only');
      if (invested === null) issues.push('no-inr-cost');
    } else if (v.quantity === 0 && invested === null && current === null) {
      // Zero quantity with no INR figures is a genuine zero holding.
      invested = 0;
      current = 0;
    }
  }

  if (!issues.length) {
    if (invested === null && current !== null) issues.push('missing-invested');
    if (current === null && invested !== null) issues.push('missing-current');
  }

  return { invested, current, complete: invested !== null && current !== null, issues };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
