// Builds the complete analytical model of the portfolio from the raw dataset.
// Everything shown in the UI is derived here, from stored data only.
import type { Category, Dataset, Investment, Snapshot, SnapshotValue, Transaction } from '../types';
import { addDaysISO, daysBetween, formatDate } from '../format';
import { resolveValue, type ValueIssue } from './valuation';
import { absoluteReturn, annualise, chainReturns, modifiedDietz, type DatedFlow } from './returns';
import { xirr, type CashFlow } from './xirr';

export const MIN_XIRR_DAYS = 90;

export interface Point {
  snapshotId: number;
  date: string;
  invested: number | null;
  current: number | null;
  complete: boolean;
  quantity: number | null;
  investedNative: number | null;
  currentNative: number | null;
  issues: ValueIssue[];
  raw: SnapshotValue;
}

export type XirrKind = 'exact' | 'estimated' | 'unavailable';
export interface XirrEstimate {
  rate: number | null;
  kind: XirrKind;
  method: 'ledger' | 'tracked' | 'inception' | 'none';
  reason?: string;
  multipleRoots: boolean;
  spanDays: number;
  flows: CashFlow[];
}

export interface Period {
  from: string;
  to: string;
  days: number;
  startValue: number;
  endValue: number;
  /** Net external cash flow (contributions − withdrawals). */
  netFlow: number;
  contributions: number;
  withdrawals: number;
  /** Market gain after removing cash flows. */
  gain: number;
  ret: number | null;
  /** Some flows were inferred from changes in invested amount and assumed mid-period. */
  flowTimingEstimated: boolean;
  /** Holdings excluded from this period because a value was missing at one end. */
  excludedIds: number[];
}

export interface MonthPerf {
  month: string; // YYYY-MM
  gain: number;
  ret: number | null;
  contributions: number;
  withdrawals: number;
  periods: number;
  endValue: number;
}

export interface AssetSummary {
  investment: Investment;
  category: Category | undefined;
  points: Point[];
  /** Point at the latest snapshot (if the holding has a row there). */
  latest: Point | null;
  /** Latest point with complete INR data. */
  latestComplete: Point | null;
  invested: number | null;
  current: number | null;
  profit: number | null;
  absReturn: number | null;
  allocation: number | null;
  periods: Period[];
  twr: number | null;
  xirr: XirrEstimate;
  /** Change in market value vs. previous snapshot (INR). */
  changeSincePrevious: number | null;
}

export interface SnapshotTotals {
  snapshot: Snapshot;
  invested: number;
  current: number;
  profit: number;
  absReturn: number | null;
  includedIds: number[];
  excluded: { investmentId: number; reason: ValueIssue | 'no-row' }[];
  usdInvested: number;
  usdCurrent: number;
  grams: number;
}

export interface AllocationSlice {
  key: string;
  label: string;
  color: string;
  invested: number;
  current: number;
  investedShare: number;
  currentShare: number;
}

export type FlagSeverity = 'warning' | 'info';
export interface Flag {
  code: string;
  severity: FlagSeverity;
  investmentId: number | null;
  snapshotId: number | null;
  message: string;
}

export interface Model {
  snapshots: Snapshot[];
  latest: Snapshot | null;
  previous: Snapshot | null;
  totals: SnapshotTotals[];
  latestTotals: SnapshotTotals | null;
  previousTotals: SnapshotTotals | null;
  assets: AssetSummary[];
  assetById: Map<number, AssetSummary>;
  categoryById: Map<number, Category>;
  periods: Period[];
  months: MonthPerf[];
  twr: { cumulative: number | null; annualised: number | null; spanDays: number };
  xirr: XirrEstimate;
  allocationByCategory: AllocationSlice[];
  flags: Flag[];
}

const midpoint = (a: string, b: string) => addDaysISO(a, Math.floor(daysBetween(a, b) / 2));

function ledgerFlowsIn(txns: Transaction[], from: string, to: string): Transaction[] {
  return txns.filter((t) => t.date > from && t.date <= to);
}

