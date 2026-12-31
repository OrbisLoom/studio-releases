import { type ReactNode } from 'react';

import { cn } from '../../utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center px-4 py-7 rounded-ol-10 border border-dashed border-ol-border-l2 bg-ol-bg-overlay',
        className,
      )}
    >
      {icon && (
        <div className="size-8 rounded-ol-8 bg-ol-bg-overlay flex items-center justify-center text-ol-icon-tertiary mb-2.5 [&>svg]:size-4">
          {icon}
        </div>
      )}
      <div className="text-ol-body-sm font-medium text-ol-text-default">{title}</div>
      {description && (
        <p className="text-ol-body-xs text-ol-text-tertiary mt-1 mb-0 max-w-[240px] leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center h-[18px] min-w-[18px] px-1 rounded-ol-4',
        'border border-ol-border-l2 bg-ol-bg-overlay text-ol-body-xs font-mono text-ol-text-secondary select-none',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
