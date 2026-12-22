import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'subtle' | 'soft' | 'danger' | 'success' | 'link';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-[#1E40AF] text-white hover:bg-[#1E3A8A] active:bg-[#1E3A8A]',
  dark: 'bg-[#0F1B2D] text-white hover:bg-[#1E293B] active:bg-[#0F1B2D]',
  outline: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100',
  ghost: 'text-slate-500 hover:bg-slate-100 hover:text-slate-900',
  subtle: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
  soft: 'border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
  link: 'text-[#1E40AF] underline-offset-4 hover:underline px-0',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs rounded-md gap-1.5',
  md: 'h-9 px-4 text-sm rounded-md gap-2',
  lg: 'h-10 px-5 text-sm rounded-md gap-2',
  icon: 'h-9 w-9 rounded-md',
  'icon-sm': 'h-8 w-8 rounded-md',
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
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
        VARIANT[variant],
        SIZE[size],
        variant === 'link' && 'h-auto',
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
