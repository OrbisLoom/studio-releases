import { type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import {
  segmentedItemVariants,
  type SegmentedTrackVariants,
  segmentedTrackVariants,
} from './variants';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedControlProps<T extends string> extends SegmentedTrackVariants {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  'aria-label'?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  size = 'sm',
  fullWidth = false,
  className,
  'aria-label': ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(segmentedTrackVariants({ size, fullWidth }), className)}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={cn(
              segmentedItemVariants({ size, active: isActive, fullWidth }),
              opt.disabled && 'opacity-40 pointer-events-none',
            )}
          >
            {opt.icon && <span className="inline-flex size-3.5 shrink-0 [&>svg]:size-full">{opt.icon}</span>}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span className="text-ol-body-xs text-ol-text-tertiary tabular-nums">{opt.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export { segmentedItemVariants, segmentedTrackVariants, type SegmentedTrackVariants };
