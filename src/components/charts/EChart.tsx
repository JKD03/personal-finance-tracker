// Thin, tree-shaken Apache ECharts wrapper. One instance per chart, resized with a
// ResizeObserver and disposed on unmount. Options are updated in place (no re-creation).
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, TreemapChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';
import { useApp } from '../../lib/store';
import { useMotionOK } from '../ui/primitives';

echarts.use([TreemapChart, LineChart, BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, CanvasRenderer]);

export type EOption = echarts.EChartsCoreOption;

export function readTokens() {
  const s = getComputedStyle(document.documentElement);
  const rgb = (name: string, a = 1) => `rgba(${s.getPropertyValue(name).trim().split(/\s+/).join(',')},${a})`;
  return {
    ink: rgb('--ink'),
    ink2: rgb('--ink2'),
    ink3: rgb('--ink3'),
    line: rgb('--line'),
    lineSoft: rgb('--line', 0.6),
    bg: rgb('--bg'),
    accent: rgb('--accent'),
    accentSoft: rgb('--accent', 0.12),
    accentFade: rgb('--accent', 0),
    pos: rgb('--pos'),
    neg: rgb('--neg'),
    rgb,
  };
}

export const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", sans-serif';

export function tooltipBase(t: ReturnType<typeof readTokens>) {
  return {
    backgroundColor: t.rgb('--bg', 0.82),
    borderColor: t.rgb('--bg', 0.9),
    borderWidth: 1,
    padding: [10, 14],
    textStyle: { color: t.ink, fontFamily: FONT, fontSize: 12 },
    extraCssText: 'border-radius:18px;box-shadow:0 16px 44px -12px rgba(20,40,80,0.4);backdrop-filter:blur(18px) saturate(1.6);',
  };
}

export function EChart({ option, height = 320, className, onClick, highlight, onHover, label }: { label?: string; highlight?: string | null; onHover?: (name: string | null) => void; option: EOption; height?: number | string; className?: string; onClick?: (p: { name?: string; seriesName?: string; dataIndex?: number }) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const { settings } = useApp();
  const motionOK = useMotionOK();
  const clickRef = useRef(onClick);
  clickRef.current = onClick;
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    c.on('click', (p) => clickRef.current?.(p as never));
    c.on('mouseover', (p) => hoverRef.current?.(p.name));
    c.on('globalout', () => hoverRef.current?.(null));
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, [settings.theme]);

  useEffect(() => {
    chart.current?.setOption({ animation: motionOK, animationDuration: 900, animationEasing: 'cubicOut', animationDurationUpdate: 450, textStyle: { fontFamily: FONT }, ...option }, { notMerge: true, lazyUpdate: true });
  }, [option, motionOK, settings.theme]);

  // Keep a slice raised in step with something outside the chart, such as its legend.
  useEffect(() => {
    const c = chart.current;
    if (!c || highlight === undefined) return;
    c.dispatchAction({ type: 'downplay', seriesIndex: 0 });
    if (highlight) c.dispatchAction({ type: 'highlight', seriesIndex: 0, name: highlight });
  }, [highlight, option]);

  return <div ref={el} role="img" aria-label={label} className={className} style={{ height, width: '100%' }} />;
}
