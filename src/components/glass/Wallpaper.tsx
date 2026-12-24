// The living backdrop everything refracts, plus one app-wide pointer tracker that moves the
// highlight on glass under the cursor and tilts cards marked data-tilt.
import { useEffect, useRef } from 'react';
import { useMotionOK } from '../ui/primitives';

export function Wallpaper() {
  const layer = useRef<HTMLDivElement>(null);
  const ok = useMotionOK();

  useEffect(() => {
    let raf = 0;
    let ev: PointerEvent | null = null;
    let tilted: HTMLElement | null = null;
    const untilt = () => {
      tilted?.style.setProperty('--rx', '0deg');
      tilted?.style.setProperty('--ry', '0deg');
      tilted = null;
    };
    const frame = () => {
      raf = 0;
      if (!ev) return;
      const target = ev.target instanceof Element ? ev.target : null;
      const lit = target?.closest<HTMLElement>('.lit');
      if (lit) {
        const r = lit.getBoundingClientRect();
        lit.style.setProperty('--mx', `${ev.clientX - r.left}px`);
        lit.style.setProperty('--my', `${ev.clientY - r.top}px`);
      }
      if (!ok) return;
      const tilt = target?.closest<HTMLElement>('[data-tilt]') ?? null;
      if (tilt !== tilted) untilt();
      if (tilt) {
        const r = tilt.getBoundingClientRect();
        tilt.style.setProperty('--ry', `${(((ev.clientX - r.left) / r.width - 0.5) * 10).toFixed(2)}deg`);
        tilt.style.setProperty('--rx', `${((0.5 - (ev.clientY - r.top) / r.height) * 10).toFixed(2)}deg`);
        tilted = tilt;
      }
      if (layer.current) layer.current.style.transform = `translate3d(${(0.5 - ev.clientX / innerWidth) * 36}px, ${(0.5 - ev.clientY / innerHeight) * 26}px, 0)`;
    };
    const move = (e: PointerEvent) => {
      ev = e;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    // Nothing animates while the window is in the background.
    const focus = () => document.documentElement.toggleAttribute('data-idle', !document.hasFocus());
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', untilt);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', focus);
    return () => {
      cancelAnimationFrame(raf);
      untilt();
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', untilt);
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', focus);
    };
  }, [ok]);

  return (
    <div aria-hidden className="wallpaper">
      <div ref={layer} className="wallpaper-layer">
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={`orb orb-${n}`} />
        ))}
      </div>
    </div>
  );
}
