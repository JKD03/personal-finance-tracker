import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Lens } from '../glass/Lens';
import { Button, Input, useMotionOK } from './primitives';
import { cn } from './cn';
import { useApp } from '../../lib/store';

/**
 * Modal sheet rendered as a Liquid Glass panel. The overlay and the panel are both direct
 * children of their own glass root, as the library requires.
 */
export function GlassDialog({ open, onOpenChange, title, description, children, footer, width = 520 }: { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; width?: number }) {
  const ok = useMotionOK();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <div className="fixed inset-0 z-50">
            <div className="flex h-full w-full items-center justify-center p-6">
              <DialogPrimitive.Overlay asChild forceMount>
                <motion.div className="fixed inset-0 bg-[rgb(var(--cast)/0.22)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: ok ? 0.2 : 0 }} />
              </DialogPrimitive.Overlay>
              <DialogPrimitive.Content
                forceMount
                className="relative max-h-[86vh] w-full outline-none"
                style={{ maxWidth: width }}
              >
                <motion.div initial={ok ? { scale: 0.86, y: 26 } : false} animate={{ scale: 1, y: 0 }} exit={ok ? { opacity: 0, scale: 0.94, y: 10 } : { opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 26 }} className="relative isolate flex max-h-[86vh] flex-col">
                  <Lens radius={32} bezel={26} strength={70} blur={16} className="dialog-lens" />
                  <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
                    <div>
                      <DialogPrimitive.Title className="text-[17px] font-semibold tracking-[-0.015em] text-ink">{title}</DialogPrimitive.Title>
                      {description ? <DialogPrimitive.Description className="mt-1 text-[13px] leading-relaxed text-ink2">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</DialogPrimitive.Description>}
                    </div>
                    <DialogPrimitive.Close className="-mr-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink2 hover:bg-ink/5 hover:text-ink" aria-label="Close">
                      <X className="h-4 w-4" />
                    </DialogPrimitive.Close>
                  </div>
                  <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-3">{children}</div>
                  {footer && <div className="flex items-center justify-end gap-2 px-6 pb-5 pt-3">{footer}</div>}
                </motion.div>
              </DialogPrimitive.Content>
            </div>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

/** Confirmation for destructive actions. Optionally requires typing a word to proceed. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', destructive, requireText, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description: ReactNode; confirmLabel?: string; destructive?: boolean; requireText?: string; onConfirm: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const blocked = !!requireText && typed.trim().toLowerCase() !== requireText.toLowerCase();
  return (
    <GlassDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTyped('');
        onOpenChange(o);
      }}
      title={title}
      width={460}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            disabled={busy || blocked}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                setTyped('');
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-[14px] leading-relaxed text-ink2">{description}</div>
      {requireText && (
        <div className="mt-4">
          <div className="mb-1.5 text-[12px] text-ink2">
            Type <span className="font-semibold text-ink">{requireText}</span> to confirm
          </div>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
        </div>
      )}
    </GlassDialog>
  );
}

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  const ok = useMotionOK();
  return (
    <div className="pointer-events-none fixed bottom-6 right-6 z-[90] flex w-[360px] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info;
          return (
            <motion.div
              key={t.id}
              layout={ok}
              initial={ok ? { opacity: 0, y: 16, scale: 0.98 } : false}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={ok ? { opacity: 0, x: 40 } : { opacity: 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 34 }}
              className="pointer-events-auto flex items-start gap-3 lg-float rounded-[22px] px-4 py-3.5"
              onClick={() => dismissToast(t.id)}
            >
              <Icon className={cn('mt-0.5 h-[18px] w-[18px] shrink-0', t.tone === 'success' ? 'text-pos' : t.tone === 'error' ? 'text-neg' : 'text-accent')} />
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-ink">{t.title}</div>
                {t.detail && <div className="mt-0.5 break-words text-[12.5px] text-ink2">{t.detail}</div>}
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
