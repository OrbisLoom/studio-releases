import {
  CheckIcon,
  ChevronDownIcon,
  ImageIcon,
  SearchIcon,
  SparklesIcon,
  StarIcon,
  VideoIcon,
} from '@orbisloom/icons';
import { memo, useMemo, useState } from 'react';

import { Badge } from '../../components/Badge';
import { Input } from '../../components/Input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/Popover';
import { SegmentedControl } from '../../components/SegmentedControl';
import { cn } from '../../utils/cn';

export interface ModelPickerItem {
  id: string;
  name: string;
  type: 'image' | 'image-modify' | 'video' | 'video-modify' | string;
  description?: string;
  isDefault?: boolean;
  membersOnly?: boolean;
}

export interface ModelPickerProps {
  models: readonly ModelPickerItem[];
  value: string;
  kind: 'image' | 'video';
  onKindChange?: (kind: 'image' | 'video') => void;
  onChange: (modelId: string) => void;
  disabled?: boolean;
  className?: string;
}

export const ModelPicker = memo(function ModelPicker({
  models,
  value,
  kind,
  onKindChange,
  onChange,
  disabled = false,
  className,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const { imageModels, videoModels, filtered, selected } = useMemo(() => {
    const img = models.filter((m) => m.type === 'image' || m.type === 'image-modify');
    const vid = models.filter((m) => m.type === 'video' || m.type === 'video-modify');
    const pool = kind === 'video' ? vid : img;
    const q = query.trim().toLowerCase();
    const list = q
      ? pool.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q) ||
            (m.description ?? '').toLowerCase().includes(q),
        )
      : pool;
    const cur = pool.find((m) => m.id === value) ?? pool[0] ?? null;
    return { imageModels: img, videoModels: vid, filtered: list, selected: cur };
  }, [models, kind, query, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'ol-model-picker-trigger flex items-center justify-between gap-2 w-full h-8 px-2.5 rounded-ol-8 border transition-colors cursor-pointer select-none text-left',
            'bg-ol-bg-input border-ol-border-l1 text-ol-text-default',
            'hover:bg-ol-bg-input-hover hover:border-ol-border-l2',
            'focus-visible:outline-none focus-visible:border-ol-border-highlight focus-visible:ring-2 focus-visible:ring-ol-border-ring',
            'disabled:opacity-45 disabled:pointer-events-none',
            className,
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <SparklesIcon size={14} className="text-ol-text-ai shrink-0" />
            <span className="text-ol-body-sm font-medium truncate">
              {selected ? selected.name : 'Select model'}
            </span>
            {selected?.membersOnly && (
              <Badge tone="ai" size="sm">
                Pro
              </Badge>
            )}
          </span>
          <ChevronDownIcon size={13} className="text-ol-icon-tertiary shrink-0" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-[320px] p-2 space-y-2">
        {onKindChange && (
          <SegmentedControl
            size="sm"
            fullWidth
            value={kind}
            onChange={(next) => {
              onKindChange(next);
              setQuery('');
            }}
            options={[
              { value: 'image', label: 'Image', icon: <ImageIcon />, badge: imageModels.length },
              { value: 'video', label: 'Video', icon: <VideoIcon />, badge: videoModels.length },
            ]}
          />
        )}

        <Input
          size="sm"
          prefix={<SearchIcon />}
          placeholder={`Search ${filtered.length} ${kind} models...`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />

        <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
          {filtered.length === 0 ? (
            <div className="py-6 text-center text-ol-body-xs text-ol-text-tertiary">
              No models match “{query}”
            </div>
          ) : (
            filtered.map((m) => {
              const isSelected = m.id === (selected?.id ?? value);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onChange(m.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-start justify-between gap-2 px-2 py-1.5 rounded-ol-8 text-left transition-colors cursor-pointer border border-transparent',
                    isSelected
                      ? 'bg-ol-bg-overlay-active border-ol-border-l2'
                      : 'hover:bg-ol-bg-overlay-hover',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {m.isDefault && <StarIcon size={12} className="text-ol-status-warning shrink-0" />}
                      <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                        {m.name}
                      </span>
                      {m.membersOnly && (
                        <Badge tone="ai" size="sm">
                          Pro
                        </Badge>
                      )}
                    </div>
                    {m.description ? (
                      <div className="text-ol-body-xs text-ol-text-tertiary line-clamp-1 mt-0.5">
                        {m.description}
                      </div>
                    ) : (
                      <div className="text-ol-body-xs text-ol-text-tertiary font-mono truncate mt-0.5">
                        {m.id}
                      </div>
                    )}
                  </div>
                  {isSelected && <CheckIcon size={14} className="text-ol-text-highlight mt-0.5 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});
