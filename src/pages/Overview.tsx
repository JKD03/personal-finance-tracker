import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Lightbulb, PenLine, Sparkles, TrendingDown, TrendingUp, AlertTriangle, Minus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { navigate } from '../lib/router';
import { addDaysISO, formatDate, formatGrams, formatINR, formatMonth, formatPct, formatUSD } from '../lib/format';
import { buildInsights } from '../lib/finance/insights';
import type { AssetSummary } from '../lib/finance/portfolio';
import { AnimatedNumber, Card, jelly, Delta, Notice, Segmented, SectionTitle, Tip, useMotionOK } from '../components/ui/primitives';
import { Dot, GlassPill, GlassTray, SnapshotPicker, useModelAsOf, XirrValue } from '../components/shared';
import { AssetDrops } from '../components/AssetDrops';
import { TimeScrubber } from '../components/TimeScrubber';
import { EChart } from '../components/charts/EChart';
import { donutOption, growthOption, monthlyOption } from '../components/charts/options';
import { cn } from '../components/ui/cn';

const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } };
const reveal = { variants: { hidden: { opacity: 0, y: 46, scale: 0.97 }, show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring' as const, stiffness: 170, damping: 22 } } }, initial: 'hidden', whileInView: 'show', viewport: { once: true, amount: 0.02 } };
const rise = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 300, damping: 30 } } };

