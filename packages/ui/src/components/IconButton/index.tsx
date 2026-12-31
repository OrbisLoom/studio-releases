import { type ButtonHTMLAttributes, forwardRef, memo } from 'react';

import { cn } from '../../utils/cn';
import { Spinner } from '../Spinner';
import { type IconButtonVariants, iconButtonVariants } from './variants';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, IconButtonVariants {
  /** Shows a crisp spinner in place of the icon and prevents duplicate clicks */
  loading?: boolean;
}

export const IconButton = memo(
  forwardRef<HTMLButtonElement, IconButtonProps>(
    (
      { className, variant, size = 'sm', active, rounded, loading = false, disabled, type = 'button', children, ...props },
      ref,
    ) => (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        data-active={active ? 'true' : undefined}
        className={cn(iconButtonVariants({ variant, size, active, rounded }), className)}
        {...props}
      >
        {loading ? <Spinner size={size === 'xs' ? 'xs' : 'sm'} /> : children}
      </button>
    ),
  ),
);

IconButton.displayName = 'IconButton';
export { iconButtonVariants, type IconButtonVariants };
