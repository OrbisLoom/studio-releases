import {
  forwardRef,
  type HTMLAttributes,
  memo,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from 'react';

import { cn } from '../../utils/cn';

export interface FloatingPanelProps extends HTMLAttributes<HTMLElement> {
  glass?: boolean;
  /** Optional interactive edge resize rail ('right' for left sidebar, 'left' for right sidebar) */
  resizeSide?: 'left' | 'right';
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  onWidthChange?: (width: number) => void;
}

/**
 * Frosted floating panel card over the full-bleed 3D canvas.
 * Supports smooth pointer-captured horizontal edge resizing.
 */
export const FloatingPanel = memo(
  forwardRef<HTMLElement, FloatingPanelProps>(
    (
      {
        className,
        style,
        glass = true,
        resizeSide,
        width,
        minWidth = 220,
        maxWidth = 520,
        onWidthChange,
        children,
        ...props
      },
      ref,
    ) => {
      const [dragging, setDragging] = useState(false);
      const startRef = useRef<{ x: number; w: number } | null>(null);

      const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
        if (!resizeSide || !onWidthChange || width === undefined) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        startRef.current = { x: e.clientX, w: width };
        setDragging(true);
      };

      const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
        if (!startRef.current || !resizeSide || !onWidthChange) return;
        const dx = e.clientX - startRef.current.x;
        const delta = resizeSide === 'right' ? dx : -dx;
        const next = Math.max(minWidth, Math.min(maxWidth, Math.round(startRef.current.w + delta)));
        onWidthChange(next);
      };

      const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
        if (!startRef.current) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        startRef.current = null;
        setDragging(false);
      };

      return (
        <aside
          ref={ref}
          style={width !== undefined ? { ...style, width: `${width}px` } : style}
          className={cn(
            'ol-floating-panel relative flex flex-col min-h-0 overflow-hidden rounded-ol-12 border border-ol-border-l1 shadow-ol-300',
            glass ? 'bg-ol-bg-float' : 'bg-ol-bg-float',
            className,
          )}
          {...props}
        >
          {children}
          {resizeSide && onWidthChange && (
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={cn(
                'group/resize absolute top-2 bottom-2 w-2 z-20 cursor-ew-resize flex items-center justify-center',
                resizeSide === 'right' ? '-right-0.5' : '-left-0.5',
              )}
            >
              <span
                className={cn(
                  'w-[2px] h-10 rounded-full transition-all duration-150',
                  dragging
                    ? 'h-full bg-ol-bg-highlight opacity-90'
                    : 'bg-ol-border-l3 opacity-0 group-hover/resize:opacity-100',
                )}
              />
            </div>
          )}
        </aside>
      );
    },
  ),
);
FloatingPanel.displayName = 'FloatingPanel';

export interface FloatingPanelHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function FloatingPanelHeader({ title, subtitle, actions, className }: FloatingPanelHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-ol-border-l1 shrink-0',
        className,
      )}
    >
      <div className="min-w-0">
        <div className="text-ol-heading-xs text-ol-text-default truncate">{title}</div>
        {subtitle && <div className="text-ol-body-xs text-ol-text-tertiary truncate mt-0.5">{subtitle}</div>}
      </div>
      {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
    </div>
  );
}

export function FloatingPanelBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      style={{ scrollbarGutter: 'stable' }}
      className={cn('flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-3', className)}
    >
      {children}
    </div>
  );
}

export function FloatingPanelFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 px-3.5 py-2 border-t border-ol-border-l1 bg-ol-bg-overlay shrink-0',
        className,
      )}
    >
      {children}
    </div>
  );
}
