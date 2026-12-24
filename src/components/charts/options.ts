import type { AllocationSlice, AssetSummary, MonthPerf, Period, SnapshotTotals } from '../../lib/finance/portfolio';
import { formatDate, formatINR, formatINRCompact, formatMonth, formatPct } from '../../lib/format';
import { FONT, readTokens, tooltipBase, type EOption } from './EChart';

const axisLabel = (t: ReturnType<typeof readTokens>) => ({ color: t.ink2, fontSize: 11, fontFamily: FONT });

type Tokens = ReturnType<typeof readTokens>;
const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0');
const vertical = (from: string, to: string) => ({ type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: from }, { offset: 1, color: to }] });
const horizontal = (from: string, to: string) => ({ type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: from }, { offset: 1, color: to }] });
const signTone = (t: Tokens, v: number, a = 1) => t.rgb(v >= 0 ? '--pos' : '--neg', a);
const timeAxis = (t: Tokens) => ({ type: 'time', axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: { ...axisLabel(t), hideOverlap: true, formatter: (v: number) => formatDate(new Date(v).toISOString().slice(0, 10), 'axis') }, splitLine: { show: false } });
const valueAxis = (t: Tokens, fmt: (v: number) => string, extra = {}) => ({ type: 'value', axisLabel: { ...axisLabel(t), formatter: fmt }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } }, ...extra });

export function growthOption(totals: SnapshotTotals[], opts: { startDate?: string; showProfit?: boolean } = {}): EOption {
  const t = readTokens();
  const cur = totals.map((x) => [x.snapshot.date, x.current]);
  const inv = totals.map((x) => [x.snapshot.date, x.invested]);
  const byDate = new Map(totals.map((x) => [x.snapshot.date, x]));
  return {
    grid: { left: 8, right: 74, top: 44, bottom: 56, containLabel: true },
    legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 4, itemGap: 18, textStyle: { color: t.ink2, fontSize: 12 }, data: ['Current value', 'Invested', ...(opts.showProfit ? ['Profit'] : [])] },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(t),
      axisPointer: { type: 'line', lineStyle: { color: t.line, width: 1 } },
      formatter: (ps: { value: [string, number] }[]) => {
        const d = ps[0]?.value[0];
        const x = d ? byDate.get(d) : undefined;
        if (!x) return '';
        const color = x.profit >= 0 ? t.pos : t.neg;
        return `<div style="font-weight:600;margin-bottom:6px">${formatDate(d)}</div>
          <div style="display:grid;grid-template-columns:auto auto;gap:3px 18px;font-variant-numeric:tabular-nums">
          <span style="color:${t.ink2}">Current value</span><span style="text-align:right;font-weight:600">${formatINR(x.current)}</span>
          <span style="color:${t.ink2}">Invested</span><span style="text-align:right">${formatINR(x.invested)}</span>
          <span style="color:${t.ink2}">Profit</span><span style="text-align:right;color:${color}">${formatINR(x.profit, { sign: true })}</span>
          <span style="color:${t.ink2}">Return</span><span style="text-align:right;color:${color}">${formatPct(x.absReturn, { sign: true })}</span></div>`;
      },
    },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: { ...axisLabel(t), hideOverlap: true, formatter: (v: number) => formatDate(new Date(v).toISOString().slice(0, 10), 'axis') }, splitLine: { show: false } },
    yAxis: { type: 'value', scale: true, axisLabel: { ...axisLabel(t), formatter: (v: number) => formatINRCompact(v) }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } } },
    dataZoom: [
      { type: 'inside', startValue: opts.startDate, filterMode: 'none' },
      { type: 'slider', startValue: opts.startDate, height: 18, bottom: 8, borderColor: 'transparent', backgroundColor: t.rgb('--bg2'), fillerColor: t.accentSoft, dataBackground: { lineStyle: { color: t.line }, areaStyle: { color: t.rgb('--line', 0.35) } }, selectedDataBackground: { lineStyle: { color: t.accent }, areaStyle: { color: t.accentSoft } }, handleStyle: { color: t.bg, borderColor: t.line }, moveHandleSize: 0, textStyle: { color: t.ink3, fontSize: 10 }, labelFormatter: (v: number) => formatDate(new Date(v).toISOString().slice(0, 10), 'axis') },
    ],
    series: [
      {
        name: 'Current value',
        type: 'line',
        data: cur,
        smooth: 0.25,
        symbol: 'circle',
        symbolSize: 9,
        showSymbol: true,
        lineStyle: { width: 3, color: horizontal('#22b8ae', t.accent), shadowColor: t.rgb('--accent', 0.45), shadowBlur: 14, shadowOffsetY: 8 },
        endLabel: { show: true, distance: 10, color: t.ink, fontWeight: 600, fontSize: 13, formatter: (p: { value: [string, number] }) => formatINRCompact(p.value[1]) },
        itemStyle: { color: t.accent, borderColor: t.bg, borderWidth: 2 },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: t.rgb('--accent', 0.32) }, { offset: 1, color: t.accentFade }] } },
        emphasis: { focus: 'series' },
      },
      { name: 'Invested', type: 'line', data: inv, smooth: 0.25, symbol: 'circle', showSymbol: false, symbolSize: 8, lineStyle: { width: 2, color: t.ink3, type: [6, 5] }, itemStyle: { color: t.ink3 } },
      ...(opts.showProfit ? [{ name: 'Profit', type: 'bar', data: totals.map((x) => [x.snapshot.date, x.profit]), barMaxWidth: 12, itemStyle: { color: t.rgb('--pos', 0.75), borderRadius: 6 } }] : []),
    ],
  };
}

