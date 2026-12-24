// Portfolio categories as liquid drops: area = share of value. Drag or fling them; click one to
// inspect it. The simulation stops completely once the drops settle.
import { useEffect, useRef } from 'react';
import type { AllocationSlice } from '../lib/finance/portfolio';
import { formatINR, formatPct } from '../lib/format';
import { useMotionOK } from './ui/primitives';

interface Body { x: number; y: number; vx: number; vy: number; r: number; drag: boolean }

export function AssetDrops({ slices, selected, onSelect, height = 330 }: { slices: AllocationSlice[]; selected: string | null; onSelect: (key: string | null) => void; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLButtonElement>());
  const bodies = useRef(new Map<string, Body>());
  const wake = useRef<() => void>(() => {});
  const moved = useRef(false);
  const ok = useMotionOK();

  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let raf = 0;
    let W = root.clientWidth;
    const size = () => {
      W = root.clientWidth;
      const unit = Math.sqrt((W * height * 0.5) / Math.PI);
      slices.forEach((s, i) => {
        const r = Math.min(height * 0.31, Math.max(25, unit * Math.sqrt(s.currentShare)));
        const b = bodies.current.get(s.key);
        if (b) b.r = r;
        else bodies.current.set(s.key, { x: W / 2 + Math.cos(i * 2.4) * (40 + i * 16), y: height / 2 + Math.sin(i * 2.4) * (20 + i * 9), vx: 0, vy: 0, r, drag: false });
      });
      for (const k of [...bodies.current.keys()]) if (!slices.some((s) => s.key === k)) bodies.current.delete(k);
    };
    // Cools from 1 to 0 after each disturbance, so the pile always comes to rest.
    let heat = 1;
    const step = () => {
      const list = [...bodies.current.values()];
      heat = list.some((b) => b.drag) ? 1 : heat * 0.984;
      for (const b of list) {
        if (b.drag) continue;
        b.vx = (b.vx + (W / 2 - b.x) * 0.0016 * heat) * 0.93;
        b.vy = (b.vy + (height / 2 - b.y) * 0.0042 * heat) * 0.93;
        b.x += b.vx;
        b.y += b.vy;
      }
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i], b = list[j];
            const dx = b.x - a.x || 0.01, dy = b.y - a.y || 0.01;
            const d = Math.hypot(dx, dy);
            const over = a.r + b.r + 5 - d;
            if (over <= 0) continue;
            const ma = a.drag ? 0 : b.drag ? 1 : (b.r * b.r) / (a.r * a.r + b.r * b.r);
            const mb = b.drag ? 0 : 1 - ma;
            const nx = dx / d, ny = dy / d;
            a.x -= nx * over * ma; a.y -= ny * over * ma;
            b.x += nx * over * mb; b.y += ny * over * mb;
            if (pass === 0) {
              a.vx -= nx * over * ma * 0.12 * heat; a.vy -= ny * over * ma * 0.12 * heat;
              b.vx += nx * over * mb * 0.12 * heat; b.vy += ny * over * mb * 0.12 * heat;
            }
          }
        for (const b of list) {
          if (b.x < b.r || b.x > W - b.r) { b.x = Math.min(W - b.r, Math.max(b.r, b.x)); if (pass === 0) b.vx *= -0.5; }
          if (b.y < b.r || b.y > height - b.r) { b.y = Math.min(height - b.r, Math.max(b.r, b.y)); if (pass === 0) b.vy *= -0.5; }
        }
      }
      return heat > 0.02;
    };
    const paint = () => {
      for (const [k, b] of bodies.current) {
        const e = els.current.get(k);
        if (!e) continue;
        const v = Math.min(0.16, Math.hypot(b.vx, b.vy) * 0.012);
        const a = Math.atan2(b.vy, b.vx);
        e.style.width = e.style.height = `${b.r * 2}px`;
        // Stretch along the direction of travel, like a real drop.
        e.style.transform = `translate3d(${b.x - b.r}px, ${b.y - b.r}px, 0) rotate(${a}rad) scale(${1 + v}, ${1 - v}) rotate(${-a}rad)`;
      }
    };
    // Fixed 60 Hz steps, so speed is the same on every display.
    let last = 0;
    let owed = 0;
    const loop = (now: number) => {
      owed = Math.min(6, owed + (last ? (now - last) / 16.67 : 1));
      last = now;
      let alive = true;
      while (owed >= 1 && alive) {
        alive = step();
        owed -= 1;
      }
      paint();
      raf = alive ? requestAnimationFrame(loop) : 0;
    };
    wake.current = () => {
      heat = 1;
      if (!raf) last = 0;
      if (!raf) raf = requestAnimationFrame(loop);
    };
    size();
    if (ok) wake.current();
    else {
      for (let i = 0; i < 400; i++) step();
      paint();
    }
    const ro = new ResizeObserver(() => { size(); wake.current(); });
    ro.observe(root);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); raf = 0; };
  }, [slices, height, ok]);

  const down = (key: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const b = bodies.current.get(key);
    const root = box.current;
    if (!b || !root || e.button !== 0) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const rect = root.getBoundingClientRect();
    const ox = e.clientX - rect.left - b.x, oy = e.clientY - rect.top - b.y;
    const sx = e.clientX, sy = e.clientY;
    moved.current = false;
    const move = (ev: PointerEvent) => {
      if (!moved.current && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved.current = true;
      b.drag = true;
      const nx = ev.clientX - rect.left - ox, ny = ev.clientY - rect.top - oy;
      b.vx = (nx - b.x) * 0.6; b.vy = (ny - b.y) * 0.6;
      b.x = nx; b.y = ny;
      wake.current();
    };
    const up = () => {
      b.drag = false;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      wake.current();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div ref={box} className="relative" style={{ height }} role="group" aria-label="Portfolio categories, sized by share of value">
      {slices.map((s) => (
        <button
          key={s.key}
          ref={(n) => { if (n) els.current.set(s.key, n); else els.current.delete(s.key); }}
          className="drop"
          style={{ ['--c' as string]: s.color }}
          aria-pressed={selected === s.key}
          aria-label={`${s.label}, ${formatINR(s.current)}, ${formatPct(s.currentShare, { decimals: 1 })} of value`}
          onPointerDown={down(s.key)}
          onClick={() => { if (!moved.current) onSelect(selected === s.key ? null : s.key); }}
        >
          <span className="pointer-events-none max-w-[86%] text-[12px] font-semibold leading-[1.1] text-ink">{s.currentShare > 0.04 ? s.label : ''}</span>
          <span className="num pointer-events-none mt-0.5 text-[12px] font-medium text-ink">{formatPct(s.currentShare, { decimals: s.currentShare > 0.1 ? 1 : 0 })}</span>
        </button>
      ))}
    </div>
  );
}
