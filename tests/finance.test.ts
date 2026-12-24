import { describe, expect, it } from 'vitest';
import { xirr } from '../src/lib/finance/xirr';
import { absoluteReturn, annualise, chainReturns, modifiedDietz } from '../src/lib/finance/returns';
import { resolveValue } from '../src/lib/finance/valuation';
import { formatINR, formatINRCompact, formatPct, parseNumberInput, formatIndianNumber } from '../src/lib/format';
import type { Investment, Snapshot, SnapshotValue } from '../src/lib/types';

describe('Indian number formatting', () => {
  it('groups digits in lakhs and crores', () => {
    expect(formatINR(1234567)).toBe('₹12,34,567');
    expect(formatINR(54321)).toBe('₹54,321');
    expect(formatINR(12345678.9, { decimals: 2 })).toBe('₹1,23,45,678.90');
    expect(formatINR(-1234.56)).toBe('−₹1,235');
    expect(formatINR(500, { sign: true })).toBe('+₹500');
    expect(formatINR(null)).toBe('—');
    expect(formatIndianNumber(9876543)).toBe('98,76,543');
  });
  it('formats compact values and percentages', () => {
    expect(formatINRCompact(1234567)).toBe('₹12.35L');
    expect(formatINRCompact(12500000)).toBe('₹1.25Cr');
    expect(formatINRCompact(45000)).toBe('₹45K');
    expect(formatPct(0.0725)).toBe('7.25%');
    expect(formatPct(-0.0151, { sign: true })).toBe('−1.51%');
    expect(formatPct(0.1234, { sign: true })).toBe('+12.34%');
  });
  it('parses pasted spreadsheet numbers', () => {
    expect(parseNumberInput('1,23,456')).toBe(123456);
    expect(parseNumberInput('₹ 5,000.50')).toBe(5000.5);
    expect(parseNumberInput('750$')).toBe(750);
    expect(parseNumberInput('2.5g')).toBe(2.5);
    expect(parseNumberInput('(500)')).toBe(-500);
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('abc')).toBeNull();
  });
});

describe('profit and absolute return', () => {
  it('matches the spreadsheet row calculations', () => {
    expect(absoluteReturn(80000, 86000)! * 100).toBeCloseTo(7.5, 2);
    expect(absoluteReturn(30000, 33000)! * 100).toBeCloseTo(10, 2);
    expect(absoluteReturn(30000, 40000)! * 100).toBeCloseTo(33.33, 2);
    expect(absoluteReturn(60000, 58000)! * 100).toBeCloseTo(-3.33, 2);
    expect(absoluteReturn(50000, 50000)).toBe(0);
  });
  it('is undefined when nothing is invested or a value is missing', () => {
    expect(absoluteReturn(0, 0)).toBeNull();
    expect(absoluteReturn(null, 100)).toBeNull();
    expect(absoluteReturn(100, null)).toBeNull();
  });
});

