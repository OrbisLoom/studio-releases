import * as SwitchPrimitive from '@radix-ui/react-switch';
import { forwardRef, memo } from 'react';

import { cn } from '../../utils/cn';

export interface SwitchProps extends SwitchPrimitive.SwitchProps {
  size?: 'sm' | 'md';
}

export const Switch = memo(
  forwardRef<HTMLButtonElement, SwitchProps>(({ className, size = 'sm', ...props }, ref) => (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn(
        'ol-switch peer inline-flex shrink-0 cursor-pointer items-center rounded-ol-round border border-transparent',
        'bg-ol-bg-overlay-active transition-colors duration-150',
        'data-[state=checked]:bg-ol-bg-highlight',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
        'disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-4 w-7 p-0.5' : 'h-5 w-9 p-0.5',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'pointer-events-none block rounded-full bg-white shadow-ol-100 transition-transform duration-150',
          size === 'sm'
            ? 'size-3 data-[state=checked]:translate-x-3 data-[state=unchecked]:translate-x-0'
            : 'size-4 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0',
        )}
      />
    </SwitchPrimitive.Root>
  )),
);

Switch.displayName = 'Switch';
