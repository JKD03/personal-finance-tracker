// Factual insights derived strictly from the computed model. No market data, no guesses.
import { formatDate, formatGrams, formatINR, formatMonth, formatPct, formatUSD } from '../format';
import type { Model } from './portfolio';

export type InsightTone = 'positive' | 'negative' | 'neutral' | 'warning';
export interface Insight {
  id: string;
  tone: InsightTone;
  title: string;
  detail: string;
}

const MIN_INVESTED_FOR_RANKING = 1000;

export function buildInsights(m: Model): Insight[] {
  const out: Insight[] = [];
  const lt = m.latestTotals;
  const pt = m.previousTotals;
  if (!lt) return out;

  const ranked = m.assets
    .filter((a) => a.latest?.complete && a.invested !== null && a.invested >= MIN_INVESTED_FOR_RANKING && a.absReturn !== null)
    .sort((a, b) => b.absReturn! - a.absReturn!);

  if (ranked.length) {
    const top = ranked[0];
    out.push({
      id: 'top-performer',
      tone: 'positive',
      title: `${top.investment.name} is your strongest performer`,
      detail: `Up ${formatPct(top.absReturn)} on ${formatINR(top.invested)} invested — a profit of ${formatINR(top.profit)}.`,
    });
    const worst = ranked[ranked.length - 1];
    if (worst.absReturn! < 0) {
      out.push({
        id: 'worst-performer',
        tone: 'negative',
        title: `${worst.investment.name} is below cost`,
        detail: `Down ${formatPct(Math.abs(worst.absReturn!))} — ${formatINR(worst.profit)} against ${formatINR(worst.invested)} invested.`,
      });
    }
  }

  if (m.allocationByCategory.length) {
    const byInvested = [...m.allocationByCategory].sort((a, b) => b.invested - a.invested)[0];
    out.push({
      id: 'largest-category',
      tone: 'neutral',
      title: `${byInvested.label} holds the most capital`,
      detail: `${formatPct(byInvested.investedShare, { decimals: 1 })} of your invested amount (${formatINR(byInvested.invested)}).`,
    });
  }

  if (pt) {
    const delta = lt.profit - pt.profit;
    if (Math.abs(delta) >= 1) {
      out.push({
        id: 'profit-change',
        tone: delta > 0 ? 'positive' : 'negative',
        title: `Portfolio profit ${delta > 0 ? 'increased' : 'decreased'} since ${formatDate(pt.snapshot.date)}`,
        detail: `From ${formatINR(pt.profit)} to ${formatINR(lt.profit)} (${formatINR(delta, { sign: true })}).`,
      });
    }
    const lastPeriod = m.periods.at(-1);
    if (lastPeriod && lastPeriod.ret !== null) {
      out.push({
        id: 'latest-period',
        tone: lastPeriod.gain >= 0 ? 'positive' : 'negative',
        title: `Holdings ${lastPeriod.gain >= 0 ? 'gained' : 'lost'} ${formatINR(Math.abs(lastPeriod.gain))} in the latest period`,
        detail: `Market movement only — ${formatINR(lastPeriod.contributions)} of new contributions${lastPeriod.withdrawals ? ` and ${formatINR(lastPeriod.withdrawals)} of withdrawals` : ''} are excluded. Time-weighted return ${formatPct(lastPeriod.ret, { sign: true })}.`,
      });
    }
  }

  // International exposure — in INR if valued, otherwise in USD.
  const intl = m.assets.filter((a) => a.investment.currency === 'USD' || /international/i.test(a.category?.name ?? ''));
  if (intl.length && pt) {
    const usdNow = lt.usdCurrent;
    const usdPrev = pt.usdCurrent;
    const intlNowInr = intl.reduce((s, a) => s + (a.latest?.complete ? a.latest.current! : 0), 0);
    if (intlNowInr > 0 && lt.current > 0) {
      const prevInr = intl.reduce((s, a) => {
        const p = a.points.find((x) => x.snapshotId === pt.snapshot.id);
        return s + (p?.complete ? p.current! : 0);
      }, 0);
      const shareNow = intlNowInr / lt.current;
      const sharePrev = pt.current > 0 ? prevInr / pt.current : 0;
      if (Math.abs(shareNow - sharePrev) > 0.0005)
        out.push({ id: 'intl', tone: 'neutral', title: `International exposure ${shareNow > sharePrev ? 'increased' : 'decreased'}`, detail: `From ${formatPct(sharePrev, { decimals: 1 })} to ${formatPct(shareNow, { decimals: 1 })} of portfolio value.` });
    } else if (usdNow > 0 && usdPrev > 0 && Math.abs(usdNow - usdPrev) > 0.005) {
      out.push({
        id: 'intl-usd',
        tone: usdNow > usdPrev ? 'positive' : 'negative',
        title: `US holdings ${usdNow > usdPrev ? 'grew' : 'shrank'} to ${formatUSD(usdNow)}`,
        detail: `From ${formatUSD(usdPrev)} on ${formatDate(pt.snapshot.date)}. Not included in INR totals until a USD→INR rate is recorded.`,
      });
    }
  }

  const bestMonth = m.months.filter((x) => x.ret !== null).sort((a, b) => b.ret! - a.ret!)[0];
  if (bestMonth && m.months.length >= 2) {
    out.push({
      id: 'best-month',
      tone: 'positive',
      title: `Your best month was ${formatMonth(bestMonth.month)}`,
      detail: `Time-weighted return of ${formatPct(bestMonth.ret, { sign: true })} and a market gain of ${formatINR(bestMonth.gain)}, excluding contributions.`,
    });
  }

  if (lt.grams > 0) {
    const names = m.assets.filter((a) => a.investment.unitType === 'grams' && (a.latest?.quantity ?? 0) > 0).map((a) => a.investment.name);
    out.push({ id: 'gold-grams', tone: 'neutral', title: `You hold ${formatGrams(lt.grams)} of physical and digital gold`, detail: `Across ${names.join(' and ')}.` });
  }

  const warnings = m.flags.filter((f) => f.severity === 'warning').length;
  if (warnings) out.push({ id: 'data-quality', tone: 'warning', title: `${warnings} value${warnings > 1 ? 's need' : ' needs'} your attention`, detail: 'Missing or inconsistent figures are left out of totals. Review them in History → Data checks.' });

  return out;
}
