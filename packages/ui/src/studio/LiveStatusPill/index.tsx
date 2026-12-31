import { memo, type ReactNode } from 'react';

import { Badge } from '../../components/Badge';
import { Spinner } from '../../components/Spinner';
import { cn } from '../../utils/cn';

export interface LiveStatusPillProps {
  status: 'live' | 'offline' | 'busy';
  label: ReactNode;
  className?: string;
}

export const LiveStatusPill = memo(function LiveStatusPill({ status, label, className }: LiveStatusPillProps) {
  const tone = status === 'live' ? 'success' : status === 'busy' ? 'ai' : 'warning';
  return (
    <Badge
      tone={tone}
      size="md"
      pill
      dot={status === 'offline'}
      pulseDot={status === 'live'}
      className={cn('px-2.5', className)}
    >
      {status === 'busy' && <Spinner size="xs" />}
      <span className="truncate max-w-[140px]">{label}</span>
    </Badge>
  );
});
