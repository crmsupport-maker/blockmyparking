import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'subtle' | 'soft' | 'danger' | 'success' | 'link';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const VARIANT: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white shadow-[0_8px_20px_-8px_rgba(11,127,130,0.55)] hover:bg-brand-700 active:bg-brand-800',
  dark: 'bg-ink text-white shadow-[0_8px_20px_-10px_rgba(11,18,32,0.6)] hover:bg-ink-700 active:bg-ink',
  outline: 'border border-ink/15 bg-white text-ink hover:border-ink/25 hover:bg-paper/70',
  ghost: 'text-ink-500 hover:bg-ink/[0.06] hover:text-ink',
  subtle: 'bg-paper text-ink hover:bg-paper-deep',
  soft: 'border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  success: 'bg-leaf-600 text-white hover:bg-leaf-700',
  link: 'text-brand-700 underline-offset-4 hover:underline px-0',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8.5 px-3 text-[13px] rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm rounded-xl gap-2',
  lg: 'h-12 px-5.5 text-[15px] rounded-xl gap-2',
  icon: 'h-10 w-10 rounded-xl',
  'icon-sm': 'h-8 w-8 rounded-lg',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading = false, leftIcon, rightIcon, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-55 active:translate-y-px',
        VARIANT[variant],
        SIZE[size],
        variant === 'link' && 'h-auto active:translate-y-0',
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
});
