import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import { formatShortcut } from '../../utils/platform';

export const TooltipProvider = TooltipPrimitive.Provider;

export interface TooltipProps {
  content: ReactNode;
  shortcut?: string;
  side?: TooltipPrimitive.TooltipContentProps['side'];
  align?: TooltipPrimitive.TooltipContentProps['align'];
  delayDuration?: number;
  children: ReactNode;
}

export function Tooltip({
  content,
  shortcut,
  side = 'bottom',
  align = 'center',
  delayDuration = 350,
  children,
}: TooltipProps) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root delayDuration={delayDuration}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={7}
          collisionPadding={8}
          className={cn(
            'ol-tooltip ol-animate-fade-in z-[70] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-ol-8',
            'bg-ol-bg-tooltip text-[#f5f6fa] text-[11.5px] leading-4 font-medium tracking-[-0.005em] whitespace-nowrap',
            'border border-white/14 shadow-ol-tooltip select-none',
          )}
        >
          <span>{content}</span>
          {shortcut && (
            <kbd className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-ol-4 bg-white/12 border border-white/12 text-ol-body-xs leading-none font-mono font-medium text-white/85">
              {formatShortcut(shortcut)}
            </kbd>
          )}
          <TooltipPrimitive.Arrow width={9} height={5} className="fill-ol-bg-tooltip" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
