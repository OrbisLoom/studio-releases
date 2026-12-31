import { CheckIcon } from '@orbisloom/icons';
import { forwardRef, type InputHTMLAttributes, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: ReactNode;
  description?: ReactNode;
}

export const Checkbox = memo(
  forwardRef<HTMLInputElement, CheckboxProps>(
    ({ className, label, description, checked, disabled, onChange, ...props }, ref) => (
      <label
        className={cn(
          'ol-checkbox inline-flex items-start gap-2 select-none cursor-pointer',
          disabled && 'opacity-45 pointer-events-none',
          className,
        )}
      >
        <span className="relative inline-flex items-center justify-center mt-0.5 shrink-0">
          <input
            ref={ref}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={onChange}
            className="peer sr-only"
            {...props}
          />
          <span
            className={cn(
              'size-4 rounded-ol-4 border border-ol-border-l2 bg-ol-bg-input flex items-center justify-center transition-colors duration-150',
              'peer-hover:border-ol-border-l3',
              'peer-focus-visible:ring-2 peer-focus-visible:ring-ol-border-ring',
              'peer-checked:bg-ol-bg-highlight peer-checked:border-ol-bg-highlight peer-checked:text-ol-text-onaccent',
            )}
          >
            {checked && <CheckIcon size={11} strokeWidth={2.2} />}
          </span>
        </span>
        {(label || description) && (
          <span className="flex flex-col gap-0.5">
            {label && <span className="text-ol-body-sm text-ol-text-default leading-tight">{label}</span>}
            {description && <span className="text-ol-body-xs text-ol-text-tertiary leading-snug">{description}</span>}
          </span>
        )}
      </label>
    ),
  ),
);

Checkbox.displayName = 'Checkbox';
