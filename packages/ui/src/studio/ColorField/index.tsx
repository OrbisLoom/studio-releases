import { memo, useEffect, useState } from 'react';

import { Input } from '../../components/Input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/Popover';
import { cn } from '../../utils/cn';

const SWATCH_PRESETS = [
  '#f8fafc',
  '#94a3b8',
  '#334155',
  '#172033',
  '#38bdf8',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#2dd4bf',
  '#34d399',
  '#fbbf24',
  '#fb923c',
  '#f87171',
  '#f472b6',
];

export interface ColorFieldProps {
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
  className?: string;
}

function normalizeHex(input: string): string | null {
  const clean = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toLowerCase()}`;
  return null;
}

export const ColorField = memo(function ColorField({
  value,
  onChange,
  disabled = false,
  className,
}: ColorFieldProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label="Pick color"
            className={cn(
              'ol-checkerboard size-7 rounded-ol-6 border border-ol-border-l2 p-0.5 shrink-0 cursor-pointer',
              'hover:border-ol-border-l3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
              'disabled:opacity-45 disabled:pointer-events-none',
            )}
          >
            <span className="block size-full rounded-[4px]" style={{ backgroundColor: value }} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-56 p-2.5 space-y-2.5" align="start">
          <div className="grid grid-cols-7 gap-1.5">
            {SWATCH_PRESETS.map((hex) => (
              <button
                key={hex}
                type="button"
                title={hex}
                onClick={() => onChange(hex)}
                className={cn(
                  'size-6 rounded-ol-6 border cursor-pointer transition-transform hover:scale-105',
                  value.toLowerCase() === hex ? 'border-ol-text-default ring-2 ring-ol-border-ring' : 'border-ol-border-l2',
                )}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <label className="flex items-center justify-between gap-2 pt-2 border-t border-ol-border-l1 text-ol-body-xs text-ol-text-secondary cursor-pointer">
            <span>Custom Spectrum</span>
            <input
              type="color"
              value={normalizeHex(value) ?? '#38bdf8'}
              onChange={(e) => onChange(e.target.value)}
              className="w-8 h-6 rounded border-0 bg-transparent cursor-pointer"
            />
          </label>
        </PopoverContent>
      </Popover>

      <Input
        size="sm"
        disabled={disabled}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const valid = normalizeHex(e.target.value);
          if (valid) onChange(valid);
        }}
        onBlur={() => setDraft(value)}
        className="font-mono text-ol-mono-xs uppercase"
      />
    </div>
  );
});
