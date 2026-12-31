import { forwardRef, memo, type TextareaHTMLAttributes } from 'react';

import { cn } from '../../utils/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = memo(
  forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, invalid = false, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'ol-textarea w-full min-h-[72px] px-2.5 py-2 rounded-ol-8 border transition-colors duration-150 resize-y',
        'bg-ol-bg-input border-ol-border-l1 text-ol-text-default text-ol-body-sm placeholder:text-ol-text-tertiary',
        'hover:bg-ol-bg-input-hover hover:border-ol-border-l2',
        'focus:outline-none focus:border-ol-border-highlight focus:ring-2 focus:ring-ol-border-ring',
        'disabled:opacity-50 disabled:pointer-events-none',
        invalid && 'border-ol-status-danger-border focus:border-ol-status-danger',
        className,
      )}
      {...props}
    />
  )),
);

Textarea.displayName = 'Textarea';
