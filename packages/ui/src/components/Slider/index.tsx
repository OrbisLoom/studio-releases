import * as SliderPrimitive from '@radix-ui/react-slider';
import { forwardRef, memo } from 'react';

import { cn } from '../../utils/cn';

export type SliderProps = SliderPrimitive.SliderProps;

export const Slider = memo(
  forwardRef<HTMLSpanElement, SliderProps>(({ className, ...props }, ref) => (
    <SliderPrimitive.Root
      ref={ref}
      className={cn(
        'ol-slider relative flex w-full touch-none select-none items-center h-5 cursor-pointer',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-ol-bg-overlay-active">
        <SliderPrimitive.Range className="absolute h-full bg-ol-bg-highlight" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className={cn(
          'block size-3.5 rounded-full border border-ol-border-l2 bg-ol-bg-float shadow-ol-200 transition-transform duration-100',
          'hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
          'disabled:pointer-events-none disabled:opacity-45',
        )}
      />
    </SliderPrimitive.Root>
  )),
);

Slider.displayName = 'Slider';
