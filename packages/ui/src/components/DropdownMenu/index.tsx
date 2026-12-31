import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { forwardRef, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import { formatShortcut } from '../../utils/platform';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuGroup = DropdownMenuPrimitive.Group;

export const DropdownMenuContent = memo(
  forwardRef<HTMLDivElement, DropdownMenuPrimitive.DropdownMenuContentProps>(
    ({ className, sideOffset = 6, collisionPadding = 10, ...props }, ref) => (
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          ref={ref}
          sideOffset={sideOffset}
          collisionPadding={collisionPadding}
          className={cn(
            'ol-menu-content ol-animate-fade-in z-50 min-w-[180px] p-1 rounded-ol-10 border border-ol-border-l2',
            'bg-ol-bg-float-glass-strong backdrop-blur-2xl backdrop-saturate-150 text-ol-text-default shadow-ol-300 outline-none',
            className,
          )}
          {...props}
        />
      </DropdownMenuPrimitive.Portal>
    ),
  ),
);
DropdownMenuContent.displayName = 'DropdownMenuContent';

export interface DropdownMenuItemProps extends DropdownMenuPrimitive.DropdownMenuItemProps {
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
}

export const DropdownMenuItem = memo(
  forwardRef<HTMLDivElement, DropdownMenuItemProps>(
    ({ className, icon, shortcut, danger = false, children, ...props }, ref) => (
      <DropdownMenuPrimitive.Item
        ref={ref}
        className={cn(
          'relative flex items-center justify-between gap-2 rounded-ol-6 px-2 py-1.5 text-ol-body-sm cursor-pointer select-none outline-none transition-colors',
          danger
            ? 'text-ol-status-danger data-[highlighted]:bg-ol-status-danger-surface'
            : 'text-ol-text-default data-[highlighted]:bg-ol-bg-overlay-hover',
          'data-[disabled]:opacity-40 data-[disabled]:pointer-events-none',
          className,
        )}
        {...props}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          {icon && (
            <span
              className={cn(
                'size-3.5 shrink-0 [&>svg]:size-full',
                danger ? 'text-ol-status-danger' : 'text-ol-icon-secondary',
              )}
            >
              {icon}
            </span>
          )}
          <span className="truncate">{children}</span>
        </span>
        {shortcut && (
          <span className="text-ol-body-xs text-ol-text-tertiary font-mono shrink-0">{formatShortcut(shortcut)}</span>
        )}
      </DropdownMenuPrimitive.Item>
    ),
  ),
);
DropdownMenuItem.displayName = 'DropdownMenuItem';

export const DropdownMenuSeparator = memo(
  forwardRef<HTMLDivElement, DropdownMenuPrimitive.DropdownMenuSeparatorProps>(({ className, ...props }, ref) => (
    <DropdownMenuPrimitive.Separator
      ref={ref}
      className={cn('my-1 h-px bg-ol-border-l1 -mx-1', className)}
      {...props}
    />
  )),
);
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';

export const DropdownMenuLabel = memo(
  forwardRef<HTMLDivElement, DropdownMenuPrimitive.DropdownMenuLabelProps>(({ className, ...props }, ref) => (
    <DropdownMenuPrimitive.Label
      ref={ref}
      className={cn('px-2 py-1 text-ol-body-xs font-medium text-ol-text-tertiary select-none', className)}
      {...props}
    />
  )),
);
DropdownMenuLabel.displayName = 'DropdownMenuLabel';
