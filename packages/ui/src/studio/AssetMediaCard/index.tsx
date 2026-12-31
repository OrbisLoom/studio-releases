import { ImageIcon } from '@orbisloom/icons';
import { memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';

export interface AssetMediaCardProps {
  name: string;
  previewUrl?: string | null;
  kind?: string;
  meta?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export const AssetMediaCard = memo(function AssetMediaCard({
  name,
  previewUrl,
  kind = 'image',
  meta,
  action,
  className,
}: AssetMediaCardProps) {
  return (
    <div
      className={cn(
        'group rounded-ol-10 border border-ol-border-l1 bg-ol-bg-float overflow-hidden transition-colors hover:border-ol-border-l2',
        className,
      )}
    >
      <div className="relative aspect-[4/3] ol-checkerboard overflow-hidden flex items-center justify-center">
        {previewUrl && kind === 'image' ? (
          <img
            src={previewUrl}
            alt={name}
            loading="lazy"
            className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <ImageIcon size={20} className="text-ol-icon-tertiary" />
        )}
        {action && (
          <div className="absolute inset-x-1.5 bottom-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex justify-end">
            {action}
          </div>
        )}
      </div>
      <div className="px-2 py-1.5 flex items-center justify-between gap-1.5">
        <span className="text-ol-body-xs text-ol-text-default truncate font-medium" title={name}>
          {name}
        </span>
        {meta && <span className="text-ol-body-xs text-ol-text-tertiary shrink-0">{meta}</span>}
      </div>
    </div>
  );
});
