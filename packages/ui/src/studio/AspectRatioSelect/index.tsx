import { CheckIcon, ChevronDownIcon } from '@orbisloom/icons';
import { memo, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '../../components/Popover';
import { cn } from '../../utils/cn';

export interface AspectRatioOption {
  value: string;
  label: string;
  w: number;
  h: number;
}

export const DEFAULT_ASPECT_RATIOS: readonly AspectRatioOption[] = [
  { value: '1:1', label: '1:1', w: 12, h: 12 },
  { value: '16:9', label: '16:9', w: 14, h: 8 },
  { value: '4:3', label: '4:3', w: 13, h: 10 },
  { value: '3:2', label: '3:2', w: 14, h: 9 },
  { value: '9:16', label: '9:16', w: 8, h: 14 },
  { value: '3:4', label: '3:4', w: 10, h: 13 },
];

function RatioFrameIcon({ w, h }: { w: number; h: number }) {
  return (
    <span className="inline-flex items-center justify-center size-4 shrink-0" aria-hidden="true">
      <span
        className="block rounded-[2px] border-[1.5px] border-current"
        style={{ width: `${w}px`, height: `${h}px` }}
      />
    </span>
  );
}

export interface AspectRatioSelectProps {
  value: string;
  onChange: (ratio: string) => void;
  options?: readonly AspectRatioOption[];
  disabled?: boolean;
  className?: string;
}

export const AspectRatioSelect = memo(function AspectRatioSelect({
  value,
  onChange,
  options = DEFAULT_ASPECT_RATIOS,
  disabled = false,
  className,
}: AspectRatioSelectProps) {
  const [open, setOpen] = useState(false);
  const active = options.find((o) => o.value === value) ?? options[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'inline-flex items-center justify-between gap-1.5 h-8 px-2 rounded-ol-8 border transition-colors cursor-pointer select-none',
            'bg-ol-bg-input border-ol-border-l1 text-ol-text-default text-ol-body-sm',
            'hover:bg-ol-bg-input-hover hover:border-ol-border-l2',
            'disabled:opacity-45 disabled:pointer-events-none',
            className,
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-ol-icon-secondary">
            <RatioFrameIcon w={active.w} h={active.h} />
            <span className="text-ol-text-default tabular-nums">{active.label}</span>
          </span>
          <ChevronDownIcon size={12} className="text-ol-icon-tertiary" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-36 p-1">
        {options.map((opt) => {
          const isSelected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-6 text-ol-body-sm cursor-pointer transition-colors',
                isSelected ? 'bg-ol-bg-overlay-active text-ol-text-default font-medium' : 'text-ol-text-secondary hover:bg-ol-bg-overlay-hover hover:text-ol-text-default',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <RatioFrameIcon w={opt.w} h={opt.h} />
                <span className="tabular-nums">{opt.label}</span>
              </span>
              {isSelected && <CheckIcon size={13} className="text-ol-text-highlight" />}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
});
