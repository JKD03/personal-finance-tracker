// Scrub or replay the portfolio through its recorded snapshots. A native range input sits on top,
// so dragging, arrow keys and screen readers all work.
import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Snapshot } from '../lib/types';
import { formatDate } from '../lib/format';
import { Lens } from './glass/Lens';

export function TimeScrubber({ snapshots, value, onChange }: { snapshots: Snapshot[]; value: string | null; onChange: (date: string) => void }) {
  const dates = snapshots.map((s) => s.date).sort();
  const n = dates.length;
  const i = Math.max(0, value ? dates.indexOf(value) : n - 1);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (i >= n - 1) { setPlaying(false); return; }
    const t = window.setTimeout(() => onChange(dates[i + 1]), 850);
    return () => window.clearTimeout(t);
  }, [playing, i]); // eslint-disable-line react-hooks/exhaustive-deps
  if (n < 2) return null;
  const at = (k: number) => `calc(23px + (100% - 46px) * ${k / (n - 1)})`;
  return (
    <div className="flex items-center gap-4">
      <button aria-label={playing ? 'Pause' : 'Replay your history'} onClick={() => { if (!playing && i >= n - 1) onChange(dates[0]); setPlaying(!playing); }} className="lit lg-btn lg-tint flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform duration-300 [--tint:#0066d6] hover:scale-110 active:scale-90">
        {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="scrub relative h-11">
          <input type="range" min={0} max={n - 1} step={1} value={i} aria-label="Snapshot date" aria-valuetext={formatDate(dates[i])} onChange={(e) => { setPlaying(false); onChange(dates[Number(e.target.value)]); }} />
          <div className="lg-well absolute inset-x-0 top-1/2 -mt-[5px] h-[10px] overflow-hidden rounded-full">
            <div className="scrub-fill h-full rounded-full bg-gradient-to-r from-[#22b8ae] via-[#2f8df5] to-[#0066d6]" style={{ width: at(i) }} />
          </div>
          {dates.map((d, k) => (
            <span key={d} aria-hidden className={`absolute top-1/2 -ml-[2px] -mt-[2px] h-1 w-1 rounded-full ${k <= i ? 'bg-white/80' : 'bg-ink/30'}`} style={{ left: at(k) }} />
          ))}
          <span aria-hidden className="scrub-thumb" style={{ left: at(i) }}>
            <Lens radius={15} bezel={11} strength={34} blur={0} />
          </span>
        </div>
        <div className="num flex justify-between text-[12px] text-ink2">
          <span>{formatDate(dates[0])}</span>
          <span className="font-semibold text-ink">{formatDate(dates[i])}</span>
          <span>{formatDate(dates[n - 1])}</span>
        </div>
      </div>
    </div>
  );
}
