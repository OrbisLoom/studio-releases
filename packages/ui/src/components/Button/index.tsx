import { type ButtonHTMLAttributes, forwardRef, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import { Spinner } from '../Spinner';
import { type ButtonVariants, buttonVariants } from './variants';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonVariants {
  leadIcon?: ReactNode;
  trailingIcon?: ReactNode;
  caption?: ReactNode;
  loading?: boolean;
}

const iconSizes: Record<NonNullable<ButtonVariants['size']>, string> = {
  lg: 'size-[18px]',
  md: 'size-4',
  sm: 'size-[15px]',
  xs: 'size-3.5',
};

/**
 * Zero-layout-shift Button: during `loading`, inner content remains mounted with `opacity-0`
 * while a centered Spinner overlays it so button width never jumps or pushes neighbors.
 */
export const Button = memo(
  forwardRef<HTMLButtonElement, ButtonProps>(
    (
      {
        className,
        variant = 'invert',
        size = 'sm',
        rounded = false,
        leadIcon,
        trailingIcon,
        caption,
        loading = false,
        disabled,
        type = 'button',
        children,
        ...props
      },
      ref,
    ) => {
      const iconCls = iconSizes[size ?? 'sm'];
      return (
        <button
          ref={ref}
          type={type}
          disabled={disabled || loading}
          aria-busy={loading || undefined}
          className={cn('relative', buttonVariants({ variant, size, rounded }), className)}
          {...props}
        >
          <span
            className={cn(
              'inline-flex items-center justify-center gap-[inherit] min-w-0 transition-opacity duration-100',
              loading && 'opacity-0',
            )}
          >
            {leadIcon && (
              <span className={cn('inline-flex items-center justify-center shrink-0 [&>svg]:size-full', iconCls)}>
                {leadIcon}
              </span>
            )}
            {children && <span className="whitespace-nowrap truncate">{children}</span>}
            {trailingIcon && (
              <span className={cn('inline-flex items-center justify-center shrink-0 [&>svg]:size-full', iconCls)}>
                {trailingIcon}
              </span>
            )}
            {caption && (
              <span className="inline-flex items-center gap-0.5 text-ol-body-xs opacity-70 shrink-0">{caption}</span>
            )}
          </span>
          {loading && (
            <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Spinner size={size === 'xs' ? 'xs' : 'sm'} />
            </span>
          )}
        </button>
      );
    },
  ),
);

Button.displayName = 'Button';
export { buttonVariants, type ButtonVariants };
