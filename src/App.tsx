import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { FileSpreadsheet, PenLine, ShieldCheck, WifiOff } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { AppProvider, useApp } from './lib/store';
import { navigate, useRoute, type Tab } from './lib/router';
import { TopNav, Logo } from './components/TopNav';
import { Gate } from './components/Gate';
import { Wallpaper } from './components/glass/Wallpaper';
import { Toaster } from './components/ui/dialog';
import { Button } from './components/ui/primitives';
import { useTrackerImport } from './components/TrackerImport';
import Overview from './pages/Overview';
import EntrySheet from './pages/EntrySheet';

const Portfolio = lazy(() => import('./pages/Portfolio'));
const Analytics = lazy(() => import('./pages/Analytics'));
const History = lazy(() => import('./pages/History'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));

export default function App() {
  return (
    <AppProvider>
      <TooltipPrimitive.Provider delayDuration={250}>
        <Shell />
      </TooltipPrimitive.Provider>
    </AppProvider>
  );
}

function Shell() {
  const { ready, fatal, dataset, settings, auth } = useApp();
  const route = useRoute();
  const scroller = useRef<HTMLDivElement>(null);
  const lastIdx = useRef(0);
  const dirRef = useRef(1);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [route.tab, route.param]);

  if (fatal)
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md text-center">
          <Logo size={44} />
          <h1 className="mt-4 text-[22px] font-semibold">finance_tracker could not open its database</h1>
          <p className="mt-2 text-[14px] text-ink2">{fatal}</p>
          <p className="mt-4 text-[13px] text-ink3">Your data has not been changed. Backups are in %LOCALAPPDATA%\finance_tracker\backups.</p>
        </div>
      </div>
    );

  if (auth && (!auth.name || !auth.unlocked)) return <Gate />;

  if (!ready)
    return (
      <div className="flex h-full items-center justify-center">
        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4 }} className="flex flex-col items-center gap-3">
          <Logo size={48} />
          <div className="text-[15px] font-semibold tracking-[-0.01em]">finance_tracker</div>
        </motion.div>
      </div>
    );

  const order: Tab[] = ['overview', 'portfolio', 'entry', 'analytics', 'history', 'reports', 'settings'];
  const idx = order.indexOf(route.tab);
  if (idx !== lastIdx.current) {
    dirRef.current = idx > lastIdx.current ? 1 : -1;
    lastIdx.current = idx;
  }
  const dir = dirRef.current;
  const empty = dataset.snapshots.length === 0;
  const needsData: Tab[] = ['overview', 'analytics', 'history', 'reports', 'portfolio'];

  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      <div className="relative h-full overflow-hidden">
        <Wallpaper />
        <TopNav active={route.tab} />
        <main ref={scroller} className="page-scroll absolute inset-0">
          <div className="mx-auto max-w-page px-6 pb-20 pt-[calc(var(--nav-h)+28px)] lg:px-10">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={route.tab + (route.tab === 'portfolio' ? route.param ?? '' : '')} initial={{ opacity: 0, x: 44 * dir, scale: 0.985 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -30 * dir, transition: { duration: 0.14 } }} transition={{ type: 'spring', stiffness: 300, damping: 28 }}>
                <PageBoundary key={route.tab + (route.param ?? '')}>
                <Suspense fallback={<div className="h-[60vh]" />}>
                  {empty && needsData.includes(route.tab) ? (
                    <Welcome />
                  ) : (
                    <>
                      {route.tab === 'overview' && <Overview />}
                      {route.tab === 'portfolio' && <Portfolio param={route.param} />}
                      {route.tab === 'entry' && <EntrySheet />}
                      {route.tab === 'analytics' && <Analytics param={route.param} />}
                      {route.tab === 'history' && <History param={route.param} />}
                      {route.tab === 'reports' && <Reports />}
                      {route.tab === 'settings' && <Settings param={route.param} />}
                    </>
                  )}
                </Suspense>
                </PageBoundary>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
        <Toaster />
      </div>
    </MotionConfig>
  );
}

function Welcome() {
  const { platform } = useApp();
  const { open, element } = useTrackerImport(() => navigate('overview'));
  return (
    <div className="mx-auto max-w-[760px] py-10 text-center">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 26 }}>
        <div className="mx-auto w-fit"><Logo size={64} /></div>
        <h1 className="mt-6 text-[44px] font-semibold leading-[1.05] tracking-[-0.035em]">Welcome to finance_tracker</h1>
        <p className="mx-auto mt-4 max-w-[560px] text-[17px] leading-relaxed text-ink2">Excel simplicity, with proper portfolio analytics. Bring in your existing tracker, or start a fresh sheet.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button variant="primary" size="lg" onClick={open}>
            <FileSpreadsheet className="h-[18px] w-[18px]" /> Import my Excel tracker
          </Button>
          <Button size="lg" onClick={() => navigate('entry')}>
            <PenLine className="h-[18px] w-[18px]" /> Start with an empty sheet
          </Button>
        </div>
        <div className="mx-auto mt-14 grid max-w-[640px] gap-6 text-left sm:grid-cols-3">
          {[
            { icon: <ShieldCheck className="h-5 w-5" />, t: 'Private by design', d: 'Stored only on this computer, with automatic backups.' },
            { icon: <WifiOff className="h-5 w-5" />, t: 'Fully offline', d: 'No accounts, no telemetry, no internet required.' },
            { icon: <FileSpreadsheet className="h-5 w-5" />, t: 'Your history, intact', d: 'Every snapshot is preserved and never overwritten.' },
          ].map((f) => (
            <div key={f.t}>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl lg-btn text-accent">{f.icon}</div>
              <div className="mt-3 text-[14px] font-semibold">{f.t}</div>
              <div className="mt-1 text-[13px] text-ink2">{f.d}</div>
            </div>
          ))}
        </div>
        {platform?.kind === 'preview' && <p className="mt-10 text-[12px] text-ink3">Browser preview: data is kept in memory only. The desktop app stores it in %LOCALAPPDATA%\finance_tracker.</p>}
      </motion.div>
      {element}
    </div>
  );
}

/** Keeps a failure in one page from taking down the whole window. */
class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('Page error:', error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <h2 className="text-[20px] font-semibold">This page ran into a problem</h2>
        <p className="mt-2 text-[14px] text-ink2">{this.state.error.message}</p>
        <p className="mt-1 text-[13px] text-ink3">Your data is safe. Try another tab, or restart finance_tracker.</p>
        <div className="mt-5">
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
        </div>
      </div>
    );
  }
}