export default function Overview() {
  const { dataset, auth } = useApp();
  const [asOf, setAsOf] = useState<string | null>(null);
  const m = useModelAsOf(dataset, asOf);
  const insights = useMemo(() => buildInsights(m), [m]);
  const ok = useMotionOK();
  const [drop, setDrop] = useState<string | null>(null);
  const picked = m.allocationByCategory.find((x) => x.key === drop) ?? null;
  const newest = useMemo(() => dataset.snapshots.map((x) => x.date).sort().at(-1), [dataset.snapshots]);
  const pickDate = (d: string) => setAsOf(d === newest ? null : d);
  const [range, setRange] = useState<'6m' | '1y' | 'all'>('all');
  const [allocMode, setAllocMode] = useState<'current' | 'invested'>('current');

  const lt = m.latestTotals!;
  const pt = m.previousTotals;
  const lastPeriod = m.periods.at(-1);
  const startDate = range === 'all' || !m.latest ? undefined : addDaysISO(m.latest.date, range === '6m' ? -183 : -365);
  const growth = useMemo(() => growthOption(m.totals, { startDate }), [m.totals, startDate]);
  const donut = useMemo(() => donutOption(m.allocationByCategory, allocMode), [m.allocationByCategory, allocMode]);
  const monthly = useMemo(() => monthlyOption(m.months), [m.months]);

  const ranked = m.assets.filter((a) => a.latest?.complete && (a.invested ?? 0) > 0 && a.absReturn !== null).sort((a, b) => b.absReturn! - a.absReturn!);
  const top = ranked.slice(0, 5);
  const bottom = [...ranked].reverse().slice(0, 5);
  const monthsWithRet = m.months.filter((x) => x.ret !== null);
  const bestMonth = [...monthsWithRet].sort((a, b) => b.gain - a.gain)[0];
  const worstMonth = [...monthsWithRet].sort((a, b) => a.gain - b.gain)[0];
  const excludedUsd = lt.usdCurrent > 0 && lt.excluded.some((e) => e.reason === 'missing-fx');
  const excludedGrams = lt.grams > 0 && lt.excluded.some((e) => e.reason === 'quantity-only' || e.reason === 'no-inr-cost');

  const kpis = [
    { label: 'Total invested', value: lt.invested, fmt: (n: number | null) => formatINR(n), sub: pt ? <span>{formatINR(lt.invested - pt.invested, { sign: true })} new money since {formatDate(pt.snapshot.date, 'short')}</span> : 'Cost basis of INR holdings', change: null },
    { label: 'Net profit', value: lt.profit, fmt: (n: number | null) => formatINR(n, { sign: true }), sub: pt ? <Delta value={lt.profit - pt.profit}>{formatINR(lt.profit - pt.profit, { sign: true })} vs previous</Delta> : 'Current value − invested', change: pt ? lt.profit - pt.profit : null, tone: lt.profit },
    { label: 'Absolute return', value: lt.absReturn, fmt: (n: number | null) => formatPct(n, { sign: true }), sub: pt && pt.absReturn !== null && lt.absReturn !== null ? <Delta value={lt.absReturn - pt.absReturn}>{formatPct(lt.absReturn - pt.absReturn, { sign: true }).replace('%', '')} pts vs previous</Delta> : 'Profit ÷ invested', change: pt && pt.absReturn !== null && lt.absReturn !== null ? lt.absReturn - pt.absReturn : null, tone: lt.absReturn },
  ];

  return (
    <motion.div variants={stagger} initial={ok ? 'hidden' : false} animate="show">
      {/* Hero: value, time scrubber and category drops */}
      <motion.div variants={rise}>
        <Card className="overflow-hidden !rounded-[40px] p-7 lg:p-9">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <h1 className="mb-5 text-[28px] font-semibold tracking-[-0.03em] text-ink">Hi, {auth?.name}</h1>
              <div className="text-[15px] font-medium text-ink2">{asOf ? `Portfolio value on ${formatDate(m.latest?.date)}` : 'Your portfolio value'}</div>
              <AnimatedNumber value={lt.current} format={(n) => formatINR(n)} className="mt-1 block text-[clamp(44px,5.6vw,84px)] font-semibold leading-[1.02] tracking-[-0.05em] text-ink" />
              <div className="mt-3 text-[15px] text-ink2">
                {pt ? <><Delta value={lt.current - pt.current} className="font-semibold">{formatINR(lt.current - pt.current, { sign: true })}</Delta> since {formatDate(pt.snapshot.date)}</> : 'Your first snapshot'}
              </div>
              <div className="mt-7"><TimeScrubber snapshots={dataset.snapshots} value={m.latest?.date ?? null} onChange={pickDate} /></div>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <GlassTray>
                  <GlassPill>
                    <SnapshotPicker snapshots={dataset.snapshots} value={m.latest?.date ?? null} onChange={pickDate} />
                  </GlassPill>
                  <GlassPill>
                    <button onClick={() => navigate('entry')} className="flex h-full items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-ink">
                      <PenLine className="h-4 w-4" strokeWidth={2} /> Update figures
                    </button>
                  </GlassPill>
                </GlassTray>
              </div>
            </div>
            <div className="min-w-0">
              <AssetDrops slices={m.allocationByCategory} selected={drop} onSelect={setDrop} />
              <div className="mt-3 flex h-10 items-center justify-center text-[13px] text-ink2" aria-live="polite">
                {picked ? (
                  <motion.div key={picked.key} initial={ok ? { opacity: 0, scale: 0.8 } : false} animate={{ opacity: 1, scale: 1 }} transition={jelly} className="lg-btn num flex h-9 items-center gap-2 rounded-full px-4">
                    <Dot color={picked.color} /> <b className="font-semibold text-ink">{picked.label}</b> {formatINR(picked.current)} <Delta value={picked.current - picked.invested}>{formatINR(picked.current - picked.invested, { sign: true })}</Delta>
                  </motion.div>
                ) : 'Drag the drops, or pick one to see its value'}
              </div>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* KPIs */}
      <motion.div variants={rise} className="mt-5 grid grid-cols-2 gap-5 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label} data-tilt className="p-6">
            <div className="text-[13px] font-medium text-ink2">{k.label}</div>
            <div className="mt-2 flex items-baseline gap-2">
              <AnimatedNumber value={k.value} format={k.fmt} className={cn('text-[32px] font-semibold leading-tight tracking-[-0.035em]', k.tone === undefined ? 'text-ink' : (k.tone ?? 0) >= 0 ? 'text-pos' : 'text-neg')} />
              {k.change !== null && k.change !== undefined && Math.abs(k.change) > 1e-9 && (k.change > 0 ? <ArrowUpRight className="h-4 w-4 text-pos" /> : <ArrowDownRight className="h-4 w-4 text-neg" />)}
            </div>
            <div className="mt-1.5 text-[12.5px] text-ink2">{k.sub}</div>
          </Card>
        ))}
        <Card data-tilt className="p-6">
          <div className="text-[13px] font-medium text-ink2">Portfolio XIRR</div>
          <div className="mt-2 text-[32px] font-semibold leading-tight tracking-[-0.035em]">
            <XirrValue x={m.xirr} compact />
          </div>
          <div className="mt-1.5 text-[12.5px] text-ink2">
            {m.xirr.kind === 'unavailable' ? m.xirr.reason : m.xirr.kind === 'estimated' ? <Tip content={m.xirr.reason}><span className="cursor-help underline decoration-dotted underline-offset-2">Estimated, annualised</span></Tip> : 'Exact, from your ledger'}
          </div>
        </Card>
      </motion.div>

      {(excludedUsd || excludedGrams) && (
        <motion.div variants={rise} className="mt-4">
          <Notice
            title="Some holdings are tracked but not included in INR totals"
            action={<button onClick={() => navigate('settings', 'rates')} className="shrink-0 text-[13px] font-medium text-accent hover:underline">Add valuations</button>}
          >
            {[excludedUsd ? `US holdings worth ${formatUSD(lt.usdCurrent)} need a USD→INR rate for ${formatDate(m.latest?.date)}` : '', excludedGrams ? `${formatGrams(lt.grams)} of gold needs an INR value or gold price` : ''].filter(Boolean).join(' · ')}. Nothing is converted with invented rates.
          </Notice>
        </motion.div>
      )}

      {/* Growth */}
      <motion.div {...reveal}>
        <Card className="mt-6 p-6">
          <SectionTitle
            title="Portfolio growth"
            subtitle={`${m.totals.length} valuations · ${formatDate(m.snapshots[0]?.date)} – ${formatDate(m.latest?.date)}`}
            right={<Segmented size="sm" value={range} onChange={setRange} options={[{ value: '6m', label: '6M' }, { value: '1y', label: '1Y' }, { value: 'all', label: 'All' }]} />}
          />
          <EChart option={growth} height={380} />
        </Card>
      </motion.div>

      {/* Allocation + Monthly */}
      <motion.div {...reveal} className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card className="p-6">
          <SectionTitle title="Asset allocation" subtitle={`By ${allocMode === 'current' ? 'current value' : 'invested amount'}`} right={<Segmented size="sm" value={allocMode} onChange={setAllocMode} options={[{ value: 'current', label: 'Value' }, { value: 'invested', label: 'Invested' }]} />} />
          <div className="grid items-center gap-6 sm:grid-cols-[250px_minmax(0,1fr)]">
            <div className="relative mx-auto w-full max-w-[270px]">
              <EChart option={donut} height={250} label="Share of portfolio by category" highlight={picked?.label ?? null} onHover={(n) => setDrop(m.allocationByCategory.find((x) => x.label === n)?.key ?? null)} />
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <motion.div key={picked?.key ?? 'all'} initial={ok ? { opacity: 0, scale: 0.86 } : false} animate={{ opacity: 1, scale: 1 }} transition={jelly} className="w-[130px]">
                  <div className="truncate text-[12px] text-ink2">{picked?.label ?? (allocMode === 'current' ? 'Total value' : 'Total invested')}</div>
                  <div className="num text-[19px] font-semibold tracking-[-0.02em]">{formatINR(picked ? (allocMode === 'current' ? picked.current : picked.invested) : allocMode === 'current' ? lt.current : lt.invested)}</div>
                  {picked && <div className="num text-[12px] text-ink2">{formatPct(allocMode === 'current' ? picked.currentShare : picked.investedShare, { decimals: 1 })}</div>}
                </motion.div>
              </div>
            </div>
            <ul onMouseLeave={() => setDrop(null)}>
              {m.allocationByCategory.map((s) => {
                const share = allocMode === 'current' ? s.currentShare : s.investedShare;
                const most = Math.max(...m.allocationByCategory.map((x) => (allocMode === 'current' ? x.currentShare : x.investedShare)));
                return (
                  <li key={s.key} onMouseEnter={() => setDrop(s.key)} className={cn('rounded-[14px] px-2.5 py-1.5 text-[13px] transition-colors', drop === s.key && 'bg-bg2')}>
                    <div className="flex items-center gap-2.5">
                      <Dot color={s.color} />
                      <span className="min-w-0 flex-1 truncate text-ink">{s.label}</span>
                      <span className="num text-ink2">{formatPct(share, { decimals: 1 })}</span>
                      <span className="num w-[76px] text-right font-medium">{formatINR(allocMode === 'current' ? s.current : s.invested)}</span>
                    </div>
                    <div className="mt-1 h-[5px] overflow-hidden rounded-full bg-bg2">
                      <motion.div className="h-full rounded-full" style={{ background: s.color }} initial={ok ? { width: 0 } : false} animate={{ width: `${(share / most) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>
        <Card className="p-6">
          <SectionTitle title="Monthly performance" subtitle="Market gain only — new money is excluded" right={<button onClick={() => navigate('analytics', 'monthly')} className="text-[13px] font-medium text-accent hover:underline">Details</button>} />
          {m.months.length ? <EChart option={monthly} height={230} /> : <div className="py-12 text-center text-[13px] text-ink2">Needs at least two snapshots.</div>}
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line/70 pt-4 sm:grid-cols-3">
            <MiniStat label="Latest period gain" value={<Delta value={lastPeriod?.gain}>{formatINR(lastPeriod?.gain ?? null, { sign: true })}</Delta>} sub={lastPeriod ? `${formatDate(lastPeriod.from, 'short')} – ${formatDate(lastPeriod.to, 'short')}` : undefined} />
            <MiniStat label="Latest period return" value={<Delta value={lastPeriod?.ret}>{formatPct(lastPeriod?.ret ?? null, { sign: true })}</Delta>} sub="Time-weighted" />
            <MiniStat label="New investments" value={formatINR(lastPeriod?.contributions ?? null)} sub={lastPeriod?.withdrawals ? `${formatINR(lastPeriod.withdrawals)} withdrawn` : 'No withdrawals'} />
            <MiniStat label="Best month" value={bestMonth ? <span className="text-pos">{formatINR(bestMonth.gain, { sign: true })}</span> : '—'} sub={bestMonth ? `${formatMonth(bestMonth.month)} · ${formatPct(bestMonth.ret, { sign: true })}` : undefined} />
            <MiniStat label="Worst month" value={worstMonth ? <Delta value={worstMonth.gain}>{formatINR(worstMonth.gain, { sign: true })}</Delta> : '—'} sub={worstMonth ? `${formatMonth(worstMonth.month)} · ${formatPct(worstMonth.ret, { sign: true })}` : undefined} />
            <MiniStat label="Time-weighted return" value={<Delta value={m.twr.cumulative}>{formatPct(m.twr.cumulative, { sign: true })}</Delta>} sub={m.twr.annualised !== null ? `${formatPct(m.twr.annualised)} a year` : `Over ${m.twr.spanDays} days, not annualised`} />
          </div>
        </Card>
      </motion.div>

      {/* Performers */}
      <motion.div {...reveal} className="mt-6 grid gap-6 lg:grid-cols-2">
        <PerformerList title="Top performers" icon={<TrendingUp className="h-4 w-4 text-pos" />} items={top} />
        <PerformerList title="Weakest performers" icon={<TrendingDown className="h-4 w-4 text-neg" />} items={bottom} />
      </motion.div>

      {/* Insights */}
      <motion.div {...reveal}>
        <Card className="mt-6 p-6">
          <SectionTitle title={<span className="flex items-center gap-2"><Sparkles className="h-[18px] w-[18px] text-accent" />Insights</span>} subtitle="Generated from your recorded figures only" />
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {insights.map((i) => {
              const Icon = i.tone === 'positive' ? TrendingUp : i.tone === 'negative' ? TrendingDown : i.tone === 'warning' ? AlertTriangle : Lightbulb;
              return (
                <button key={i.id} onClick={() => i.id === 'data-quality' && navigate('history', 'checks')} className={cn('flex gap-3 lit lg-btn rounded-[22px] p-4 text-left transition-transform duration-500 hover:-translate-y-0.5', i.id !== 'data-quality' && 'cursor-default')}>
                  <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', i.tone === 'positive' ? 'bg-pos/10 text-pos' : i.tone === 'negative' ? 'bg-neg/10 text-neg' : i.tone === 'warning' ? 'bg-warn/10 text-warn' : 'bg-accent/10 text-accent')}>
                    <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
                  </div>
                  <div>
                    <div className="text-[14px] font-medium text-ink">{i.title}</div>
                    <div className="mt-0.5 text-[13px] leading-snug text-ink2">{i.detail}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      </motion.div>
    </motion.div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] text-ink2">{label}</div>
      <div className="num mt-0.5 text-[16px] font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[11.5px] text-ink3">{sub}</div>}
    </div>
  );
}

function PerformerList({ title, icon, items }: { title: string; icon: React.ReactNode; items: AssetSummary[] }) {
  return (
    <Card className="p-6">
      <SectionTitle title={<span className="flex items-center gap-2">{icon}{title}</span>} subtitle="By absolute return on invested capital" />
      <div className="-mx-2">
        <div className="grid grid-cols-[minmax(0,1fr)_100px_80px_90px] px-2 pb-2 text-[11.5px] font-medium text-ink3">
          <span>Investment</span>
          <span className="text-right">Profit</span>
          <span className="text-right">Return</span>
          <span className="text-right">XIRR</span>
        </div>
        {items.length === 0 && <div className="px-2 py-6 text-[13px] text-ink2">No INR-valued holdings yet.</div>}
        {items.map((a) => (
          <button key={a.investment.id} onClick={() => navigate('portfolio', a.investment.id)} className="grid w-full grid-cols-[minmax(0,1fr)_100px_80px_90px] items-center rounded-xl px-2 py-2.5 text-left text-[13.5px] transition-colors hover:bg-bg2">
            <span className="flex min-w-0 items-center gap-2.5">
              <Dot color={a.category?.color ?? '#8E8E93'} />
              <span className="truncate font-medium">{a.investment.name}</span>
            </span>
            <Delta value={a.profit} className="text-right">{formatINR(a.profit, { sign: true })}</Delta>
            <Delta value={a.absReturn} className="text-right font-medium">{a.absReturn === 0 ? <Minus className="ml-auto h-3 w-3" /> : formatPct(a.absReturn, { sign: true })}</Delta>
            <span className="text-right text-[13px]"><XirrValue x={a.xirr} compact /></span>
          </button>
        ))}
      </div>
    </Card>
  );
}
