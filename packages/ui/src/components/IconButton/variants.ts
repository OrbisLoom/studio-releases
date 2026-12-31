import { cva, type VariantProps } from 'class-variance-authority';

export const iconButtonVariants = cva(
  [
    'ol-icon-button',
    'inline-flex items-center justify-center shrink-0 select-none',
    'transition-[color,background-color,border-color,transform] duration-100 cursor-pointer',
    'active:scale-[0.94]',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
    'disabled:pointer-events-none disabled:opacity-35 disabled:active:scale-100',
  ],
  {
    variants: {
      variant: {
        ghost: [
          'bg-transparent text-ol-icon-secondary',
          'hover:bg-ol-bg-overlay-hover hover:text-ol-icon-default active:bg-ol-bg-overlay-active',
        ],
        subtle: [
          'bg-ol-bg-overlay text-ol-icon-default border border-ol-border-l1',
          'hover:bg-ol-bg-overlay-hover hover:border-ol-border-l2 active:bg-ol-bg-overlay-active',
        ],
        outline: [
          'bg-transparent text-ol-icon-default border border-ol-border-l2',
          'hover:bg-ol-bg-overlay-hover hover:border-ol-border-l3',
        ],
        invert: [
          'bg-ol-bg-invert text-ol-icon-onbrand shadow-ol-100',
          'hover:bg-ol-bg-invert-hover active:bg-ol-bg-invert-active',
        ],
      },
      size: {
        lg: 'size-10 [&>svg]:size-[18px]',
        md: 'size-9 [&>svg]:size-[17px]',
        sm: 'size-8 [&>svg]:size-4',
        xs: 'size-7 [&>svg]:size-[15px]',
      },
      active: {
        false: '',
        true: 'bg-ol-bg-overlay-active text-ol-icon-default',
      },
      rounded: {
        false: 'rounded-ol-6',
        true: 'rounded-ol-round',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'sm',
      active: false,
      rounded: false,
    },
  },
);

export type IconButtonVariants = VariantProps<typeof iconButtonVariants>;
