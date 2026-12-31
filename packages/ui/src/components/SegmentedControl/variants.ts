import { cva, type VariantProps } from 'class-variance-authority';

export const segmentedTrackVariants = cva(
  [
    'ol-segmented',
    'inline-flex items-center p-0.5 border border-ol-border-l1 bg-ol-bg-overlay select-none',
  ],
  {
    variants: {
      size: {
        xs: 'h-7 rounded-ol-6 gap-0.5',
        sm: 'h-8 rounded-ol-8 gap-0.5',
        md: 'h-9 rounded-ol-8 gap-1',
      },
      fullWidth: {
        false: '',
        true: 'w-full',
      },
    },
    defaultVariants: {
      size: 'sm',
      fullWidth: false,
    },
  },
);

export const segmentedItemVariants = cva(
  [
    'inline-flex items-center justify-center gap-1.5 h-full px-2.5 cursor-pointer transition-colors duration-150',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ol-border-ring',
    'whitespace-nowrap',
  ],
  {
    variants: {
      size: {
        xs: 'rounded-ol-4 text-ol-body-xs px-2',
        sm: 'rounded-ol-6 text-ol-body-sm px-2.5',
        md: 'rounded-ol-6 text-ol-body-md px-3',
      },
      active: {
        false: 'font-medium text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay',
        true: 'font-medium bg-ol-bg-float text-ol-text-default shadow-ol-100',
      },
      fullWidth: {
        false: '',
        true: 'flex-1',
      },
    },
    defaultVariants: {
      size: 'sm',
      active: false,
      fullWidth: false,
    },
  },
);

export type SegmentedTrackVariants = VariantProps<typeof segmentedTrackVariants>;
