import { typographyTokenClasses } from '@orbisloom/design-system/theme/ts';
import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Custom tailwind-merge configured with OrbisLoom typography scale classes.
 * Prevents font-size tokens (e.g. `text-ol-body-sm`) from colliding with
 * text color tokens (e.g. `text-ol-text-secondary`).
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [...typographyTokenClasses],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
