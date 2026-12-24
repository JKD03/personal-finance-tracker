import { AnimatePresence, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/store';
import type { AssetSummary, Model, Point } from '../lib/finance/portfolio';
import { formatDate, formatINR, formatINRCompact, formatMonth, formatPct } from '../lib/format';
import { Badge, Card, Delta, Notice, PageHeader, Segmented, SectionTitle, Tip } from '../components/ui/primitives';
import { Dot, Stat, XirrValue } from '../components/shared';
import { EChart } from '../components/charts/EChart';
import { barCompareOption, compareOption, mixOption, singleLineOption, waterfallOption, flowsOption, growthOption, monthlyOption, SERIES_COLORS } from '../components/charts/options';
import { cn } from '../components/ui/cn';
import { chainReturns } from '../lib/finance/returns';
import { navigate } from '../lib/router';

type Section = 'overview' | 'monthly' | 'compare' | 'returns' | 'xirr' | 'trends';

export default function Analytics({ param }: { param: string | null }) {
  const initial: Section = param?.startsWith('compare') ? 'compare' : (['overview', 'monthly', 'compare', 'returns', 'xirr', 'trends'].includes(param ?? '') ? (param as Section) : 'overview');
  const [section, setSection] = useState<Section>(initial);
  useEffect(() => {
    setSection(initial);
  }, [param]); // eslint-disable-line react-hooks/exhaustive-deps
  const preselect = param?.startsWith('compare:') ? param.slice(8).split(',').map(Number).filter(Boolean) : null;
  const { model } = useApp();

  return (
    <div>
      <PageHeader eyebrow="Analytics" title="Performance, properly measured" subtitle="Market gains are separated from the money you add or withdraw, using time-weighted (Modified Dietz) returns between snapshots." />
      <div className="mb-6">
        <Segmented
          value={section}
          onChange={(s) => { setSection(s); navigate('analytics', s); }}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'monthly', label: 'Monthly' },
            { value: 'compare', label: 'Comparison' },
            { value: 'returns', label: 'Returns' },
            { value: 'xirr', label: 'XIRR' },
            { value: 'trends', label: 'Trends' },
          ]}
        />
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={section} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
          {section === 'overview' && <OverviewSection m={model} />}
          {section === 'monthly' && <MonthlySection m={model} />}
          {section === 'compare' && <CompareSection m={model} preselect={preselect} />}
          {section === 'returns' && <ReturnsSection m={model} />}
          {section === 'xirr' && <XirrSection m={model} />}
          {section === 'trends' && <TrendsSection m={model} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function OverviewSection({ m }: { m: Model }) {
  const totalGain = m.periods.reduce((s, p) => s + p.gain, 0);
  const totalIn = m.periods.reduce((s, p) => s + p.contributions, 0);
  const totalOut = m.periods.reduce((s, p) => s + p.withdrawals, 0);
  const growth = useMemo(() => growthOption(m.totals, { showProfit: true }), [m.totals]);
  const flows = useMemo(() => flowsOption(m.periods), [m.periods]);
  const first = m.totals[0];
  const lt = m.latestTotals;
  const valueChange = (lt?.current ?? 0) - (first?.current ?? 0);
  const unattributed = Math.round(valueChange - (totalIn - totalOut) - totalGain);
  const bridge = useMemo(
    () =>
      first && lt
        ? waterfallOption([
            { name: formatDate(first.snapshot.date), value: first.current, total: true },
            { name: 'New money', value: totalIn, tone: 'money' as const },
            ...(totalOut ? [{ name: 'Withdrawn', value: -totalOut, tone: 'money' as const }] : []),
            { name: 'Market gain', value: totalGain },
            ...(Math.abs(unattributed) >= 1 ? [{ name: 'Missing data', value: unattributed, tone: 'muted' as const }] : []),
            { name: 'Today', value: lt.current, total: true },
          ])
        : {},
    [m], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-6 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Time-weighted return" value={<Delta value={m.twr.cumulative}>{formatPct(m.twr.cumulative, { sign: true })}</Delta>} sub={`${m.twr.spanDays} days`} />
        <Stat label="Annualised TWR" value={m.twr.annualised !== null ? <Delta value={m.twr.annualised}>{formatPct(m.twr.annualised, { sign: true })}</Delta> : '—'} sub={m.twr.annualised === null ? 'Needs a year of history' : 'Per year'} />
        <Stat label="Portfolio XIRR" value={<XirrValue x={m.xirr} compact />} sub={m.xirr.kind === 'estimated' ? 'Estimated' : m.xirr.kind === 'exact' ? 'Exact' : 'Unavailable'} />
        <Stat label="Market gain since tracking" value={<Delta value={totalGain}>{formatINR(totalGain, { sign: true })}</Delta>} sub={first ? `Since ${formatDate(first.snapshot.date)}` : undefined} />
        <Stat label="New money added" value={formatINR(totalIn)} sub="Inferred from invested amounts" />
        <Stat label="Withdrawn" value={formatINR(totalOut)} sub={lt && first ? `Value ${formatINRCompact(first.current)} → ${formatINRCompact(lt.current)}` : undefined} />
      </Card>
      <Notice>
        Value growth = new money + market gain. Since {first ? formatDate(first.snapshot.date) : 'your first snapshot'}, your portfolio value changed by {formatINR(valueChange, { sign: true })}: {formatINR(totalIn - totalOut, { sign: true })} came from contributions and {formatINR(totalGain, { sign: true })} from market performance.
        {Math.abs(unattributed) >= 1 && <> The remaining {formatINR(unattributed, { sign: true })} belongs to holdings with a missing value in some periods, so it cannot be split reliably (see History → Data checks).</>}
      </Notice>
      <Card className="p-6">
        <SectionTitle title="What built your portfolio" subtitle="From your first valuation to the latest" />
        <EChart option={bridge} height={330} label="Waterfall from first valuation to today" />
      </Card>
      <Card className="p-6">
        <SectionTitle title="Value, invested and profit" subtitle="Every recorded snapshot" />
        <EChart option={growth} height={360} />
      </Card>
      <Card className="p-6">
        <SectionTitle title="Contributions vs. performance" subtitle="Per snapshot period: new money, withdrawals and market gain" />
        <EChart option={flows} height={300} />
      </Card>
    </div>
  );
}

function MonthlySection({ m }: { m: Model }) {
  const opt = useMemo(() => monthlyOption(m.months), [m.months]);
  const valid = m.months.filter((x) => x.ret !== null);
  const bestAbs = [...valid].sort((a, b) => b.gain - a.gain)[0];
  const bestPct = [...valid].sort((a, b) => b.ret! - a.ret!)[0];
  const worst = [...valid].sort((a, b) => a.ret! - b.ret!)[0];
  if (!m.months.length) return <Notice>Monthly analytics need at least two snapshots.</Notice>;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <HighlightCard label="Best month by profit" month={bestAbs?.month} main={formatINR(bestAbs?.gain ?? null, { sign: true })} sub={formatPct(bestAbs?.ret ?? null, { sign: true })} tone="pos" />
        <HighlightCard label="Best month by return" month={bestPct?.month} main={formatPct(bestPct?.ret ?? null, { sign: true })} sub={formatINR(bestPct?.gain ?? null, { sign: true })} tone="pos" />
        <HighlightCard label="Worst month" month={worst?.month} main={formatPct(worst?.ret ?? null, { sign: true })} sub={formatINR(worst?.gain ?? null, { sign: true })} tone={worst && worst.ret! < 0 ? 'neg' : 'neutral'} />
      </div>
      <Card className="p-6">
        <SectionTitle title="Monthly market gain" subtitle="Each snapshot period is attributed to the month it ends in. Two snapshots in one month are chained." />
        <EChart option={opt} height={300} />
      </Card>
      <ReturnCalendar m={m} />
      <Card className="overflow-hidden">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
              {['Month', 'Market gain', 'Return (TWR)', 'New investments', 'Withdrawals', 'Value at month end', 'Snapshots'].map((h, i) => (
                <th key={h} className={cn('h-10 px-5 font-medium', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...m.months].reverse().map((x) => (
              <tr key={x.month} className="border-b border-line/60">
                <td className="h-11 px-5 font-medium">{formatMonth(x.month)}</td>
                <td className="num px-5 text-right"><Delta value={x.gain}>{formatINR(x.gain, { sign: true })}</Delta></td>
                <td className="num px-5 text-right"><Delta value={x.ret}>{formatPct(x.ret, { sign: true })}</Delta></td>
                <td className="num px-5 text-right">{formatINR(x.contributions)}</td>
                <td className="num px-5 text-right">{formatINR(x.withdrawals)}</td>
                <td className="num px-5 text-right">{formatINR(x.endValue)}</td>
                <td className="num px-5 text-right text-ink2">{x.periods}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <PeriodsTable m={m} />
    </div>
  );
}

/** Year by month grid of time-weighted returns. */
function ReturnCalendar({ m }: { m: Model }) {
  const byMonth = new Map(m.months.map((x) => [x.month, x]));
  const years = [...new Set(m.months.map((x) => x.month.slice(0, 4)))];
  const top = Math.max(0.001, ...m.months.map((x) => Math.abs(x.ret ?? 0)));
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return (
    <Card className="p-6">
      <SectionTitle title="Return calendar" subtitle="Time-weighted return for the period ending in each month. Blank months have no snapshot." />
      <div className="thin-scroll overflow-x-auto p-1">
        <div className="grid min-w-[760px] grid-cols-[52px_repeat(12,minmax(0,1fr))] gap-1.5">
          <span />
          {names.map((n) => <span key={n} className="text-center text-[12px] text-ink2">{n}</span>)}
          {years.map((y) => [
            <span key={y} className="self-center text-[13px] font-semibold">{y}</span>,
            ...names.map((n, i) => {
              const x = byMonth.get(`${y}-${String(i + 1).padStart(2, '0')}`);
              const r = x?.ret ?? null;
              return (
                <Tip key={y + n} content={x ? `${formatMonth(x.month)}: ${formatINR(x.gain, { sign: true })}` : null}>
                  <div className={cn('num flex h-14 items-center justify-center rounded-[14px] text-[12.5px] font-semibold transition-transform duration-300', r === null ? 'bg-bg3' : 'lg-btn hover:scale-110')} style={r === null ? undefined : { background: `rgb(var(${r >= 0 ? '--pos' : '--neg'}) / ${0.12 + 0.42 * (Math.abs(r) / top)})` }}>
                    {r === null ? '' : formatPct(r, { sign: true, decimals: 1 })}
                  </div>
                </Tip>
              );
            }),
          ])}
        </div>
      </div>
    </Card>
  );
}

function PeriodsTable({ m }: { m: Model }) {
  const nameById = new Map(m.assets.map((a) => [a.investment.id, a.investment.name]));
  return (
    <Card className="overflow-hidden">
      <div className="p-6 pb-3">
        <SectionTitle className="mb-0" title="Snapshot periods" subtitle="Contribution timing is unknown between snapshots, so flows are assumed mid-period (Modified Dietz)." />
      </div>
      <div className="thin-scroll overflow-x-auto">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead>
            <tr className="border-y border-line bg-bg3 text-[12px] text-ink2">
              {['Period', 'Days', 'Start value', 'Net contributions', 'Market gain', 'End value', 'Return'].map((h, i) => (
                <th key={h} className={cn('h-9 px-5 font-medium', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...m.periods].reverse().map((p) => (
              <tr key={p.to} className="border-b border-line/60">
                <td className="num h-10 px-5">
                  {formatDate(p.from)} → {formatDate(p.to)}
                  {p.excludedIds.length > 0 && <Badge tone="warn" className="ml-2">excl. {p.excludedIds.map((id) => nameById.get(id)).join(', ')}</Badge>}
                </td>
                <td className="num px-5 text-right text-ink2">{p.days}</td>
                <td className="num px-5 text-right">{formatINR(p.startValue)}</td>
                <td className="num px-5 text-right">{formatINR(p.netFlow, { sign: true })}</td>
                <td className="num px-5 text-right"><Delta value={p.gain}>{formatINR(p.gain, { sign: true })}</Delta></td>
                <td className="num px-5 text-right">{formatINR(p.endValue)}</td>
                <td className="num px-5 text-right font-medium"><Delta value={p.ret}>{formatPct(p.ret, { sign: true })}</Delta></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function HighlightCard({ label, month, main, sub, tone }: { label: string; month?: string; main: string; sub: string; tone: 'pos' | 'neg' | 'neutral' }) {
  return (
    <Card className="p-5">
      <div className="text-[12.5px] font-medium text-ink2">{label}</div>
      <div className="mt-2 text-[22px] font-semibold tracking-[-0.02em]">{month ? formatMonth(month) : '—'}</div>
      <div className={cn('num mt-1 text-[14px] font-medium', tone === 'pos' ? 'text-pos' : tone === 'neg' ? 'text-neg' : 'text-ink2')}>
        {main} <span className="font-normal text-ink2">· {sub}</span>
      </div>
    </Card>
  );
}

// ---- Comparison ----
interface Series {
  key: string;
  name: string;
  color: string;
  points: Point[];
  invested: number | null;
  current: number | null;
  profit: number | null;
  absReturn: number | null;
  twr: number | null;
  allocation: number | null;
  asset?: AssetSummary;
}

function categorySeries(m: Model): Series[] {
  const byCat = new Map<number, AssetSummary[]>();
  for (const a of m.assets) {
    const k = a.investment.categoryId;
    if (!byCat.has(k)) byCat.set(k, []);
    byCat.get(k)!.push(a);
  }
  return [...byCat.entries()]
    .map(([catId, assets]) => {
      const cat = m.categoryById.get(catId);
      const points: Point[] = m.snapshots
        .map((s): Point | null => {
          const ps = assets.map((a) => a.points.find((p) => p.snapshotId === s.id)).filter((p): p is Point => !!p && p.complete);
          if (!ps.length) return null;
          const invested = ps.reduce((x, p) => x + p.invested!, 0);
          const current = ps.reduce((x, p) => x + p.current!, 0);
          return { snapshotId: s.id, date: s.date, invested, current, complete: true, quantity: null, investedNative: null, currentNative: null, issues: [], raw: null as never } as Point;
        })
        .filter((p): p is Point => !!p);
      const last = m.latest ? points.find((p) => p.snapshotId === m.latest!.id) ?? null : null;
      const rets: (number | null)[] = [];
      for (let i = 1; i < points.length; i++) {
        const cf = points[i].invested! - points[i - 1].invested!;
        const base = points[i - 1].current! + cf / 2;
        rets.push(base > 0 ? (points[i].current! - points[i - 1].current! - cf) / base : null);
      }
      return {
        key: `c${catId}`,
        name: cat?.name ?? 'Other',
        color: cat?.color ?? '#8E8E93',
        points,
        invested: last?.invested ?? null,
        current: last?.current ?? null,
        profit: last ? last.current! - last.invested! : null,
        absReturn: last && last.invested! > 0 ? (last.current! - last.invested!) / last.invested! : null,
        twr: chainReturns(rets),
        allocation: last && m.latestTotals?.current ? last.current! / m.latestTotals.current : null,
      };
    })
    .filter((s) => s.points.length);
}

function CompareSection({ m, preselect }: { m: Model; preselect: number[] | null }) {
  const [mode, setMode] = useState<'investments' | 'categories'>('investments');
  const [metric, setMetric] = useState<'current' | 'profit' | 'absReturn' | 'invested'>('absReturn');
  const candidates = m.assets.filter((a) => a.points.some((p) => p.complete));
  const defaultSel = preselect?.length ? preselect.slice(0, SERIES_COLORS.length) : [...candidates].sort((a, b) => (b.current ?? 0) - (a.current ?? 0)).slice(0, 4).map((a) => a.investment.id);
  const [sel, setSel] = useState<number[]>(defaultSel);
  const cats = useMemo(() => categorySeries(m), [m]);
  const [catSel, setCatSel] = useState<string[]>(() => cats.slice(0, 5).map((c) => c.key));

  const series: Series[] =
    mode === 'investments'
      ? sel.map((id) => m.assetById.get(id)).filter((a): a is AssetSummary => !!a).map((a) => ({ key: String(a.investment.id), name: a.investment.name, color: '', points: a.points, invested: a.invested, current: a.current, profit: a.profit, absReturn: a.absReturn, twr: a.twr, allocation: a.allocation, asset: a }))
      : cats.filter((c) => catSel.includes(c.key));
  // A holding keeps its colour while selected, whatever else is added or removed.
  const slots = useRef(new Map<number, number>());
  for (const id of [...slots.current.keys()]) if (!sel.includes(id)) slots.current.delete(id);
  for (const id of sel)
    if (!slots.current.has(id)) {
      const used = new Set(slots.current.values());
      slots.current.set(id, SERIES_COLORS.findIndex((_, k) => !used.has(k)));
    }
  const colored = series.map((s) => ({ ...s, color: mode === 'categories' ? s.color : SERIES_COLORS[slots.current.get(Number(s.key))!] }));
  const option = useMemo(
    () => compareOption(colored.map((s) => ({ investment: { name: s.name }, points: s.points }) as unknown as AssetSummary), metric, colored.map((s) => s.color)),
    [colored.map((s) => s.key).join(), metric, mode], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const totalProfit = m.latestTotals?.profit ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'investments', label: 'Investments' }, { value: 'categories', label: 'Categories' }]} />
        <Segmented size="sm" value={metric} onChange={setMetric} options={[{ value: 'absReturn', label: 'Return %' }, { value: 'profit', label: 'Profit ₹' }, { value: 'current', label: 'Value' }, { value: 'invested', label: 'Invested' }]} />
      </div>
      <div className="flex flex-wrap gap-2">
        {(mode === 'investments' ? candidates.map((a) => ({ key: String(a.investment.id), name: a.investment.name })) : cats.map((c) => ({ key: c.key, name: c.name }))).map((c) => {
          const on = mode === 'investments' ? sel.includes(Number(c.key)) : catSel.includes(c.key);
          return (
            <button
              key={c.key}
              onClick={() => (mode === 'investments' ? setSel((s) => (on ? s.filter((x) => x !== Number(c.key)) : s.length < SERIES_COLORS.length ? [...s, Number(c.key)] : s)) : setCatSel((s) => (on ? s.filter((x) => x !== c.key) : [...s, c.key])))}
              className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors', on ? 'lg-btn lg-tint [--tint:#0066d6]' : 'lg-btn text-ink2 hover:text-ink')}
            >
              {on && <Check className="h-3.5 w-3.5" />} {c.name}
            </button>
          );
        })}
      </div>
      {colored.length < 2 ? (
        <Notice>Select two or more {mode} to compare.</Notice>
      ) : (
        <>
          <Card className="p-6">
            <SectionTitle title="Historical growth" subtitle={metric === 'absReturn' ? 'Absolute return on invested capital at each snapshot' : metric === 'profit' ? 'Profit in rupees at each snapshot' : metric === 'current' ? 'Market value at each snapshot' : 'Cumulative invested amount'} />
            <EChart option={option} height={340} />
          </Card>
          <Card className="overflow-hidden">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
                  {['', 'Invested', 'Current value', 'Profit', 'Absolute return', 'Time-weighted', mode === 'investments' ? 'XIRR' : '', 'Share of profit', 'Allocation'].map((h, i) => (
                    <th key={i} className={cn('h-10 px-4 font-medium', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {colored.map((s) => (
                  <tr key={s.key} className="border-b border-line/60">
                    <td className="h-12 px-4"><span className="flex items-center gap-2.5 font-medium"><Dot color={s.color} />{s.name}</span></td>
                    <td className="num px-4 text-right">{formatINR(s.invested)}</td>
                    <td className="num px-4 text-right font-medium">{formatINR(s.current)}</td>
                    <td className="num px-4 text-right"><Delta value={s.profit}>{formatINR(s.profit, { sign: true })}</Delta></td>
                    <td className="num px-4 text-right"><Delta value={s.absReturn}>{formatPct(s.absReturn, { sign: true })}</Delta></td>
                    <td className="num px-4 text-right"><Delta value={s.twr}>{formatPct(s.twr, { sign: true })}</Delta></td>
                    <td className="num px-4 text-right">{s.asset ? <XirrValue x={s.asset.xirr} compact /> : ''}</td>
                    <td className="num px-4 text-right">{s.profit !== null && totalProfit ? formatPct(s.profit / totalProfit, { decimals: 1 }) : '—'}</td>
                    <td className="num px-4 text-right">{formatPct(s.allocation, { decimals: 1 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}

function ReturnsSection({ m }: { m: Model }) {
  const rows = m.assets.filter((a) => a.latest?.complete && (a.invested ?? 0) > 0);
  const pctOpt = useMemo(() => barCompareOption(rows.map((a) => ({ name: a.investment.name, value: a.absReturn })), 'pct'), [rows.map((a) => a.investment.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const inrOpt = useMemo(() => barCompareOption(rows.map((a) => ({ name: a.investment.name, value: a.profit })), 'inr'), [rows.map((a) => a.investment.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = Math.max(220, rows.length * 34 + 30);
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card className="p-6">
        <SectionTitle title="Absolute return" subtitle={`On invested capital · ${formatDate(m.latest?.date)}`} />
        <EChart option={pctOpt} height={h} />
      </Card>
      <Card className="p-6">
        <SectionTitle title="Profit in rupees" subtitle="Current value − invested" />
        <EChart option={inrOpt} height={h} />
      </Card>
    </div>
  );
}

function XirrSection({ m }: { m: Model }) {
  const rows = [...m.assets].filter((a) => a.points.length).sort((a, b) => (b.xirr.rate ?? -Infinity) - (a.xirr.rate ?? -Infinity));
  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
          <div>
            <div className="text-[12.5px] font-medium text-ink2">Portfolio XIRR</div>
            <div className="mt-1 text-[34px] font-semibold tracking-[-0.03em]"><XirrValue x={m.xirr} /></div>
            <div className="mt-1 text-[12.5px] text-ink2">{m.xirr.flows.length} cash flows over {m.xirr.spanDays} days</div>
          </div>
          <div className="space-y-2 text-[13px] leading-relaxed text-ink2">
            <p><b className="text-ink">How it is calculated.</b> XIRR is the annual rate that makes the present value of all cash flows zero. Money invested is negative; withdrawals, income and the latest valuation are positive. It is solved with Newton–Raphson and falls back to bisection.</p>
            <p><b className="text-ink">Why most figures are estimates.</b> Snapshots record cumulative invested amounts, not dated transactions. finance_tracker treats each holding's value at its first snapshot as the starting investment and assumes contributions happened mid-way between snapshots. Results are labelled <Badge>Estimated</Badge>. Add dated transactions in an investment's ledger (or an estimated start date) for exact or since-inception figures.</p>
          </div>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-line bg-bg3 text-[12px] text-ink2">
              {['Investment', 'XIRR', 'Basis', 'Method', 'Span', 'Cash flows', 'Notes'].map((h, i) => (
                <th key={h} className={cn('h-10 px-4 font-medium', i === 0 || i === 6 ? 'text-left' : 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.investment.id} className="border-b border-line/60 align-top">
                <td className="px-4 py-3"><span className="flex items-center gap-2.5 font-medium"><Dot color={a.category?.color ?? '#8E8E93'} />{a.investment.name}</span></td>
                <td className="num px-4 py-3 text-right"><XirrValue x={a.xirr} compact /></td>
                <td className="px-4 py-3 text-right"><Badge tone={a.xirr.kind === 'exact' ? 'pos' : a.xirr.kind === 'estimated' ? 'neutral' : 'warn'}>{a.xirr.kind === 'exact' ? 'Exact' : a.xirr.kind === 'estimated' ? 'Estimated' : 'Unavailable'}</Badge></td>
                <td className="px-4 py-3 text-right text-ink2">{a.xirr.method === 'ledger' ? 'Ledger' : a.xirr.method === 'inception' ? 'Start date' : a.xirr.method === 'tracked' ? 'Snapshots' : '—'}</td>
                <td className="num px-4 py-3 text-right text-ink2">{a.xirr.spanDays ? `${a.xirr.spanDays} d` : '—'}</td>
                <td className="num px-4 py-3 text-right text-ink2">{a.xirr.flows.length || '—'}</td>
                <td className="max-w-[360px] px-4 py-3 text-[12.5px] text-ink2">{a.xirr.kind === 'unavailable' ? a.xirr.reason : a.xirr.multipleRoots ? 'Multiple solutions exist; the rate closest to zero is shown.' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function TrendsSection({ m }: { m: Model }) {
  const [unit, setUnit] = useState<'share' | 'inr'>('share');
  const mix = useMemo(() => {
    const rows = categorySeries(m).map((c) => ({ label: c.name, color: c.color, values: m.snapshots.map((s) => c.points.find((p) => p.snapshotId === s.id)?.current ?? 0) }));
    return rows.filter((r) => r.values.some((v) => v > 0)).sort((a, b) => b.values[b.values.length - 1] - a.values[a.values.length - 1]);
  }, [m]);
  const mixOpt = useMemo(() => mixOption(m.snapshots.map((s) => s.date), mix, unit === 'share'), [m, mix, unit]);
  const profit = useMemo(() => singleLineOption(m.totals.map((x) => [x.snapshot.date, x.profit]), 'inr'), [m]);
  const ret = useMemo(() => singleLineOption(m.totals.map((x) => [x.snapshot.date, x.absReturn]), 'pct', '#0A9C8C'), [m]);
  const sparks = useMemo(
    () =>
      m.assets
        .map((a) => ({ a, pts: a.points.filter((p) => p.complete && p.invested! > 0) }))
        .filter((x) => x.pts.length > 1)
        .sort((x, y) => (y.a.profit ?? 0) - (x.a.profit ?? 0))
        .map((x) => ({ a: x.a, option: singleLineOption(x.pts.map((p) => [p.date, p.current! - p.invested!]), 'inr', x.a.category?.color, true) })),
    [m],
  );
  return (
    <div className="space-y-6">
      <Card className="p-6">
        <SectionTitle title="How your mix has changed" subtitle="Holdings valued in rupees, by category" right={<Segmented size="sm" value={unit} onChange={setUnit} options={[{ value: 'share', label: 'Share' }, { value: 'inr', label: 'Rupees' }]} />} />
        <EChart option={mixOpt} height={360} label="Category mix over time" />
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px]">
          {mix.map((r) => <span key={r.label} className="flex items-center gap-2"><Dot color={r.color} />{r.label}</span>)}
        </div>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <SectionTitle title="Profit" subtitle="Current value minus invested" />
          <EChart option={profit} height={260} label="Profit over time" />
        </Card>
        <Card className="p-6">
          <SectionTitle title="Absolute return" subtitle="Profit as a share of invested money" />
          <EChart option={ret} height={260} label="Absolute return over time" />
        </Card>
      </div>
      <SectionTitle title="Profit by investment" subtitle="Each chart uses its own scale, so compare the shapes and read the figures" className="!mb-0 pt-2" />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {sparks.map(({ a, option }) => (
          <Card key={a.investment.id} data-tilt role="link" tabIndex={0} onClick={() => navigate('portfolio', a.investment.id)} onKeyDown={(e) => e.key === 'Enter' && navigate('portfolio', a.investment.id)} className="cursor-pointer p-5">
            <div className="flex items-center gap-2 text-[13.5px] font-medium"><Dot color={a.category?.color ?? '#8E8E93'} /><span className="truncate">{a.investment.name}</span></div>
            <div className="mt-1 flex items-baseline gap-2">
              <Delta value={a.profit} className="text-[20px] font-semibold tracking-[-0.02em]">{formatINR(a.profit, { sign: true })}</Delta>
              <span className="num text-[12.5px] text-ink2">{formatPct(a.absReturn, { sign: true })}</span>
            </div>
            <EChart option={option} height={90} label={`${a.investment.name} profit over time`} />
          </Card>
        ))}
      </div>
    </div>
  );
}
