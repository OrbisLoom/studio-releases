import { cva, type VariantProps } from 'class-variance-authority';

/**
 * OrbisLoom Button variants (CVA) with tactile press feedback & clean disabled hierarchy.
 */
export const buttonVariants = cva(
  [
    'ol-button',
    'inline-flex items-center justify-center shrink-0 select-none',
    'transition-[color,background-color,border-color,transform,box-shadow] duration-100 cursor-pointer',
    'active:scale-[0.975]',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
    'disabled:pointer-events-none disabled:active:scale-100',
  ],
  {
    variants: {
      variant: {
        invert: [
          'bg-ol-bg-invert text-ol-text-onbrand font-medium shadow-ol-100',
          '[&_svg]:text-ol-icon-onbrand',
          'hover:bg-ol-bg-invert-hover active:bg-ol-bg-invert-active',
          'disabled:bg-ol-bg-overlay disabled:text-ol-text-disabled disabled:[&_svg]:text-ol-icon-disabled disabled:shadow-none',
        ],
        highlight: [
          'bg-ol-bg-highlight text-ol-text-onaccent font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
          '[&_svg]:text-ol-icon-onaccent',
          'hover:bg-ol-bg-highlight-hover active:bg-ol-bg-highlight-active',
          'disabled:bg-ol-bg-overlay disabled:text-ol-text-disabled disabled:[&_svg]:text-ol-icon-disabled disabled:shadow-none',
        ],
        ai: [
          'bg-ol-bg-ai text-ol-text-onaccent font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]',
          '[&_svg]:text-ol-icon-onaccent',
          'hover:bg-ol-bg-ai-hover active:bg-ol-bg-ai-active',
          'disabled:bg-ol-bg-overlay disabled:text-ol-text-disabled disabled:[&_svg]:text-ol-icon-disabled disabled:shadow-none',
        ],
        outline: [
          'bg-transparent text-ol-text-default border border-ol-border-l2',
          '[&_svg]:text-ol-icon-secondary',
          'hover:bg-ol-bg-overlay-hover hover:border-ol-border-l3 active:bg-ol-bg-overlay-active',
          'disabled:border-ol-border-l1 disabled:text-ol-text-disabled disabled:[&_svg]:text-ol-icon-disabled',
        ],
        subtle: [
          'bg-ol-bg-overlay text-ol-text-default border border-ol-border-l1',
          '[&_svg]:text-ol-icon-secondary',
          'hover:bg-ol-bg-overlay-hover hover:border-ol-border-l2 active:bg-ol-bg-overlay-active',
          'disabled:opacity-45',
        ],
        ghost: [
          'bg-transparent text-ol-text-secondary border border-transparent',
          '[&_svg]:text-ol-icon-secondary',
          'hover:bg-ol-bg-overlay-hover hover:text-ol-text-default active:bg-ol-bg-overlay-active',
          'disabled:text-ol-text-disabled disabled:[&_svg]:text-ol-icon-disabled',
        ],
        danger: [
          'bg-ol-status-danger text-ol-text-onaccent font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]',
          '[&_svg]:text-ol-icon-onaccent',
          'hover:bg-ol-status-danger-hover',
          'disabled:bg-ol-bg-overlay disabled:text-ol-text-disabled disabled:shadow-none',
        ],
        dangerSubtle: [
          'bg-ol-status-danger-surface text-ol-status-danger border border-ol-status-danger-border',
          '[&_svg]:text-ol-status-danger',
          'hover:bg-ol-status-danger-surface-hover',
          'disabled:opacity-45',
        ],
      },
      size: {
        lg: 'h-10 px-4 gap-2 text-ol-body-lg',
        md: 'h-9 px-3.5 gap-1.5 text-ol-body-md',
        sm: 'h-8 px-3 gap-1.5 text-ol-body-sm',
        xs: 'h-7 px-2.5 gap-1.5 text-ol-body-xs',
      },
      rounded: {
        false: 'rounded-ol-8',
        true: 'rounded-ol-round',
      },
    },
    defaultVariants: {
      variant: 'invert',
      size: 'sm',
      rounded: false,
    },
  },
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;
