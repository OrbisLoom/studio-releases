import {
  forwardRef,
  type KeyboardEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { cn } from '../../utils/cn';
import { inputWrapperVariants } from '../Input/variants';

export interface NumberScrubInputProps {
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
  prefix?: ReactNode;
  prefixClassName?: string;
  suffix?: ReactNode;
  size?: 'xs' | 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

function clampAndRound(val: number, min?: number, max?: number, precision = 2): number {
  let next = val;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  const factor = 10 ** precision;
  return Math.round(next * factor) / factor;
}

/**
 * Precision numeric field with Blender/Lovart-style horizontal pointer scrubbing on the prefix label.
 * Hold Shift while scrubbing or pressing Up/Down for 10x step; hold Alt for 0.1x fine step.
 */
export const NumberScrubInput = memo(
  forwardRef<HTMLInputElement, NumberScrubInputProps>(
    (
      {
        value,
        onChange,
        onCommit,
        step = 0.1,
        min,
        max,
        precision = 2,
        prefix,
        prefixClassName,
        suffix,
        size = 'sm',
        disabled = false,
        className,
        'aria-label': ariaLabel,
      },
      ref,
    ) => {
      const [draft, setDraft] = useState(() => String(clampAndRound(value, min, max, precision)));
      const [focused, setFocused] = useState(false);
      const [scrubbing, setScrubbing] = useState(false);
      const scrubStartRef = useRef<{ x: number; startValue: number } | null>(null);

      useEffect(() => {
        if (!focused) {
          setDraft(String(clampAndRound(value, min, max, precision)));
        }
      }, [value, focused, min, max, precision]);

      const commitDraft = useCallback(
        (raw: string) => {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            const next = clampAndRound(parsed, min, max, precision);
            onChange(next);
            onCommit?.(next);
            setDraft(String(next));
          } else {
            setDraft(String(clampAndRound(value, min, max, precision)));
          }
        },
        [value, min, max, precision, onChange, onCommit],
      );

      const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * mult;
          const next = clampAndRound(value + delta, min, max, precision);
          onChange(next);
          onCommit?.(next);
          setDraft(String(next));
        } else if (e.key === 'Enter') {
          commitDraft(draft);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(String(clampAndRound(value, min, max, precision)));
          (e.target as HTMLInputElement).blur();
        }
      };

      const handlePrefixPointerDown = (e: PointerEvent<HTMLSpanElement>) => {
        if (disabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        scrubStartRef.current = { x: e.clientX, startValue: value };
        setScrubbing(true);
      };

      const handlePrefixPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
        if (!scrubStartRef.current) return;
        const dx = e.clientX - scrubStartRef.current.x;
        const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
        const pixelsPerStep = 4;
        const next = clampAndRound(
          scrubStartRef.current.startValue + (dx / pixelsPerStep) * step * mult,
          min,
          max,
          precision,
        );
        onChange(next);
        setDraft(String(next));
      };

      const handlePrefixPointerUp = (e: PointerEvent<HTMLSpanElement>) => {
        if (!scrubStartRef.current) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        scrubStartRef.current = null;
        setScrubbing(false);
        onCommit?.(value);
      };

      return (
        <div
          className={cn(
            inputWrapperVariants({ size, disabled }),
            scrubbing && 'border-ol-border-highlight ring-2 ring-ol-border-ring',
            className,
          )}
        >
          {prefix && (
            <span
              onPointerDown={handlePrefixPointerDown}
              onPointerMove={handlePrefixPointerMove}
              onPointerUp={handlePrefixPointerUp}
              onPointerCancel={handlePrefixPointerUp}
              title="Drag horizontally to scrub (Shift: 10×, Alt: 0.1×)"
              className={cn(
                'inline-flex items-center justify-center shrink-0 select-none text-ol-body-xs font-semibold cursor-ew-resize',
                'text-ol-text-tertiary hover:text-ol-text-default transition-colors',
                prefixClassName,
              )}
            >
              {prefix}
            </span>
          )}
          <input
            ref={ref}
            type="text"
            inputMode="decimal"
            aria-label={ariaLabel}
            disabled={disabled}
            value={draft}
            onFocus={(e) => {
              setFocused(true);
              e.currentTarget.select();
            }}
            onBlur={() => {
              setFocused(false);
              commitDraft(draft);
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              if (raw !== '' && raw !== '-' && raw !== '.' && raw !== '-.') {
                const parsed = Number(raw);
                if (Number.isFinite(parsed)) {
                  onChange(clampAndRound(parsed, min, max, precision));
                }
              }
            }}
            onKeyDown={handleKeyDown}
            className="w-full min-w-0 bg-transparent border-0 outline-none text-inherit tabular-nums font-mono text-ol-mono-xs"
          />
          {suffix && (
            <span className="text-ol-body-xs text-ol-text-tertiary shrink-0 select-none">{suffix}</span>
          )}
        </div>
      );
    },
  ),
);

NumberScrubInput.displayName = 'NumberScrubInput';