/** Signed external flow into the holding: invest +, withdraw/income − (cash returned to you). */
function txnSigned(t: Transaction): number {
  return t.type === 'invest' ? t.amount : -t.amount;
}

export function buildModel(ds: Dataset): Model {
  const snapshots = [...ds.snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
  const snapIndex = new Map(snapshots.map((s, i) => [s.id, i]));
  const categoryById = new Map(ds.categories.map((c) => [c.id, c]));
  const latest = snapshots.at(-1) ?? null;
  const previous = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;

  const txnsByInv = new Map<number, Transaction[]>();
  for (const t of [...ds.transactions].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (!txnsByInv.has(t.investmentId)) txnsByInv.set(t.investmentId, []);
    txnsByInv.get(t.investmentId)!.push(t);
  }

  // ----- Resolve every stored value into INR points -----
  const pointsByInv = new Map<number, Map<number, Point>>(); // invId → snapshotId → point
  const invById = new Map(ds.investments.map((i) => [i.id, i]));
  for (const v of ds.values) {
    const inv = invById.get(v.investmentId);
    const idx = snapIndex.get(v.snapshotId);
    if (!inv || idx === undefined) continue;
    const snap = snapshots[idx];
    const r = resolveValue(inv, snap, v);
    if (!pointsByInv.has(inv.id)) pointsByInv.set(inv.id, new Map());
    pointsByInv.get(inv.id)!.set(snap.id, {
      snapshotId: snap.id,
      date: snap.date,
      invested: r.invested,
      current: r.current,
      complete: r.complete,
      quantity: v.quantity,
      investedNative: v.investedNative,
      currentNative: v.currentNative,
      issues: r.issues,
      raw: v,
    });
  }

  // ----- Totals per snapshot -----
  const totals: SnapshotTotals[] = snapshots.map((snap) => {
    const t: SnapshotTotals = { snapshot: snap, invested: 0, current: 0, profit: 0, absReturn: null, includedIds: [], excluded: [], usdInvested: 0, usdCurrent: 0, grams: 0 };
    for (const inv of ds.investments) {
      const p = pointsByInv.get(inv.id)?.get(snap.id);
      if (!p) continue;
      if (inv.currency === 'USD') {
        t.usdInvested += p.investedNative ?? 0;
        t.usdCurrent += p.currentNative ?? 0;
      }
      if (inv.unitType === 'grams') t.grams += p.quantity ?? 0;
      if (p.complete) {
        t.invested += p.invested!;
        t.current += p.current!;
        t.includedIds.push(inv.id);
      } else {
        t.excluded.push({ investmentId: inv.id, reason: p.issues[0] ?? 'missing-current' });
      }
    }
    t.invested = round2(t.invested);
    t.current = round2(t.current);
    t.profit = round2(t.current - t.invested);
    t.absReturn = absoluteReturn(t.invested, t.current);
    return t;
  });

  // ----- Portfolio periods (Modified Dietz between consecutive snapshots) -----
  const periods: Period[] = [];
  for (let i = 1; i < snapshots.length; i++) {
    const s0 = snapshots[i - 1];
    const s1 = snapshots[i];
    const days = Math.max(1, daysBetween(s0.date, s1.date));
    let v0 = 0, v1 = 0, contributions = 0, withdrawals = 0;
    const flows: DatedFlow[] = [];
    let estimated = false;
    const excludedIds: number[] = [];
    for (const inv of ds.investments) {
      const pts = pointsByInv.get(inv.id);
      if (!pts) continue;
      const p1 = pts.get(s1.id);
      const p0 = pts.get(s0.id);
      if (!p1 || !p1.complete) {
        if (p0?.complete) excludedIds.push(inv.id);
        continue;
      }
      let a0: number, i0: number;
      if (p0 && p0.complete) {
        a0 = p0.current!;
        i0 = p0.invested!;
      } else if (!p0 && ![...pts.values()].some((p) => p.date < s1.date)) {
        a0 = 0; // a brand-new holding
        i0 = 0;
      } else {
        excludedIds.push(inv.id);
        continue;
      }
      const ledger = ledgerFlowsIn(txnsByInv.get(inv.id) ?? [], s0.date, s1.date);
      if (ledger.length) {
        for (const t of ledger) {
          const amt = txnSigned(t);
          flows.push({ amount: amt, weight: daysBetween(t.date, s1.date) / days });
          if (amt > 0) contributions += amt;
          else withdrawals += -amt;
        }
      } else {
        const cf = p1.invested! - i0;
        if (Math.abs(cf) > 1e-9) {
          flows.push({ amount: cf, weight: 0.5 });
          estimated = true;
          if (cf > 0) contributions += cf;
          else withdrawals += -cf;
        }
      }
      v0 += a0;
      v1 += p1.current!;
    }
    const d = modifiedDietz(v0, v1, flows);
    periods.push({
      from: s0.date,
      to: s1.date,
      days,
      startValue: round2(v0),
      endValue: round2(v1),
      netFlow: round2(contributions - withdrawals),
      contributions: round2(contributions),
      withdrawals: round2(withdrawals),
      gain: round2(d.gain),
      ret: d.ret,
      flowTimingEstimated: estimated,
      excludedIds,
    });
  }

  // ----- Monthly aggregation (each period is attributed to the month it ends in) -----
  const monthMap = new Map<string, Period[]>();
  for (const p of periods) {
    const m = p.to.slice(0, 7);
    if (!monthMap.has(m)) monthMap.set(m, []);
    monthMap.get(m)!.push(p);
  }
  const months: MonthPerf[] = [...monthMap.entries()].map(([month, ps]) => ({
    month,
    gain: round2(ps.reduce((s, p) => s + p.gain, 0)),
    ret: chainReturns(ps.map((p) => p.ret)),
    contributions: round2(ps.reduce((s, p) => s + p.contributions, 0)),
    withdrawals: round2(ps.reduce((s, p) => s + p.withdrawals, 0)),
    periods: ps.length,
    endValue: ps[ps.length - 1].endValue,
  }));

  const spanDays = snapshots.length > 1 ? daysBetween(snapshots[0].date, latest!.date) : 0;
  const twrCum = chainReturns(periods.map((p) => p.ret));
  const twr = { cumulative: twrCum, annualised: annualise(twrCum, spanDays), spanDays };

  // ----- Per-asset summaries -----
  const latestTotals = totals.at(-1) ?? null;
  const previousTotals = totals.length > 1 ? totals[totals.length - 2] : null;
  const assets: AssetSummary[] = ds.investments.map((inv) => {
    const map = pointsByInv.get(inv.id) ?? new Map<number, Point>();
    const points = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const latestPoint = latest ? map.get(latest.id) ?? null : null;
    const completes = points.filter((p) => p.complete);
    const latestComplete = completes.at(-1) ?? null;
    const usePoint = latestPoint?.complete ? latestPoint : latestPoint ? null : latestComplete;
    const invested = usePoint?.invested ?? null;
    const current = usePoint?.current ?? null;
    const assetPeriods = buildAssetPeriods(completes, txnsByInv.get(inv.id) ?? []);
    const prevPoint = previous ? map.get(previous.id) : undefined;
    return {
      investment: inv,
      category: categoryById.get(inv.categoryId),
      points,
      latest: latestPoint,
      latestComplete,
      invested,
      current,
      profit: invested !== null && current !== null ? round2(current - invested) : null,
      absReturn: absoluteReturn(invested, current),
      allocation: latestPoint?.complete && latestTotals && latestTotals.current > 0 ? latestPoint.current! / latestTotals.current : null,
      periods: assetPeriods,
      twr: chainReturns(assetPeriods.map((p) => p.ret)),
      xirr: assetXirr(inv, completes, txnsByInv.get(inv.id) ?? []),
      changeSincePrevious: latestPoint?.complete && prevPoint?.complete ? round2(latestPoint.current! - prevPoint.current!) : null,
    };
  });
  const assetById = new Map(assets.map((a) => [a.investment.id, a]));

  // ----- Portfolio XIRR: union of holdings' flows that are valued at the latest snapshot -----
  const portfolioXirr = buildPortfolioXirr(assets, latest);

  // ----- Allocation by category (latest snapshot, INR-valued holdings) -----
  const slices = new Map<number, AllocationSlice>();
  if (latestTotals) {
    for (const id of latestTotals.includedIds) {
      const a = assetById.get(id)!;
      const p = a.latest!;
      const cat = a.category;
      const key = cat?.id ?? -1;
      if (!slices.has(key)) slices.set(key, { key: String(key), label: cat?.name ?? 'Other', color: cat?.color ?? '#8E8E93', invested: 0, current: 0, investedShare: 0, currentShare: 0 });
      const s = slices.get(key)!;
      s.invested += p.invested!;
      s.current += p.current!;
    }
    for (const s of slices.values()) {
      s.investedShare = latestTotals.invested > 0 ? s.invested / latestTotals.invested : 0;
      s.currentShare = latestTotals.current > 0 ? s.current / latestTotals.current : 0;
    }
  }
  const allocationByCategory = [...slices.values()].filter((s) => s.invested > 0 || s.current > 0).sort((a, b) => b.current - a.current);

  return {
    snapshots,
    latest,
    previous,
    totals,
    latestTotals,
    previousTotals,
    assets,
    assetById,
    categoryById,
    periods,
    months,
    twr,
    xirr: portfolioXirr,
    allocationByCategory,
    flags: buildFlags(ds, snapshots, pointsByInv, categoryById),
  };
}

function buildAssetPeriods(completes: Point[], txns: Transaction[]): Period[] {
  const out: Period[] = [];
  for (let i = 1; i < completes.length; i++) {
    const a = completes[i - 1];
    const b = completes[i];
    const days = Math.max(1, daysBetween(a.date, b.date));
    const ledger = ledgerFlowsIn(txns, a.date, b.date);
    const flows: DatedFlow[] = ledger.length
      ? ledger.map((t) => ({ amount: txnSigned(t), weight: daysBetween(t.date, b.date) / days }))
      : Math.abs(b.invested! - a.invested!) > 1e-9
        ? [{ amount: b.invested! - a.invested!, weight: 0.5 }]
        : [];
    const d = modifiedDietz(a.current!, b.current!, flows);
    const contributions = flows.filter((f) => f.amount > 0).reduce((s, f) => s + f.amount, 0);
    const withdrawals = -flows.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
    out.push({
      from: a.date,
      to: b.date,
      days,
      startValue: a.current!,
      endValue: b.current!,
      netFlow: round2(contributions - withdrawals),
      contributions: round2(contributions),
      withdrawals: round2(withdrawals),
      gain: round2(d.gain),
      ret: d.ret,
      flowTimingEstimated: !ledger.length && flows.length > 0,
      excludedIds: [],
    });
  }
  return out;
}

/** Snapshot-implied cash flows for one holding (estimated timing). */
function trackedFlows(inv: Investment, completes: Point[]): { flows: CashFlow[]; method: 'tracked' | 'inception' } {
  const flows: CashFlow[] = [];
  const first = completes[0];
  const useInception = !!inv.inceptionDate && inv.inceptionDate <= first.date && first.invested! > 0;
  if (useInception) {
    flows.push({ date: inv.inceptionDate!, amount: -first.invested! });
    // Gains already present at the first snapshot are attributed to the inception period.
  } else {
    flows.push({ date: first.date, amount: -first.current! });
  }
  for (let i = 1; i < completes.length; i++) {
    const d = completes[i].invested! - completes[i - 1].invested!;
    if (Math.abs(d) > 1e-9) flows.push({ date: midpoint(completes[i - 1].date, completes[i].date), amount: -d });
  }
  const last = completes[completes.length - 1];
  flows.push({ date: last.date, amount: last.current! });
  return { flows, method: useInception ? 'inception' : 'tracked' };
}

function unavailable(reason: string, flows: CashFlow[] = [], spanDays = 0): XirrEstimate {
  return { rate: null, kind: 'unavailable', method: 'none', reason, multipleRoots: false, spanDays, flows };
}

export function assetXirr(inv: Investment, completes: Point[], txns: Transaction[]): XirrEstimate {
  if (!completes.some((p) => p.current! > 0 || p.invested! > 0))
    return unavailable(
      inv.currency === 'USD'
        ? 'Recorded in USD only. Add USD→INR rates for its snapshots to calculate XIRR in rupees.'
        : inv.unitType !== 'currency'
          ? 'Tracked by quantity only. Enter INR cost and value to calculate XIRR.'
          : 'No complete INR valuation is recorded for this holding.',
    );
  const last = completes[completes.length - 1];

  if (txns.length) {
    const upTo = txns.filter((t) => t.date <= last.date);
    const flows: CashFlow[] = upTo.map((t) => ({ date: t.date, amount: t.type === 'invest' ? -t.amount : t.amount }));
    flows.push({ date: last.date, amount: last.current! });
    const r = xirr(flows);
    if (r.rate === null) return unavailable(r.reason ?? 'XIRR could not be solved.', flows, r.spanDays);
    if (r.spanDays < MIN_XIRR_DAYS) return unavailable(`Only ${r.spanDays} days of cash flows — an annualised return would be misleading.`, flows, r.spanDays);
    const net = upTo.reduce((s, t) => s + (t.type === 'invest' ? t.amount : t.type === 'withdraw' ? -t.amount : 0), 0);
    const tolerance = Math.max(100, Math.abs(last.invested!) * 0.01);
    const reconciles = Math.abs(net - last.invested!) <= tolerance;
    return {
      rate: r.rate,
      kind: reconciles ? 'exact' : 'estimated',
      method: 'ledger',
      reason: reconciles ? undefined : `Ledger net investment (₹${Math.round(net).toLocaleString('en-IN')}) does not match the recorded invested amount (₹${Math.round(last.invested!).toLocaleString('en-IN')}).`,
      multipleRoots: r.multipleRoots,
      spanDays: r.spanDays,
      flows,
    };
  }

  if (completes.length < 2 && !inv.inceptionDate) return unavailable('Needs at least two snapshots, or an estimated start date, to estimate XIRR.');
  const { flows, method } = trackedFlows(inv, completes);
  const r = xirr(flows);
  if (r.rate === null) return unavailable(r.reason ?? 'XIRR could not be solved.', flows, r.spanDays);
  if (r.spanDays < MIN_XIRR_DAYS) return unavailable(`Only ${r.spanDays} days of history — an annualised return would be misleading.`, flows, r.spanDays);
  return {
    rate: r.rate,
    kind: 'estimated',
    method,
    reason:
      method === 'inception'
        ? 'Estimated from your start date and snapshot changes in invested amount (contributions assumed mid-period).'
        : 'Estimated from snapshots: value at first snapshot treated as the starting investment; contributions assumed mid-period.',
    multipleRoots: r.multipleRoots,
    spanDays: r.spanDays,
    flows,
  };
}

function buildPortfolioXirr(assets: AssetSummary[], latest: Snapshot | null): XirrEstimate {
  if (!latest) return unavailable('No snapshots yet.');
  const flows: CashFlow[] = [];
  let allExact = true;
  let any = false;
  for (const a of assets) {
    if (!a.latest?.complete) continue; // must be valued at the latest snapshot
    const completes = a.points.filter((p) => p.complete);
    if (a.xirr.method === 'ledger' && a.xirr.flows.length) {
      flows.push(...a.xirr.flows);
      if (a.xirr.kind !== 'exact') allExact = false;
    } else {
      flows.push(...trackedFlows(a.investment, completes).flows);
      allExact = false;
    }
    any = true;
  }
  if (!any) return unavailable('No holdings are valued in INR at the latest snapshot.');
  const r = xirr(flows);
  if (r.rate === null) return unavailable(r.reason ?? 'XIRR could not be solved.', flows, r.spanDays);
  if (r.spanDays < MIN_XIRR_DAYS) return unavailable(`Only ${r.spanDays} days of history — an annualised return would be misleading.`, flows, r.spanDays);
  return {
    rate: r.rate,
    kind: allExact ? 'exact' : 'estimated',
    method: allExact ? 'ledger' : 'tracked',
    reason: allExact ? undefined : 'Estimated from snapshot history: exact transaction dates are not recorded, so contributions are assumed mid-way between snapshots.',
    multipleRoots: r.multipleRoots,
    spanDays: r.spanDays,
    flows,
  };
}

function buildFlags(ds: Dataset, snapshots: Snapshot[], pointsByInv: Map<number, Map<number, Point>>, categoryById: Map<number, Category>): Flag[] {
  const flags: Flag[] = [];
  const fmt = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
  for (const inv of ds.investments) {
    const pts = pointsByInv.get(inv.id);
    if (!pts) continue;
    const cat = categoryById.get(inv.categoryId);
    let prev: Point | null = null;
    let fxMissing: string[] = [];
    let qtyOnly = 0;
    for (const s of snapshots) {
      const p = pts.get(s.id);
      if (!p) continue;
      if (p.issues.includes('missing-fx')) fxMissing.push(s.date);
      if (p.issues.includes('quantity-only')) qtyOnly++;
      if (p.issues.includes('missing-invested'))
        flags.push({ code: 'missing-invested', severity: 'warning', investmentId: inv.id, snapshotId: s.id, message: `${inv.name}: invested amount is missing on ${formatDate(s.date)}, so it is left out of that snapshot's totals.` });
      if (p.issues.includes('missing-current'))
        flags.push({ code: 'missing-current', severity: 'warning', investmentId: inv.id, snapshotId: s.id, message: `${inv.name}: current value is missing on ${formatDate(s.date)}, so it is left out of that snapshot's totals.` });
      if (p.raw.note && /^review:/i.test(p.raw.note))
        flags.push({ code: 'import-review', severity: 'warning', investmentId: inv.id, snapshotId: s.id, message: `${inv.name} on ${formatDate(s.date)}: ${p.raw.note.replace(/^review:\s*/i, '')}` });
      if (cat?.kind === 'fixed' && prev?.complete && p.complete && p.current! < prev.current! - 1 && p.invested! >= prev.invested!)
        flags.push({ code: 'fixed-decrease', severity: 'warning', investmentId: inv.id, snapshotId: s.id, message: `${inv.name}: value fell from ${fmt(prev.current!)} (${formatDate(prev.date)}) to ${fmt(p.current!)} (${formatDate(s.date)}) although it is a fixed-return holding. Please check.` });
      prev = p;
    }
    if (fxMissing.length)
      flags.push({ code: 'missing-fx', severity: 'warning', investmentId: inv.id, snapshotId: null, message: `${inv.name} is recorded in USD but ${fxMissing.length} snapshot${fxMissing.length > 1 ? 's have' : ' has'} no USD→INR rate, so it is excluded from INR totals there. Add rates in Settings → Exchange rates.` });
    if (qtyOnly)
      flags.push({ code: 'quantity-only', severity: 'info', investmentId: inv.id, snapshotId: null, message: `${inv.name} is tracked by quantity only in ${qtyOnly} snapshot${qtyOnly > 1 ? 's' : ''}. Enter an INR value (or a gold price per gram) and an INR cost to include it in totals.` });
    const completes = [...pts.values()].filter((p) => p.complete && p.invested! > 0);
    if (cat?.kind === 'market' && completes.length >= 3 && completes.every((p) => Math.abs(p.current! - p.invested!) < 0.5))
      flags.push({ code: 'valued-at-cost', severity: 'info', investmentId: inv.id, snapshotId: null, message: `${inv.name}: current value equals the invested amount in all ${completes.length} snapshots, so its return shows as 0%. Enter the statement value to track real performance.` });
  }
  return flags;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
