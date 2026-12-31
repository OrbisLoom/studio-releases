import { forwardRef, type InputHTMLAttributes, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import { type InputWrapperVariants, inputWrapperVariants } from './variants';

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'>,
    Omit<InputWrapperVariants, 'disabled'> {
  prefix?: ReactNode;
  /** Alias for `prefix` for parity with Button leadIcon */
  leadIcon?: ReactNode;
  suffix?: ReactNode;
  wrapperClassName?: string;
}

export const Input = memo(
  forwardRef<HTMLInputElement, InputProps>(
    ({ className, wrapperClassName, size = 'sm', invalid = false, disabled = false, prefix, leadIcon, suffix, ...props }, ref) => {
      const leading = prefix ?? leadIcon;
      return (
      <div className={cn(inputWrapperVariants({ size, invalid, disabled }), wrapperClassName)}>
        {leading && (
          <span className="inline-flex items-center text-ol-text-tertiary shrink-0 select-none [&>svg]:size-3.5">
            {leading}
          </span>
        )}
        <input
          ref={ref}
          disabled={disabled}
          className={cn(
            'w-full min-w-0 bg-transparent border-0 outline-none text-inherit placeholder:text-ol-text-tertiary',
            className,
          )}
          {...props}
        />
        {suffix && (
          <span className="inline-flex items-center text-ol-text-tertiary shrink-0 select-none text-ol-body-xs">
            {suffix}
          </span>
        )}
      </div>
      );
    },
  ),
);

Input.displayName = 'Input';
export { inputWrapperVariants, type InputWrapperVariants };