export function donutOption(slices: AllocationSlice[], mode: 'current' | 'invested'): EOption {
  const t = readTokens();
  return {
    tooltip: {
      trigger: 'item',
      ...tooltipBase(t),
      formatter: (p: { name: string; value: number; percent: number }) => `<div style="font-weight:600">${escapeHtml(p.name)}</div><div style="font-variant-numeric:tabular-nums;margin-top:4px">${formatINR(p.value)} · ${p.percent.toFixed(1)}%</div>`,
    },
    series: [
      {
        type: 'pie',
        radius: ['57%', '84%'],
        minAngle: 4,
        padAngle: 2.4,
        itemStyle: { borderRadius: 11, borderColor: t.rgb('--bg', 0.75), borderWidth: 1.5 },
        label: { show: false },
        emphasis: { scale: true, scaleSize: 7, itemStyle: { shadowBlur: 12, shadowColor: t.rgb('--ink', 0.3) } },
        blur: { itemStyle: { opacity: 0.35 } },
        animationType: 'expansion',
        animationDuration: 1100,
        data: slices.map((s) => ({
          name: s.label,
          value: mode === 'current' ? s.current : s.invested,
          itemStyle: { color: { type: 'radial', x: 0.5, y: 0.5, r: 0.75, colorStops: [{ offset: 0, color: alpha(s.color, 0.72) }, { offset: 1, color: s.color }] } },
        })),
      },
    ],
  };
}

/** Holdings as tiles: area is value, tint is return. */
export function holdingsMapOption(assets: AssetSummary[]): EOption {
  const t = readTokens();
  const top = Math.max(0.01, ...assets.map((a) => Math.abs(a.absReturn ?? 0)));
  return {
    tooltip: {
      ...tooltipBase(t),
      formatter: (p: { data: { asset?: AssetSummary } }) => {
        const a = p.data.asset;
        return a ? `<div style="font-weight:600">${escapeHtml(a.investment.name)}</div><div style="margin-top:4px;font-variant-numeric:tabular-nums">${formatINR(a.current)} · ${formatPct(a.allocation, { decimals: 1 })} of value</div><div style="color:${signTone(t, a.profit ?? 0)}">${formatINR(a.profit, { sign: true })} · ${formatPct(a.absReturn, { sign: true })}</div>` : '';
      },
    },
    series: [
      {
        type: 'treemap',
        left: 0, right: 0, top: 0, bottom: 0,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        itemStyle: { gapWidth: 6, borderWidth: 0, borderColor: 'transparent', borderRadius: 18 },
        label: {
          position: [14, 12], color: t.ink, overflow: 'truncate',
          formatter: (p: { name: string; data: { asset: AssetSummary } }) => `{n|${p.name}}\n{v|${formatINRCompact(p.data.asset.current)}}\n{r|${formatPct(p.data.asset.absReturn, { sign: true, decimals: 1 })}}`,
          rich: { n: { fontSize: 13, fontWeight: 600, color: t.ink, lineHeight: 19 }, v: { fontSize: 12, color: t.ink, lineHeight: 17 }, r: { fontSize: 12, color: t.ink, lineHeight: 17 } },
        },
        emphasis: { itemStyle: { shadowBlur: 20, shadowColor: t.rgb('--ink', 0.3) } },
        data: assets.map((a) => {
          const r = a.absReturn ?? 0;
          const strength = Math.abs(r) < 0.0005 ? 0 : 0.16 + 0.42 * Math.sqrt(Math.abs(r) / top);
          return { name: a.investment.name, value: a.current, asset: a, itemStyle: { color: strength ? signTone(t, r, strength) : t.rgb('--ink3', 0.2) } };
        }),
      },
    ],
  };
}

