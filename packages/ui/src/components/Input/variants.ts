import { cva, type VariantProps } from 'class-variance-authority';

export const inputWrapperVariants = cva(
  [
    'ol-input',
    'flex items-center w-full border transition-colors duration-150',
    'bg-ol-bg-input border-ol-border-l1 text-ol-text-default',
    'hover:bg-ol-bg-input-hover hover:border-ol-border-l2',
    'focus-within:border-ol-border-highlight focus-within:ring-2 focus-within:ring-ol-border-ring focus-within:bg-ol-bg-input',
  ],
  {
    variants: {
      size: {
        xs: 'h-7 px-2 gap-1.5 rounded-ol-6 text-ol-body-xs',
        sm: 'h-8 px-2.5 gap-1.5 rounded-ol-8 text-ol-body-sm',
        md: 'h-9 px-3 gap-2 rounded-ol-8 text-ol-body-md',
      },
      invalid: {
        false: '',
        true: 'border-ol-status-danger-border focus-within:border-ol-status-danger focus-within:ring-ol-status-danger-surface',
      },
      disabled: {
        false: '',
        true: 'opacity-50 pointer-events-none',
      },
    },
    defaultVariants: {
      size: 'sm',
      invalid: false,
      disabled: false,
    },
  },
);

export type InputWrapperVariants = VariantProps<typeof inputWrapperVariants>;
