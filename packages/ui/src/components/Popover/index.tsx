import * as PopoverPrimitive from '@radix-ui/react-popover';
import { forwardRef, memo } from 'react';

import { cn } from '../../utils/cn';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

export interface PopoverContentProps extends PopoverPrimitive.PopoverContentProps {
  glass?: boolean;
}

export const PopoverContent = memo(
  forwardRef<HTMLDivElement, PopoverContentProps>(
    ({ className, align = 'start', sideOffset = 6, collisionPadding = 10, glass = false, ...props }, ref) => (
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={ref}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={collisionPadding}
          className={cn(
            'ol-popover-content ol-animate-fade-in z-50 rounded-ol-12 border border-ol-border-l2 text-ol-text-default shadow-ol-300 outline-none',
            glass ? 'bg-ol-bg-float-glass-strong backdrop-blur-2xl backdrop-saturate-150' : 'bg-ol-bg-float-elevated',
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Portal>
    ),
  ),
);

PopoverContent.displayName = 'PopoverContent';
