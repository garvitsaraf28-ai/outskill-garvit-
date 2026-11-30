// Small, accessible UI kit (shadcn-style, built on Radix primitives + Tailwind).

import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X, XCircle } from 'lucide-react';
import { Checkbox as RCheckbox, Dialog as RDialog, Slot, Switch as RSwitch, Tabs as RTabs, Tooltip as RTooltip } from 'radix-ui';
import { forwardRef, useId, type ComponentProps, type HTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

// ------------------------------------------------------------------ Button

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-brand-fg shadow-sm hover:bg-brand-strong',
        secondary: 'bg-surface-2 text-fg hover:bg-line/70',
        outline: 'border border-line bg-surface text-fg hover:bg-surface-2',
        ghost: 'text-fg hover:bg-surface-2',
        danger: 'bg-red-700 text-white hover:bg-red-800',
        link: 'text-brand-text underline-offset-4 hover:underline px-0 h-auto',
      },
      size: { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4', lg: 'h-11 px-5 text-[15px]', icon: 'size-9' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> { asChild?: boolean; loading?: boolean }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {asChild ? children : <>{loading && <Loader2 className="animate-spin" aria-hidden />}{children}</>}
    </Comp>
  );
});
Button.displayName = 'Button';

// ------------------------------------------------------------------ Card

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('rounded-xl border border-line bg-surface shadow-card', className)} {...p} />;
export const CardHeader = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('flex flex-col gap-1 p-5 pb-3', className)} {...p} />;
export const CardTitle = ({ className, as: As = 'h2', ...p }: HTMLAttributes<HTMLHeadingElement> & { as?: 'h2' | 'h3' | 'h4' }) => <As className={cn('text-[15px] font-semibold leading-tight', className)} {...p} />;
export const CardDescription = ({ className, ...p }: HTMLAttributes<HTMLParagraphElement>) => <p className={cn('text-sm text-muted', className)} {...p} />;
export const CardContent = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('p-5 pt-2', className)} {...p} />;
export const CardFooter = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('flex items-center gap-2 border-t border-line px-5 py-3', className)} {...p} />;

// ------------------------------------------------------------------ Badge

const tones = {
  neutral: 'bg-surface-2 text-fg/80 ring-line',
  brand: 'bg-brand-soft text-brand-text ring-brand/25',
  info: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:ring-sky-800',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-800',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-800',
  danger: 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/60 dark:text-red-200 dark:ring-red-800',
  violet: 'bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:ring-violet-800',
  orange: 'bg-orange-50 text-orange-900 ring-orange-200 dark:bg-orange-950/60 dark:text-orange-200 dark:ring-orange-800',
} as const;
export type Tone = keyof typeof tones;
export const Badge = ({ tone = 'neutral', className, ...p }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tones[tone], className)} {...p} />
);

// ------------------------------------------------------------------ Form controls

const control = 'w-full rounded-lg border border-line bg-surface px-3 text-sm text-fg placeholder:text-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-red-600';
export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(({ className, ...p }, ref) => <input ref={ref} className={cn(control, 'h-10', className)} {...p} />);
Input.displayName = 'Input';
export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn(control, 'min-h-24 py-2 leading-relaxed', className)} {...p} />);
Textarea.displayName = 'Textarea';
export const Select = forwardRef<HTMLSelectElement, ComponentProps<'select'>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn(control, 'h-10 appearance-none bg-[length:16px] bg-[right_0.6rem_center] bg-no-repeat pr-9', "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]", className)} {...p} />
));
Select.displayName = 'Select';
export const Label = ({ className, ...p }: ComponentProps<'label'>) => <label className={cn('text-sm font-medium text-fg', className)} {...p} />;

/** Label + control + hint + error, with ids wired for screen readers. */
export function Field({ label, hint, error, required, children, className, optional }: {
  label: ReactNode; hint?: ReactNode; error?: string | null; required?: boolean; optional?: boolean; className?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; required?: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>
        {label}
        {required && <span className="ml-0.5 text-red-700 dark:text-red-400" aria-hidden>*</span>}
        {optional && <span className="ml-1.5 text-xs font-normal text-muted">(optional)</span>}
      </Label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': [hintId, errId].filter(Boolean).join(' ') || undefined, required })}
      {hint && <p id={hintId} className="text-xs text-muted">{hint}</p>}
      {error && <p id={errId} className="flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400"><XCircle className="size-3.5" aria-hidden />{error}</p>}
    </div>
  );
}