/** Bridge from the first valuation to today. */
export function waterfallOption(steps: { name: string; value: number; total?: boolean; tone?: 'money' | 'muted' }[]): EOption {
  const t = readTokens();
  let run = 0;
  const bars = steps.map((s) => {
    const from = s.total ? 0 : run;
    run = s.total ? s.value : run + s.value;
    return { ...s, lo: Math.min(from, run), size: Math.abs(run - from) };
  });
  return {
    grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'none' }, ...tooltipBase(t), formatter: (p: { dataIndex: number }[]) => `<b>${bars[p[0].dataIndex].name}</b><br/>${formatINR(bars[p[0].dataIndex].value, { sign: !bars[p[0].dataIndex].total })}` },
    xAxis: { type: 'category', data: bars.map((b) => b.name), axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: { ...axisLabel(t), interval: 0, width: 92, overflow: 'break' } },
    yAxis: valueAxis(t, formatINRCompact),
    series: [
      { type: 'bar', stack: 'w', silent: true, itemStyle: { color: 'transparent' }, data: bars.map((b) => b.lo) },
      {
        type: 'bar', stack: 'w', barMaxWidth: 64,
        data: bars.map((b) => ({ value: b.size, itemStyle: { borderRadius: 10, color: b.total ? vertical(t.rgb('--ink2'), t.rgb('--ink2', 0.6)) : b.tone === 'money' ? vertical(t.accent, t.rgb('--accent', 0.6)) : b.tone === 'muted' ? t.rgb('--ink3', 0.6) : vertical(signTone(t, b.value), signTone(t, b.value, 0.6)) } })),
        label: { show: true, position: 'top', color: t.ink, fontWeight: 600, fontSize: 12, formatter: (p: { dataIndex: number }) => (bars[p.dataIndex].total ? '' : bars[p.dataIndex].value > 0 ? '+' : '') + formatINRCompact(bars[p.dataIndex].value) },
      },
    ],
  };
}

export interface MixRow { label: string; color: string; values: number[] }

/** How the category mix moved over time, in rupees or as a share. */
export function mixOption(dates: string[], rows: MixRow[], share: boolean): EOption {
  const t = readTokens();
  const sum = dates.map((_, i) => rows.reduce((s, r) => s + r.values[i], 0));
  return {
    grid: { left: 8, right: 14, top: 12, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis', ...tooltipBase(t), axisPointer: { type: 'line', lineStyle: { color: t.ink3 } },
      formatter: (ps: { dataIndex: number }[]) => {
        const i = ps[0].dataIndex;
        return `<div style="font-weight:600;margin-bottom:6px">${formatDate(dates[i])} · ${formatINR(sum[i])}</div><div style="display:grid;grid-template-columns:auto auto auto;gap:3px 14px;font-variant-numeric:tabular-nums">${rows.filter((r) => r.values[i] > 0).map((r) => `<span><i style="display:inline-block;width:8px;height:8px;border-radius:4px;margin-right:6px;background:${r.color}"></i>${escapeHtml(r.label)}</span><span style="text-align:right">${formatINR(r.values[i])}</span><span style="text-align:right;color:${t.ink2}">${formatPct(r.values[i] / sum[i], { decimals: 1 })}</span>`).join('')}</div>`;
      },
    },
    xAxis: timeAxis(t),
    yAxis: valueAxis(t, share ? (v) => formatPct(v, { decimals: 0 }) : formatINRCompact, share ? { max: 1 } : {}),
    series: rows.map((r) => ({
      name: r.label, type: 'line', stack: 'mix', showSymbol: false, symbolSize: 8,
      lineStyle: { width: 1.5, color: t.rgb('--bg', 0.9) }, itemStyle: { color: r.color }, areaStyle: { color: r.color, opacity: 0.82 }, emphasis: { focus: 'series' },
      data: dates.map((d, i) => [d, share ? (sum[i] ? r.values[i] / sum[i] : 0) : r.values[i]]),
    })),
  };
}

