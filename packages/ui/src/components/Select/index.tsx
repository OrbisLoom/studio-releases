import { CheckIcon, ChevronDownIcon } from '@orbisloom/icons';
import * as SelectPrimitive from '@radix-ui/react-select';
import { forwardRef, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';

export interface SelectOption {
  value: string;
  label: ReactNode;
  description?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
  'aria-label'?: string;
}

const triggerSizeClasses: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-6 px-2 text-ol-body-xs rounded-ol-6 leading-none',
  sm: 'h-7 px-2 text-ol-body-sm rounded-ol-6 leading-none',
  md: 'h-8 px-2.5 text-ol-body-md rounded-ol-8 leading-none',
};

export const Select = memo(
  forwardRef<HTMLButtonElement, SelectProps>(
    (
      {
        value,
        onValueChange,
        options,
        placeholder = 'Select...',
        size = 'sm',
        disabled = false,
        className,
        contentClassName,
        'aria-label': ariaLabel,
      },
      ref,
    ) => (
      <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectPrimitive.Trigger
          ref={ref}
          aria-label={ariaLabel}
          className={cn(
            'ol-select-trigger inline-flex items-center justify-between gap-2 w-full border transition-colors duration-150 cursor-pointer select-none',
            'bg-ol-bg-input border-ol-border-l1 text-ol-text-default',
            'hover:bg-ol-bg-input-hover hover:border-ol-border-l2',
            'focus:outline-none focus:border-ol-border-highlight focus:ring-2 focus:ring-ol-border-ring',
            'disabled:opacity-45 disabled:pointer-events-none',
            triggerSizeClasses[size],
            className,
          )}
        >
          <span className="truncate flex items-center gap-1.5 min-w-0">
            <SelectPrimitive.Value placeholder={placeholder} />
          </span>
          <SelectPrimitive.Icon asChild>
            <ChevronDownIcon size={13} className="text-ol-icon-tertiary shrink-0" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>

        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            className={cn(
              'ol-select-content ol-animate-fade-in z-50 min-w-[var(--radix-select-trigger-width)] max-h-72 overflow-hidden',
              'rounded-ol-10 border border-ol-border-l2 bg-ol-bg-float-glass-strong backdrop-blur-2xl backdrop-saturate-150 text-ol-text-default shadow-ol-300',
              contentClassName,
            )}
          >
            <SelectPrimitive.Viewport className="p-1 max-h-72 overflow-y-auto">
              {options.map((opt) => (
                <SelectPrimitive.Item
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                  className={cn(
                    'relative flex items-center justify-between gap-2 rounded-ol-6 px-2 py-1.5 text-ol-body-sm cursor-pointer select-none outline-none',
                    'text-ol-text-default data-[highlighted]:bg-ol-bg-overlay-hover data-[disabled]:opacity-40 data-[disabled]:pointer-events-none',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {opt.icon && <span className="size-3.5 shrink-0 text-ol-icon-secondary [&>svg]:size-full">{opt.icon}</span>}
                    <div className="min-w-0">
                      <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                      {opt.description && (
                        <div className="text-ol-body-xs text-ol-text-tertiary truncate">{opt.description}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.badge}
                    <SelectPrimitive.ItemIndicator>
                      <CheckIcon size={13} className="text-ol-text-highlight" />
                    </SelectPrimitive.ItemIndicator>
                  </div>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    ),
  ),
);

Select.displayName = 'Select';
