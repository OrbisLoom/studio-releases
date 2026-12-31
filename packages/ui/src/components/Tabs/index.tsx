import * as TabsPrimitive from '@radix-ui/react-tabs';
import { forwardRef, memo } from 'react';

import { cn } from '../../utils/cn';

export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Content;

export interface TabsListProps extends TabsPrimitive.TabsListProps {
  variant?: 'underline' | 'pill';
}

export const TabsList = memo(
  forwardRef<HTMLDivElement, TabsListProps>(({ className, variant = 'underline', ...props }, ref) => (
    <TabsPrimitive.List
      ref={ref}
      data-variant={variant}
      className={cn(
        'ol-tabs-list inline-flex items-center shrink-0 select-none',
        variant === 'underline'
          ? 'w-full border-b border-ol-border-l1 px-2 gap-1'
          : 'p-0.5 rounded-ol-8 bg-ol-bg-overlay border border-ol-border-l1 gap-0.5',
        className,
      )}
      {...props}
    />
  )),
);
TabsList.displayName = 'TabsList';

export interface TabsTriggerProps extends TabsPrimitive.TabsTriggerProps {
  variant?: 'underline' | 'pill';
}

export const TabsTrigger = memo(
  forwardRef<HTMLButtonElement, TabsTriggerProps>(({ className, variant = 'underline', ...props }, ref) => (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 whitespace-nowrap select-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
        'disabled:opacity-40 disabled:pointer-events-none',
        variant === 'underline'
          ? [
              'relative px-2.5 py-2 text-ol-body-sm font-medium text-ol-text-secondary hover:text-ol-text-default',
              'data-[state=active]:text-ol-text-default',
              'after:content-[""] after:absolute after:left-2 after:right-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent',
              'data-[state=active]:after:bg-ol-text-default',
            ]
          : [
              'px-2.5 h-7 rounded-ol-6 text-ol-body-sm font-medium text-ol-text-secondary hover:text-ol-text-default',
              'data-[state=active]:bg-ol-bg-float data-[state=active]:text-ol-text-default data-[state=active]:shadow-ol-100',
            ],
        className,
      )}
      {...props}
    />
  )),
);
TabsTrigger.displayName = 'TabsTrigger';