/** One measure over time, on its own scale. */
export function singleLineOption(points: [string, number | null][], kind: 'inr' | 'pct', color?: string, spark = false): EOption {
  const t = readTokens();
  const c = color ?? t.accent;
  const fmt = (v: number) => (kind === 'pct' ? formatPct(v, { sign: true }) : formatINR(v, { sign: true }));
  const axis = (v: number) => (kind === 'pct' ? formatPct(v, { decimals: 0 }) : formatINRCompact(v));
  return {
    grid: spark ? { left: 4, right: 4, top: 8, bottom: 6 } : { left: 8, right: 70, top: 20, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', ...tooltipBase(t), axisPointer: { type: 'line', lineStyle: { color: t.ink3 } }, formatter: (p: { value: [string, number | null] }[]) => `${formatDate(p[0].value[0])}<br/><b>${p[0].value[1] === null ? '—' : fmt(p[0].value[1])}</b>` },
    xAxis: spark ? { type: 'time', show: false } : timeAxis(t),
    yAxis: spark ? { type: 'value', show: false, scale: true } : valueAxis(t, axis),
    series: [
      {
        type: 'line', smooth: 0.3, smoothMonotone: 'x', data: points, showSymbol: false, symbolSize: 9,
        lineStyle: { width: spark ? 2 : 3, color: c }, itemStyle: { color: c },
        areaStyle: { color: c, opacity: 0.16 },
        ...(spark ? {} : { endLabel: { show: true, distance: 8, color: t.ink, fontWeight: 600, formatter: (p: { value: [string, number] }) => (kind === 'pct' ? formatPct(p.value[1]) : formatINRCompact(p.value[1])) } }),
        markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: t.rgb('--ink3', 0.5), type: 'solid', width: 1 }, data: [{ yAxis: 0 }] },
      },
    ],
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function monthlyOption(months: MonthPerf[]): EOption {
  const t = readTokens();
  const byGain = [...months].sort((a, b) => a.gain - b.gain);
  const [lo, hi] = [byGain[0], byGain[byGain.length - 1]];
  return {
    grid: { left: 8, right: 8, top: 24, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      ...tooltipBase(t),
      axisPointer: { type: 'shadow', shadowStyle: { color: t.rgb('--ink', 0.04) } },
      formatter: (ps: { dataIndex: number }[]) => {
        const m = months[ps[0].dataIndex];
        const c = m.gain >= 0 ? t.pos : t.neg;
        return `<div style="font-weight:600;margin-bottom:6px">${formatMonth(m.month)}</div>
        <div style="display:grid;grid-template-columns:auto auto;gap:3px 18px;font-variant-numeric:tabular-nums">
        <span style="color:${t.ink2}">Market gain</span><span style="text-align:right;color:${c};font-weight:600">${formatINR(m.gain, { sign: true })}</span>
        <span style="color:${t.ink2}">Return (TWR)</span><span style="text-align:right;color:${c}">${formatPct(m.ret, { sign: true })}</span>
        <span style="color:${t.ink2}">New investments</span><span style="text-align:right">${formatINR(m.contributions)}</span>
        <span style="color:${t.ink2}">Withdrawals</span><span style="text-align:right">${formatINR(m.withdrawals)}</span></div>`;
      },
    },
    xAxis: { type: 'category', data: months.map((m) => formatMonth(m.month, true)), axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: axisLabel(t) },
    yAxis: { type: 'value', boundaryGap: ['14%', '14%'], axisLabel: { ...axisLabel(t), formatter: (v: number) => formatINRCompact(v) }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } } },
    series: [
      {
        type: 'bar',
        name: 'Market gain',
        barMaxWidth: 28,
        data: months.map((m) => ({
          value: m.gain,
          itemStyle: { color: m.gain >= 0 ? vertical(t.pos, t.rgb('--pos', 0.55)) : vertical(t.rgb('--neg', 0.55), t.neg), borderRadius: 8 },
          // Only the best and worst months are labelled.
          label: { show: months.length > 1 && (m === hi || m === lo), position: m.gain >= 0 ? 'top' : 'bottom', color: t.ink, fontWeight: 600, fontSize: 11, formatter: () => formatINRCompact(m.gain) },
        })),
      },
    ],
  };
}

