import { cva, type VariantProps } from 'class-variance-authority';

export const badgeVariants = cva(
  [
    'ol-badge',
    'inline-flex items-center gap-1.5 shrink-0 select-none border font-medium whitespace-nowrap',
  ],
  {
    variants: {
      tone: {
        neutral: 'bg-ol-bg-overlay text-ol-text-secondary border-ol-border-l1',
        info: 'bg-ol-bg-highlight-subtle text-ol-text-highlight border-ol-border-highlight',
        highlight: 'bg-ol-bg-highlight-subtle text-ol-text-highlight border-ol-border-highlight',
        ai: 'bg-ol-bg-ai-subtle text-ol-text-ai border-ol-border-ai',
        success: 'bg-ol-status-success-surface text-ol-status-success border-ol-status-success-border',
        warning: 'bg-ol-status-warning-surface text-ol-status-warning border-ol-status-warning-border',
        danger: 'bg-ol-status-danger-surface text-ol-status-danger border-ol-status-danger-border',
      },
      size: {
        sm: 'h-[22px] px-2 text-ol-body-xs rounded-ol-6',
        md: 'h-6 px-2.5 text-ol-body-sm rounded-ol-8',
      },
      pill: {
        false: '',
        true: 'rounded-ol-round',
      },
    },
    defaultVariants: {
      tone: 'neutral',
      size: 'sm',
      pill: false,
    },
  },
);

export type BadgeVariants = VariantProps<typeof badgeVariants>;
