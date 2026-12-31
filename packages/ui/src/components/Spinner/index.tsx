import { memo } from 'react';

import { cn } from '../../utils/cn';

export interface SpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const spinnerSizeMap: Record<NonNullable<SpinnerProps['size']>, string> = {
  xs: 'size-3 border-[1.5px]',
  sm: 'size-3.5 border-[1.75px]',
  md: 'size-4 border-2',
  lg: 'size-5 border-2',
};

export const Spinner = memo(function Spinner({ size = 'sm', className }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block rounded-full border-current border-t-transparent animate-spin shrink-0',
        spinnerSizeMap[size],
        className,
      )}
    />
  );
});

export interface TopActivityBarProps {
  active: boolean;
  tone?: 'highlight' | 'ai';
  className?: string;
}

/**
 * Ultra-subtle 2px sweeping progress rail pinned to the top viewport edge.
 * Signals background async work without interrupting the canvas.
 */
export const TopActivityBar = memo(function TopActivityBar({
  active,
  tone = 'ai',
  className,
}: TopActivityBarProps) {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-busy="true"
      aria-label="Operation in progress"
      className={cn(
        'fixed top-0 inset-x-0 h-[2px] z-[90] overflow-hidden pointer-events-none bg-ol-bg-overlay',
        className,
      )}
    >
      <div
        className={cn(
          'h-full w-2/5 rounded-full ol-animate-indeterminate',
          tone === 'ai'
            ? 'bg-gradient-to-r from-transparent via-ol-bg-ai to-ol-bg-highlight'
            : 'bg-gradient-to-r from-transparent via-ol-bg-highlight to-transparent',
        )}
      />
    </div>
  );
});

export interface SkeletonProps {
  className?: string;
}

export const Skeleton = memo(function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-ol-6 bg-gradient-to-r from-ol-bg-overlay via-ol-bg-overlay-active to-ol-bg-overlay ol-animate-shimmer',
        className,
      )}
    />
  );
});
