import { animate, motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { AlertTriangle, Info } from 'lucide-react';
import { cn } from './cn';
import { useApp } from '../../lib/store';

export const spring = { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 } as const;
/** Under-damped: glass that wobbles as it settles. */
export const jelly = { type: 'spring', stiffness: 520, damping: 15, mass: 0.7 } as const;
export const softSpring = { type: 'spring', stiffness: 260, damping: 30 } as const;

export function useMotionOK() {
  const prefersReduced = useReducedMotion();
  const { settings } = useApp();
  return !prefersReduced && !settings.reduceMotion;
}

// ---------------- Button ----------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'plain';
type Size = 'sm' | 'md' | 'lg' | 'icon';
const variants: Record<Variant, string> = {
  primary: 'lit lg-btn lg-tint [--tint:#0066d6]',
  secondary: 'lit lg-btn text-ink',
  ghost: 'bg-transparent text-ink hover:bg-ink/5',
  danger: 'lit lg-btn lg-tint [--tint:#c8261c]',
  plain: 'bg-transparent text-accent hover:text-accent/80 px-0',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-full',
  md: 'h-9 px-4 text-[13px] gap-2 rounded-full',
  lg: 'h-11 px-6 text-[15px] gap-2 rounded-full',
  icon: 'h-9 w-9 rounded-full justify-center',
};

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant;
  size?: Size;
  children?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'secondary', size = 'md', className, children, disabled, ...rest }, ref) {
  const ok = useMotionOK();
  return (
    <motion.button
      ref={ref}
      whileHover={ok && !disabled ? { scale: 1.035 } : undefined}
      whileTap={ok && !disabled ? { scaleX: 1.05, scaleY: 0.9 } : undefined}
      transition={jelly}
      disabled={disabled}
      className={cn('inline-flex select-none items-center whitespace-nowrap font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40', variants[variant], sizes[size], className)}
      {...rest}
    >
      {children}
    </motion.button>
  );
});

// ---------------- Surfaces ----------------
export function Card({ className, children, ...rest }: HTMLMotionProps<'div'> & { children?: ReactNode }) {
  return (
    <motion.div className={cn('lg-card lit rounded-[28px]', className)} {...rest}>
      {children}
    </motion.div>
  );
}

export function SectionTitle({ title, subtitle, right, className }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h2 className="text-[20px] font-semibold tracking-[-0.022em] text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-ink2">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, right }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
      <div>
        {eyebrow && <div className="mb-1.5 text-[13px] font-medium text-ink2">{eyebrow}</div>}
        <h1 className="text-[44px] font-semibold leading-[1.04] tracking-[-0.035em] text-ink">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink2">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

// ---------------- Segmented control ----------------
export function Segmented<T extends string>({ value, onChange, options, size = 'md', className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md'; className?: string }) {
  const id = useId();
  const ok = useMotionOK();
  return (
    <div role="tablist" className={cn('lg-well inline-flex items-center rounded-full p-[3px]', className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn('relative rounded-full font-medium transition-colors', size === 'sm' ? 'h-7 px-3 text-[12px]' : 'h-8 px-4 text-[13px]', active ? 'text-ink' : 'text-ink2 hover:text-ink')}
          >
            {active && <motion.span layoutId={`seg-${id}`} transition={ok ? spring : { duration: 0 }} className="absolute inset-0">
              <span className="droplet lg-btn absolute inset-0 rounded-full !bg-[var(--thumb)]" />
            </motion.span>}
            <span className="relative z-10">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------- Form controls ----------------
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn('h-9 w-full lg-field rounded-[12px] px-3 text-[14px] text-ink outline-none transition-shadow placeholder:text-ink3 focus:shadow-[0_0_0_3px_rgb(var(--accent)/0.15)]', className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('h-9 w-full appearance-none lg-field !bg-[color:var(--field)] rounded-[12px] bg-[length:10px] bg-[right_12px_center] bg-no-repeat px-3 pr-8 text-[14px] text-ink outline-none focus:shadow-[0_0_0_3px_rgb(var(--accent)/0.15)]', className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%236E6E73' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")" }} {...rest}>
      {children}
    </select>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-[12px] font-medium text-ink2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-ink3">{hint}</span>}
    </label>
  );
}

export function Switch({ checked, onCheckedChange, label, description }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <div>
        <div className="text-[14px] text-ink">{label}</div>
        {description && <div className="mt-0.5 text-[12.5px] text-ink2">{description}</div>}
      </div>
      <SwitchPrimitive.Root checked={checked} onCheckedChange={onCheckedChange} className="sw lg-well">
        <SwitchPrimitive.Thumb className="sw-thumb" />
      </SwitchPrimitive.Root>
    </div>
  );
}

// ---------------- Tooltip ----------------
export function Tip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root delayDuration={250}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={6} className="z-[100] max-w-xs pop lg-float rounded-2xl px-3.5 py-2.5 text-[12px] leading-snug text-ink">
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

// ---------------- Numbers ----------------
/** Counts smoothly from the previous value to the new one. */
export function AnimatedNumber({ value, format, className }: { value: number | null; format: (n: number | null) => string; className?: string }) {
  const ok = useMotionOK();
  const [display, setDisplay] = useState<number | null>(value);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (value === null || !ok) {
      setDisplay(value);
      prev.current = value;
      return;
    }
    const from = prev.current ?? value * 0.92;
    prev.current = value;
    const controls = animate(from, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setDisplay(v) });
    return () => controls.stop();
  }, [value, ok]);
  return <span className={cn('num', className)}>{format(display)}</span>;
}

export function Delta({ value, children, className }: { value: number | null | undefined; children: ReactNode; className?: string }) {
  const tone = value === null || value === undefined || Math.abs(value) < 1e-9 ? 'text-ink2' : value > 0 ? 'text-pos' : 'text-neg';
  return <span className={cn('num', tone, className)}>{children}</span>;
}

export function Badge({ tone = 'neutral', children, className }: { tone?: 'neutral' | 'accent' | 'warn' | 'pos' | 'neg'; children: ReactNode; className?: string }) {
  const t = { neutral: 'bg-bg2 text-ink2', accent: 'bg-accent/10 text-accent', warn: 'bg-warn/10 text-warn', pos: 'bg-pos/10 text-pos', neg: 'bg-neg/10 text-neg' }[tone];
  return <span className={cn('inline-flex h-[20px] items-center rounded-full px-2 text-[11px] font-medium', t, className)}>{children}</span>;
}

export function Notice({ tone = 'info', title, children, action, className }: { tone?: 'info' | 'warn'; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const Icon = tone === 'warn' ? AlertTriangle : Info;
  return (
    <div className={cn('flex items-start gap-3 lg-card rounded-[22px] px-5 py-3.5 text-[13px] text-ink', className)}>
      <Icon className={cn('mt-[1px] h-4 w-4 shrink-0', tone === 'warn' ? 'text-warn' : 'text-accent')} strokeWidth={2} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className="text-ink2">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      {icon && <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-bg2 text-ink2">{icon}</div>}
      <div className="text-[17px] font-semibold text-ink">{title}</div>
      {children && <div className="mt-1.5 max-w-md text-[14px] text-ink2">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Tip content={label}>
      <button aria-label={label} className={cn('inline-flex h-8 w-8 items-center justify-center rounded-full text-ink2 transition-colors hover:bg-ink/5 hover:text-ink disabled:opacity-40', className)} {...rest}>
        {children}
      </button>
    </Tip>
  );
}