export function Checkbox({ className, ...p }: ComponentProps<typeof RCheckbox.Root>) {
  return (
    <RCheckbox.Root className={cn('peer grid size-[18px] shrink-0 place-items-center rounded border border-line bg-surface data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:bg-brand text-brand-fg', className)} {...p}>
      <RCheckbox.Indicator>
        <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m3.5 8.5 3 3 6-7" /></svg>
      </RCheckbox.Indicator>
    </RCheckbox.Root>
  );
}

export function Switch({ className, ...p }: ComponentProps<typeof RSwitch.Root>) {
  return (
    <RSwitch.Root className={cn('relative inline-flex h-6 w-10 shrink-0 items-center rounded-full bg-line transition-colors data-[state=checked]:bg-brand disabled:opacity-50', className)} {...p}>
      <RSwitch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </RSwitch.Root>
  );
}

/** Large selectable options (radio semantics). */
export function ChoiceCards<T extends string>({ name, value, onChange, options, columns = 2, invalid }: {
  name: string; value: T | null; onChange: (v: T) => void; options: { value: T; label: ReactNode; description?: ReactNode; icon?: ReactNode }[]; columns?: 1 | 2 | 3; invalid?: boolean;
}) {
  return (
    <div role="radiogroup" aria-invalid={invalid || undefined} className={cn('grid gap-2', columns === 1 ? 'grid-cols-1' : columns === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3')}>
      {options.map((o) => {
        const checked = value === o.value;
        return (
          <label key={o.value} className={cn('flex cursor-pointer gap-3 rounded-xl border bg-surface p-3.5 text-left transition-colors hover:border-brand/50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand', checked ? 'border-brand bg-brand-soft' : 'border-line')}>
            <input type="radio" className="sr-only" name={name} value={o.value} checked={checked} onChange={() => onChange(o.value)} />
            {o.icon && <span className={cn('mt-0.5 shrink-0', checked ? 'text-brand-text' : 'text-muted')} aria-hidden>{o.icon}</span>}
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{o.label}</span>
              {o.description && <span className="text-xs text-muted">{o.description}</span>}
            </span>
            <span className={cn('ml-auto mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border', checked ? 'border-brand' : 'border-line')} aria-hidden>
              {checked && <span className="size-2 rounded-full bg-brand" />}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** Yes / No as a compact segmented radio group. */
export function YesNo({ name, value, onChange, labels = ['Yes', 'No'] }: { name: string; value: boolean | null; onChange: (v: boolean) => void; labels?: [string, string] }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
      {[true, false].map((v, i) => (
        <label key={String(v)} className={cn('cursor-pointer rounded-md px-4 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand', value === v ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-surface-2')}>
          <input type="radio" className="sr-only" name={name} checked={value === v} onChange={() => onChange(v)} />
          {labels[i]}
        </label>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Dialog

export const Dialog = RDialog.Root;
export const DialogTrigger = RDialog.Trigger;
export const DialogClose = RDialog.Close;
export function DialogContent({ title, description, children, className, wide }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] data-[state=open]:animate-in" />
      <RDialog.Content className={cn('fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-2xl focus:outline-none', wide ? 'max-w-2xl' : 'max-w-lg', className)}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <RDialog.Title className="text-lg font-semibold leading-tight">{title}</RDialog.Title>
            {description ? <RDialog.Description className="mt-1 text-sm text-muted">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</RDialog.Description>}
          </div>
          <RDialog.Close className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close"><X className="size-5" /></RDialog.Close>
        </div>
        {children}
      </RDialog.Content>
    </RDialog.Portal>
  );
}
export const DialogFooter = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...p} />;

// ------------------------------------------------------------------ Tabs

export const Tabs = RTabs.Root;
export const TabsContent = RTabs.Content;
export function TabsList({ className, ...p }: ComponentProps<typeof RTabs.List>) {
  return <RTabs.List className={cn('inline-flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2 p-1', className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: ComponentProps<typeof RTabs.Trigger>) {
  return <RTabs.Trigger className={cn('rounded-md px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:text-fg data-[state=active]:bg-surface data-[state=active]:text-fg data-[state=active]:shadow-sm', className)} {...p} />;
}

/** A small set of mutually exclusive buttons (aria-pressed), for view switches. */
export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors [&_svg]:size-4', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Tooltip

export function InfoTip({ children, label = 'More information' }: { children: ReactNode; label?: string }) {
  return (
    <RTooltip.Provider delayDuration={150}>
      <RTooltip.Root>
        <RTooltip.Trigger asChild>
          <button type="button" className="inline-grid size-5 place-items-center rounded-full text-muted hover:text-fg" aria-label={label}><Info className="size-3.5" /></button>
        </RTooltip.Trigger>
        <RTooltip.Portal>
          <RTooltip.Content sideOffset={6} className="z-50 max-w-xs rounded-lg bg-fg px-3 py-2 text-xs leading-relaxed text-bg shadow-lg">
            {children}
            <RTooltip.Arrow className="fill-fg" />
          </RTooltip.Content>
        </RTooltip.Portal>
      </RTooltip.Root>
    </RTooltip.Provider>
  );
}

// ------------------------------------------------------------------ Feedback states

export const Skeleton = ({ className }: { className?: string }) => <div className={cn('animate-pulse rounded-md bg-surface-2', className)} aria-hidden />;
export const Spinner = ({ className, label = 'Loading' }: { className?: string; label?: string }) => (
  <span role="status" className={cn('inline-flex items-center gap-2 text-sm text-muted', className)}><Loader2 className="size-4 animate-spin" aria-hidden />{label}</span>
);

export function Callout({ tone = 'info', title, children, className, icon }: { tone?: 'info' | 'warning' | 'danger' | 'success' | 'brand'; title?: ReactNode; children?: ReactNode; className?: string; icon?: ReactNode }) {
  const map = {
    info: ['border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100', <Info key="i" />],
    warning: ['border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100', <AlertTriangle key="w" />],
    danger: ['border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100', <XCircle key="d" />],
    success: ['border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100', <CheckCircle2 key="s" />],
    brand: ['border-brand/25 bg-brand-soft text-fg', <Info key="b" />],
  } as const;
  const [cls, ic] = map[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : undefined} className={cn('flex gap-3 rounded-xl border p-4 text-sm [&_svg]:size-[18px]', cls, className)}>
      <span className="mt-px shrink-0" aria-hidden>{icon ?? ic}</span>
      <div className="flex min-w-0 flex-col gap-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-12 text-center', className)}>
      {icon && <div className="mb-1 grid size-12 place-items-center rounded-full bg-surface-2 text-muted [&_svg]:size-6" aria-hidden>{icon}</div>}
      <p className="font-semibold">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <Callout tone="danger" title="We could not load this">
      <p>{msg}</p>
      {retry && <Button size="sm" variant="outline" className="mt-2" onClick={retry}>Try again</Button>}
    </Callout>
  );
}

// ------------------------------------------------------------------ Table

export const TableWrap = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('overflow-x-auto rounded-xl border border-line bg-surface', className)} {...p} />;
export const Table = ({ className, ...p }: ComponentProps<'table'>) => <table className={cn('w-full border-collapse text-sm', className)} {...p} />;
export const Th = ({ className, ...p }: ComponentProps<'th'>) => <th scope="col" className={cn('border-b border-line bg-surface-2/60 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted', className)} {...p} />;
export const Td = ({ className, ...p }: ComponentProps<'td'>) => <td className={cn('border-b border-line px-3 py-2.5 align-middle', className)} {...p} />;

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <p className="text-xs text-muted">{total} result{total === 1 ? '' : 's'}</p>;
  return (
    <nav className="flex items-center justify-between gap-3 text-sm" aria-label="Pagination">
      <p className="text-xs text-muted">{(page - 1) * pageSize + 1}-{Math.min(total, page * pageSize)} of {total}</p>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft /></Button>
        <span className="px-2 text-xs text-muted">Page {page} of {pages}</span>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight /></Button>
      </div>
    </nav>
  );
}

// ------------------------------------------------------------------ Layout helpers

export function PageHeader({ title, description, actions, eyebrow, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium uppercase tracking-wider text-brand-text">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone, info, icon, to }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'danger' | 'warning' | 'success' | 'brand'; info?: ReactNode; icon?: ReactNode; to?: string }) {
  const toneCls = tone === 'danger' ? 'text-red-700 dark:text-red-400' : tone === 'warning' ? 'text-amber-700 dark:text-amber-400' : tone === 'success' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'brand' ? 'text-brand-text' : '';
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {icon && <span className="[&_svg]:size-3.5" aria-hidden>{icon}</span>}
        <span>{label}</span>
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      <div className={cn('mt-1.5 text-2xl font-semibold tabular', toneCls)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </>
  );
  return to
    ? <Link to={to} className="block rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-brand/40">{body}</Link>
    : <div className="rounded-xl border border-line bg-surface p-4 shadow-card">{body}</div>;
}

export const Separator = ({ className }: { className?: string }) => <hr className={cn('border-line', className)} />;

export function DefinitionList({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-sm', className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v === '' || v === null || v === undefined ? <span className="text-muted">-</span> : v}</dd>
        </div>
      ))}
    </dl>
  );
}
