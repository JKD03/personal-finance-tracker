// First-run setup (name, optional password) and the unlock screen.
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { errorMessage, useApp } from '../lib/store';
import { Lens } from './glass/Lens';
import { Wallpaper } from './glass/Wallpaper';
import { Logo } from './TopNav';
import { Button, Field, Input, Switch, useMotionOK } from './ui/primitives';

export function Gate() {
  const { auth } = useApp();
  // Stay in setup until it finishes, even though the name is saved part-way through.
  const [setup] = useState(!auth?.name);
  const ok = useMotionOK();
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden p-6">
      <Wallpaper />
      <motion.div initial={ok ? { scale: 0.86, y: 30 } : false} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }} className="lit relative isolate w-full max-w-[440px] rounded-[40px] p-9">
        <Lens radius={40} bezel={34} strength={90} blur={10} />
        <div className="mb-6 flex items-center gap-2.5 text-[15px] font-semibold"><Logo size={30} /> finance_tracker</div>
        {setup ? <Setup /> : <Unlock />}
      </motion.div>
    </div>
  );
}

function Setup() {
  const { platform, refreshAuth } = useApp();
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [protect, setProtect] = useState(false);
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (step === 1) {
      if (!name.trim()) return setError('Enter a name to continue.');
      return setStep(2);
    }
    if (protect && pw.length < 4) return setError('Use at least 4 characters.');
    if (protect && pw !== again) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      await platform!.auth.setName(name);
      if (protect) await platform!.auth.setPassword('', pw);
      await refreshAuth();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 320, damping: 26 }}>
          {step === 1 ? (
            <>
              <h1 className="text-[34px] font-semibold leading-[1.06] tracking-[-0.035em]">What should we call you?</h1>
              <Input aria-label="Your name" className="mt-6 h-12 rounded-[16px] px-4 text-[17px]" autoFocus maxLength={40} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
            </>
          ) : (
            <>
              <h1 className="text-[34px] font-semibold leading-[1.06] tracking-[-0.035em]">Hi, {name.trim()}</h1>
              <div className="mt-4"><Switch checked={protect} onCheckedChange={(v) => { setProtect(v); setError(''); }} label="Protect with a password" description="You will type it each time you open the app." /></div>
              {protect && (
                <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="mt-2 space-y-4">
                  <Field label="Password"><Input type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
                  <Field label="Password again" hint="There is no way to recover a forgotten password yet, so keep it somewhere safe."><Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
                </motion.div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <p role="alert" className="mt-3 min-h-[20px] text-[13px] text-neg">{error}</p>
      <div className="mt-2 flex items-center justify-between">
        {step === 2 ? <Button type="button" variant="ghost" onClick={() => setStep(1)}>Back</Button> : <span />}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>{step === 1 ? 'Continue' : protect ? 'Set password and open' : 'Open without a password'} <ArrowRight className="h-4 w-4" /></Button>
      </div>
    </form>
  );
}

function Unlock() {
  const { auth, platform, refreshAuth } = useApp();
  const [pw, setPw] = useState('');
  const [tries, setTries] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    try {
      if (await platform!.auth.unlock(pw)) return await refreshAuth();
      setError('That password is not correct.');
      setTries((t) => t + 1);
      setPw('');
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  };
  return (
    <form onSubmit={submit}>
      <h1 className="text-[34px] font-semibold leading-[1.06] tracking-[-0.035em]">Hi, {auth?.name}</h1>
      <p className="mt-2 text-[15px] text-ink2">Enter your password to open finance_tracker.</p>
      <div key={tries} className={`mt-6 flex gap-3 ${tries ? 'shake' : ''}`}>
        <Input aria-label="Password" type="password" autoComplete="current-password" autoFocus className="h-12 rounded-[16px] px-4 text-[17px]" value={pw} onChange={(e) => { setPw(e.target.value); setError(''); }} />
        <Button type="submit" variant="primary" className="h-12 px-5" disabled={!pw || busy}><Lock className="h-4 w-4" /> Unlock</Button>
      </div>
      <p role="alert" className="mt-3 min-h-[20px] text-[13px] text-neg">{error}</p>
    </form>
  );
}
