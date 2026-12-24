import { motion } from 'framer-motion';
import { Lock, Settings as Gear } from 'lucide-react';
import { Lens } from './glass/Lens';
import { navigate, type Tab } from '../lib/router';
import { spring, useMotionOK } from './ui/primitives';
import { cn } from './ui/cn';
import { useApp } from '../lib/store';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'entry', label: 'Entry Sheet' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'history', label: 'History' },
  { id: 'reports', label: 'Reports' },
];

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="ft-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2997FF" />
          <stop offset="1" stopColor="#0058B0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#ft-g)" />
      <path d="M16 42 L27 30 L35 37 L48 22" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="48" cy="22" r="3.6" fill="#fff" />
    </svg>
  );
}

/** Floating Liquid Glass navigation bar, Apple.com style. */
export function TopNav({ active }: { active: Tab }) {
  const ok = useMotionOK();
  const { auth, lock } = useApp();
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-40 px-5 pt-3.5">
      <nav className="lit pointer-events-auto relative isolate mx-auto flex h-[56px] max-w-[1120px] items-center rounded-[28px] pl-4 pr-2.5" aria-label="Main">
        <Lens radius={28} bezel={22} strength={64} blur={9} />
        <button onClick={() => navigate('overview')} className="flex shrink-0 items-center gap-2 rounded-full pr-3 text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
          <Logo />
          finance_tracker
        </button>
        <div className="mx-auto flex items-center gap-0.5" role="tablist">
          {TABS.map((t) => {
            const isActive = active === t.id;
            return (
              <button key={t.id} role="tab" aria-selected={isActive} onClick={() => navigate(t.id)} className={cn('relative h-[38px] rounded-full px-4 text-[13.5px] font-medium transition-[color,transform] duration-300 active:scale-95', isActive ? 'text-accent' : 'text-ink/80 hover:text-ink')}>
                {isActive && <motion.span layoutId="nav-active" transition={ok ? spring : { duration: 0 }} className="absolute inset-0">
                  <span className="droplet lg-btn absolute inset-0 rounded-full !bg-[var(--thumb)]" />
                </motion.span>}
                <span className="relative">{t.label}</span>
              </button>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {auth?.name && <span className="max-w-[160px] truncate text-[13px] font-medium text-ink">Hi, {auth.name}</span>}
          {auth?.protected && (
            <button aria-label="Lock finance_tracker" title="Lock" onClick={lock} className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full text-ink/70 transition-all duration-300 hover:bg-ink/5 hover:text-ink active:scale-90">
              <Lock className="h-4 w-4" strokeWidth={1.9} />
            </button>
          )}
          <button aria-label="Settings" onClick={() => navigate('settings')} className={cn('inline-flex h-[38px] w-[38px] items-center justify-center rounded-full transition-all duration-500 hover:rotate-45', active === 'settings' ? 'lg-btn text-accent' : 'text-ink/70 hover:bg-ink/5 hover:text-ink')}>
            <Gear className="h-[17px] w-[17px]" strokeWidth={1.9} />
          </button>
        </div>
      </nav>
    </header>
  );
}
