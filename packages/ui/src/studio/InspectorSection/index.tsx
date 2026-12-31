import { ChevronDownIcon, ChevronRightIcon } from '@orbisloom/icons';
import { type ReactNode, useState } from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../components/Collapsible';
import { cn } from '../../utils/cn';

export interface InspectorSectionProps {
  title: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  collapsible?: boolean;
  /** 'flush' eliminates box-in-box borders inside panels; 'card' draws a bordered container */
  variant?: 'flush' | 'card';
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export function InspectorSection({
  title,
  badge,
  actions,
  defaultOpen = true,
  collapsible = true,
  variant = 'flush',
  className,
  bodyClassName,
  children,
}: InspectorSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Collapsible
      open={collapsible ? open : true}
      onOpenChange={collapsible ? setOpen : undefined}
      className={cn(
        'ol-inspector-section',
        variant === 'card'
          ? 'rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay overflow-hidden'
          : 'pb-3 border-b border-ol-border-l1 last:border-b-0 last:pb-0',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 select-none',
          variant === 'card' ? 'px-2.5 py-2' : 'py-1.5',
        )}
      >
        {collapsible ? (
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group/sec flex items-center gap-1.5 min-w-0 text-left cursor-pointer text-ol-body-xs-strong text-ol-text-secondary hover:text-ol-text-default bg-transparent border-0 p-0 transition-colors"
            >
              <span className="text-ol-icon-tertiary group-hover/sec:text-ol-icon-default transition-colors shrink-0">
                {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              </span>
              <span className="truncate">{title}</span>
              {badge !== undefined && (
                <span className="px-1.5 py-px rounded-ol-round bg-ol-bg-overlay text-ol-body-xs text-ol-text-tertiary tabular-nums">
                  {badge}
                </span>
              )}
            </button>
          </CollapsibleTrigger>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0 text-ol-body-xs-strong text-ol-text-secondary">
            <span className="truncate">{title}</span>
            {badge !== undefined && (
              <span className="px-1.5 py-px rounded-ol-round bg-ol-bg-overlay text-ol-body-xs text-ol-text-tertiary tabular-nums">
                {badge}
              </span>
            )}
          </div>
        )}
        {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
      </div>
      <CollapsibleContent>
        <div
          className={cn(
            variant === 'card' ? 'px-2.5 pb-2.5 pt-0.5 space-y-2' : 'pt-1.5 space-y-2',
            bodyClassName,
          )}
        >
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export interface PropertyRowProps {
  label: ReactNode;
  htmlFor?: string;
  labelWidth?: string;
  stacked?: boolean;
  className?: string;
  children: ReactNode;
}

export function PropertyRow({
  label,
  htmlFor,
  labelWidth = 'w-[74px]',
  stacked = false,
  className,
  children,
}: PropertyRowProps) {
  if (stacked) {
    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={htmlFor} className="text-ol-body-xs text-ol-text-tertiary select-none">
          {label}
        </label>
        {children}
      </div>
    );
  }
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <label
        htmlFor={htmlFor}
        className={cn('text-ol-body-xs text-ol-text-tertiary shrink-0 truncate select-none', labelWidth)}
      >
        {label}
      </label>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