describe('XIRR', () => {
  it('matches the Microsoft Excel documentation example (37.34%)', () => {
    const r = xirr([
      { date: '2008-01-01', amount: -10000 },
      { date: '2008-03-01', amount: 2750 },
      { date: '2008-10-30', amount: 4250 },
      { date: '2009-02-15', amount: 3250 },
      { date: '2009-04-01', amount: 2750 },
    ]);
    expect(r.status).toBe('ok');
    expect(r.rate!).toBeCloseTo(0.373362535, 6);
    expect(r.multipleRoots).toBe(false);
  });
  it('computes a simple one-year return on a 365-day basis', () => {
    const r = xirr([
      { date: '2021-01-01', amount: -1000 },
      { date: '2022-01-01', amount: 1100 },
    ]);
    expect(r.rate!).toBeCloseTo(0.1, 8);
  });
  it('handles losses and leap years', () => {
    const r = xirr([
      { date: '2020-01-01', amount: -1000 },
      { date: '2021-01-01', amount: 900 },
    ]);
    expect(r.rate!).toBeCloseTo(Math.pow(0.9, 365 / 366) - 1, 8);
  });
  it('handles SIP-style monthly contributions', () => {
    const flows = Array.from({ length: 12 }, (_, i) => ({ date: `2025-${String(i + 1).padStart(2, '0')}-01`, amount: -1000 }));
    flows.push({ date: '2026-01-01', amount: 12780 });
    const r = xirr(flows);
    expect(r.status).toBe('ok');
    expect(r.rate!).toBeGreaterThan(0.1);
    expect(r.rate!).toBeLessThan(0.14);
  });
  it('rejects invalid or insufficient cash flows', () => {
    expect(xirr([]).status).toBe('insufficient');
    expect(xirr([{ date: '2025-01-01', amount: -100 }]).status).toBe('insufficient');
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2025-06-01', amount: -50 }]).status).toBe('invalid');
    expect(xirr([{ date: 'not-a-date', amount: -100 }, { date: '2025-06-01', amount: 150 }]).status).toBe('invalid');
    expect(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2025-01-01', amount: 150 }]).status).toBe('insufficient');
  });
  it('detects multiple internal rates of return', () => {
    // Classic non-conventional pattern with two IRRs (10% and 20%).
    const r = xirr([
      { date: '2020-01-01', amount: -1000 },
      { date: '2020-12-31', amount: 2300 },
      { date: '2021-12-31', amount: -1320 },
    ]);
    expect(r.status).toBe('ok');
    expect(r.multipleRoots).toBe(true);
  });
  it('converges on extreme returns using the fallback', () => {
    const r = xirr([
      { date: '2025-01-01', amount: -100 },
      { date: '2025-12-01', amount: 900 },
    ]);
    expect(r.status).toBe('ok');
    expect(r.rate!).toBeGreaterThan(5);
  });
});

describe('time-weighted return', () => {
  it('separates contributions from performance (Modified Dietz)', () => {
    // Start ₹1,00,000; add ₹50,000 mid-period; end ₹1,60,000 → gain 10,000 on base 1,25,000.
    const d = modifiedDietz(100000, 160000, [{ amount: 50000, weight: 0.5 }]);
    expect(d.gain).toBe(10000);
    expect(d.ret!).toBeCloseTo(0.08, 10);
  });
  it('a pure contribution is not a return', () => {
    const d = modifiedDietz(100000, 150000, [{ amount: 50000, weight: 0.5 }]);
    expect(d.gain).toBe(0);
    expect(d.ret).toBe(0);
  });
  it('chains sub-period returns geometrically', () => {
    expect(chainReturns([0.1, -0.05, 0.02])!).toBeCloseTo(1.1 * 0.95 * 1.02 - 1, 12);
    expect(chainReturns([null, 0.1])!).toBeCloseTo(0.1, 12);
    expect(chainReturns([])).toBeNull();
  });
  it('only annualises spans of at least a year', () => {
    expect(annualise(0.21, 730)!).toBeCloseTo(0.1, 6);
    expect(annualise(0.05, 200)).toBeNull();
  });
});

describe('currency conversion and special assets', () => {
  const usd: Investment = { id: 1, name: 'US Stocks', categoryId: 1, currency: 'USD', unitType: 'currency', archived: false, sortOrder: 0, notes: null, inceptionDate: null };
  const gold: Investment = { ...usd, id: 2, name: 'Gold Coins', currency: 'INR', unitType: 'grams' };
  const snap = (usdInr: number | null, goldPerGram: number | null = null): Snapshot => ({ id: 1, date: '2023-10-20', usdInr, goldPerGram, notes: null, source: 'manual' });
  const val = (o: Partial<SnapshotValue>): SnapshotValue => ({ snapshotId: 1, investmentId: 1, invested: null, current: null, investedNative: null, currentNative: null, quantity: null, note: null, ...o });

  it('converts USD with the snapshot rate', () => {
    const r = resolveValue(usd, snap(83.5), val({ investedNative: 200, currentNative: 220 }));
    expect(r.complete).toBe(true);
    expect(r.invested).toBe(16700);
    expect(r.current).toBeCloseTo(18370, 2);
  });
  it('never adds USD into INR totals without a rate', () => {
    const r = resolveValue(usd, snap(null), val({ investedNative: 200, currentNative: 220 }));
    expect(r.complete).toBe(false);
    expect(r.issues).toContain('missing-fx');
    expect(r.current).toBeNull();
  });
  it('values grams only with an INR price or explicit value', () => {
    const noPrice = resolveValue(gold, snap(null), val({ investmentId: 2, quantity: 2.5 }));
    expect(noPrice.complete).toBe(false);
    expect(noPrice.issues).toEqual(['quantity-only', 'no-inr-cost']);
    const priced = resolveValue(gold, snap(null, 7000), val({ investmentId: 2, quantity: 2.5, invested: 11000 }));
    expect(priced.complete).toBe(true);
    expect(priced.current).toBeCloseTo(17500, 2);
  });
  it('treats a zero-gram holding as a genuine zero', () => {
    const r = resolveValue(gold, snap(null), val({ investmentId: 2, quantity: 0 }));
    expect(r.complete).toBe(true);
    expect(r.invested).toBe(0);
  });
});
