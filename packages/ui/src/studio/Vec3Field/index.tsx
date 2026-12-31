import { memo } from 'react';

import { NumberScrubInput } from '../../components/NumberScrubInput';
import { cn } from '../../utils/cn';

export type Vec3Tuple = [number, number, number];

export interface Vec3FieldProps {
  value: Vec3Tuple;
  onChange: (next: Vec3Tuple) => void;
  onCommit?: (next: Vec3Tuple) => void;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
  disabled?: boolean;
  className?: string;
}

const AXES = [
  { idx: 0 as const, label: 'X', color: 'text-ol-axis-x' },
  { idx: 1 as const, label: 'Y', color: 'text-ol-axis-y' },
  { idx: 2 as const, label: 'Z', color: 'text-ol-axis-z' },
];

export const Vec3Field = memo(function Vec3Field({
  value,
  onChange,
  onCommit,
  step = 0.1,
  min,
  max,
  precision = 2,
  disabled = false,
  className,
}: Vec3FieldProps) {
  return (
    <div className={cn('grid grid-cols-3 gap-1.5', className)}>
      {AXES.map(({ idx, label, color }) => (
        <NumberScrubInput
          key={label}
          size="sm"
          value={value[idx]}
          step={step}
          min={min}
          max={max}
          precision={precision}
          disabled={disabled}
          prefix={label}
          prefixClassName={color}
          aria-label={`${label} axis`}
          onChange={(v) => {
            const next: Vec3Tuple = [...value] as Vec3Tuple;
            next[idx] = v;
            onChange(next);
          }}
          onCommit={(v) => {
            const next: Vec3Tuple = [...value] as Vec3Tuple;
            next[idx] = v;
            onCommit?.(next);
          }}
        />
      ))}
    </div>
  );
});
