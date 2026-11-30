import { cn } from '@/lib/utils';

/** The maker's mark, set small in a corner (same style as the Sales Dangal board). */
export function Signature({ className }: { className?: string }) {
  return (
    <p className={cn('select-none text-[11px] font-semibold uppercase tracking-[0.24em] text-muted', className)}>
      <span className="sr-only">Made by </span>Garvit
    </p>
  );
}
