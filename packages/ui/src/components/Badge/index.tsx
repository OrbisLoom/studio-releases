import { forwardRef, type HTMLAttributes, memo } from 'react';

import { cn } from '../../utils/cn';
import { type BadgeVariants, badgeVariants } from './variants';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, BadgeVariants {
  dot?: boolean;
  pulseDot?: boolean;
}

export const Badge = memo(
  forwardRef<HTMLSpanElement, BadgeProps>(
    ({ className, tone, size, pill, dot = false, pulseDot = false, children, ...props }, ref) => (
      <span ref={ref} className={cn(badgeVariants({ tone, size, pill }), className)} {...props}>
        {(dot || pulseDot) && (
          <span
            className={cn(
              'size-1.5 rounded-full bg-current shrink-0',
              pulseDot && 'ol-animate-pulse-dot',
            )}
            aria-hidden="true"
          />
        )}
        {children}
      </span>
    ),
  ),
);

Badge.displayName = 'Badge';
export { badgeVariants, type BadgeVariants };