export function flowsOption(periods: Period[]): EOption {
  const t = readTokens();
  return {
    grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: t.ink2, fontSize: 12 } },
    tooltip: { trigger: 'axis', ...tooltipBase(t), valueFormatter: (v: number) => formatINR(v) },
    xAxis: { type: 'category', data: periods.map((p) => formatDate(p.to, 'axis')), axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: axisLabel(t) },
    yAxis: { type: 'value', axisLabel: { ...axisLabel(t), formatter: (v: number) => formatINRCompact(v) }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } } },
    series: [
      { name: 'New investments', type: 'bar', stack: 'f', barMaxWidth: 26, data: periods.map((p) => p.contributions), itemStyle: { color: vertical(t.accent, t.rgb('--accent', 0.55)), borderRadius: 7 } },
      { name: 'Withdrawals', type: 'bar', stack: 'f', barMaxWidth: 26, data: periods.map((p) => -p.withdrawals), itemStyle: { color: t.rgb('--ink3', 0.7), borderRadius: 7 } },
      { name: 'Market gain', type: 'line', data: periods.map((p) => p.gain), smooth: 0.3, symbolSize: 8, lineStyle: { color: t.pos, width: 3 }, itemStyle: { color: t.pos, borderColor: t.bg, borderWidth: 2 } },
    ],
  };
}

/** Multi-series comparison over time for selected holdings. */
export function compareOption(assets: AssetSummary[], metric: 'current' | 'profit' | 'absReturn' | 'invested', colors: string[]): EOption {
  const t = readTokens();
  const pct = metric === 'absReturn';
  return {
    grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
    legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, itemGap: 16, textStyle: { color: t.ink2, fontSize: 12 } },
    tooltip: { trigger: 'axis', ...tooltipBase(t), valueFormatter: (v: number) => (pct ? formatPct(v) : formatINR(v)) },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: { ...axisLabel(t), hideOverlap: true, formatter: (v: number) => formatDate(new Date(v).toISOString().slice(0, 10), 'axis') }, splitLine: { show: false } },
    yAxis: { type: 'value', scale: !pct, axisLabel: { ...axisLabel(t), formatter: (v: number) => (pct ? formatPct(v, { decimals: 0 }) : formatINRCompact(v)) }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } } },
    series: assets.map((a, i) => ({
      name: a.investment.name,
      type: 'line',
      smooth: 0.25,
      showSymbol: false,
      symbolSize: 9,
      emphasis: { focus: 'series' },
      lineStyle: { width: 3, color: colors[i % colors.length] },
      itemStyle: { color: colors[i % colors.length] },
      data: a.points
        .filter((p) => p.complete)
        .map((p) => [p.date, metric === 'current' ? p.current : metric === 'invested' ? p.invested : metric === 'profit' ? p.current! - p.invested! : p.invested! > 0 ? (p.current! - p.invested!) / p.invested! : null]),
    })),
  };
}

export function barCompareOption(rows: { name: string; value: number | null; color?: string }[], kind: 'inr' | 'pct'): EOption {
  const t = readTokens();
  const sorted = [...rows].filter((r) => r.value !== null).sort((a, b) => a.value! - b.value!);
  return {
    grid: { left: 8, right: 70, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'none' }, ...tooltipBase(t), valueFormatter: (v: number) => (kind === 'pct' ? formatPct(v) : formatINR(v)) },
    xAxis: { type: 'value', axisLabel: { ...axisLabel(t), formatter: (v: number) => (kind === 'pct' ? formatPct(v, { decimals: 0 }) : formatINRCompact(v)) }, splitLine: { lineStyle: { color: t.rgb('--ink3', 0.16) } } },
    yAxis: { type: 'category', data: sorted.map((r) => r.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: t.ink, fontSize: 12 } },
    series: [
      {
        type: 'bar',
        barMaxWidth: 18,
        data: sorted.map((r) => ({ value: r.value, itemStyle: { color: r.color ?? (r.value! >= 0 ? horizontal(t.rgb('--pos', 0.45), t.pos) : horizontal(t.neg, t.rgb('--neg', 0.45))), borderRadius: 9 } })),
        label: { show: true, position: 'right', color: t.ink, fontWeight: 600, fontSize: 12, formatter: (p: { value: number }) => (kind === 'pct' ? formatPct(p.value) : formatINRCompact(p.value)) },
      },
    ],
  };
}

export const SERIES_COLORS = ['#257DE0', '#F47230', '#00A888', '#D28E05', '#E24D8B', '#0A9C20', '#7B61E8', '#EB6263'];
