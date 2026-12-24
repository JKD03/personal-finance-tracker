// Live liquid-glass refraction. An SVG displacement map shaped like a rounded lens is generated
// for the element's exact size and applied with backdrop-filter, so whatever is really behind the
// element (scrolling content, wallpaper) bends at its rim. The app runs in Chromium (WebView2),
// which supports url() in backdrop-filter; elsewhere the CSS blur remains as the fallback.
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useApp } from '../../lib/store';
import { cn } from '../ui/cn';

function lensMap(w: number, h: number, radius: number, bezel: number): string {
  // Half resolution is visually identical and four times cheaper.
  const s = w * h > 60_000 ? 0.5 : 1;
  const cw = Math.max(2, Math.round(w * s));
  const ch = Math.max(2, Math.round(h * s));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(cw, ch);
  const r = Math.min(radius, w / 2, h / 2);
  const bx = w / 2 - r;
  const by = h / 2 - r;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const x = (i + 0.5) / s - w / 2;
      const y = (j + 0.5) / s - h / 2;
      const qx = Math.abs(x) - bx;
      const qy = Math.abs(y) - by;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const len = Math.hypot(ox, oy);
      const depth = r - (len + Math.min(Math.max(qx, qy), 0)); // distance inside the edge
      let dx = 0;
      let dy = 0;
      if (depth < bezel) {
        const t = 1 - Math.max(0, depth) / bezel;
        const mag = 1 - Math.sqrt(Math.max(0, 1 - t * t)); // circular bevel profile
        const nx = len > 0 ? ox / len : qx > qy ? 1 : 0;
        const ny = len > 0 ? oy / len : qx > qy ? 0 : 1;
        dx = -Math.sign(x) * nx * mag;
        dy = -Math.sign(y) * ny * mag;
      }
      const k = (j * cw + i) * 4;
      img.data[k] = 128 + dx * 127;
      img.data[k + 1] = 128 + dy * 127;
      img.data[k + 2] = 128;
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

/** Place as the first child of a positioned, isolated element. */
export function Lens({ radius = 28, bezel = 16, strength = 46, blur = 3, className, style }: { radius?: number; bezel?: number; strength?: number; blur?: number; className?: string; style?: CSSProperties }) {
  const { settings } = useApp();
  const id = 'lens' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const el = useRef<HTMLSpanElement>(null);
  const [map, setMap] = useState<{ w: number; h: number; url: string } | null>(null);

  useEffect(() => {
    const node = el.current;
    if (!node || !settings.liquidGlass) {
      setMap(null);
      return;
    }
    let timer = 0;
    let last = '';
    const build = () => {
      const w = node.offsetWidth;
      const h = node.offsetHeight;
      if (!w || !h || last === `${w}x${h}`) return;
      last = `${w}x${h}`;
      setMap({ w, h, url: lensMap(w, h, radius, bezel) });
    };
    build();
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(build, 80);
    });
    ro.observe(node);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [settings.liquidGlass, radius, bezel]);

  const filter = `${map ? `url(#${id}) ` : ''}blur(${map ? blur : blur + 14}px) saturate(1.7)`;
  return (
    <>
      {map && (
        <svg aria-hidden width="0" height="0" className="pointer-events-none absolute">
          <filter id={id} x="0" y="0" width={map.w} height={map.h} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={map.url} x="0" y="0" width={map.w} height={map.h} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={strength} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <span ref={el} aria-hidden className={cn('lens', className)} style={{ borderRadius: radius, ...(settings.liquidGlass ? { backdropFilter: filter } : {}), ...style }} />
    </>
  );
}
