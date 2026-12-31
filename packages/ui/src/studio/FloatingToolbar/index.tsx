import { forwardRef, type HTMLAttributes, memo } from 'react';

import { cn } from '../../utils/cn';

export interface FloatingToolbarProps extends HTMLAttributes<HTMLDivElement> {
  density?: 'compact' | 'comfortable';
  glass?: boolean;
}

/**
 * Lovart-inspired floating toolbar shell (`ToolbarBox` counterpart).
 * Frosted glass with subtle saturation lift and specular top hairline.
 */
export const FloatingToolbar = memo(
  forwardRef<HTMLDivElement, FloatingToolbarProps>(
    ({ className, density = 'comfortable', glass = true, ...props }, ref) => (
      <div
        ref={ref}
        className={cn(
          'ol-floating-toolbar inline-flex items-center gap-1.5 border border-ol-border-l1 shadow-ol-200 select-none',
          glass ? 'bg-ol-bg-float/95 backdrop-blur-md' : 'bg-ol-bg-float',
          density === 'compact' ? 'h-10 px-2 rounded-ol-10' : 'h-11 px-2.5 rounded-ol-12',
          className,
        )}
        {...props}
      />
    ),
  ),
);
FloatingToolbar.displayName = 'FloatingToolbar';

export function ToolbarDivider({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('w-px h-4 bg-ol-border-l2 mx-0.5 shrink-0', className)} />;
}
