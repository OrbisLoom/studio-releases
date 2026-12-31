import { SearchIcon } from '@orbisloom/icons';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { type KeyboardEvent, memo, type ReactNode, useEffect, useMemo, useState } from 'react';

import { Kbd } from '../../components/EmptyState';
import { cn } from '../../utils/cn';
import { formatShortcut } from '../../utils/platform';

export interface CommandPaletteItem {
  id: string;
  label: string;
  description?: string;
  group: string;
  keywords?: string;
  icon?: ReactNode;
  shortcut?: string;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly CommandPaletteItem[];
  placeholder?: string;
}

/**
 * Raycast / Linear-grade Ctrl+K Command Palette with keyboard navigation and grouped sections.
 */
export const CommandPalette = memo(function CommandPalette({
  open,
  onOpenChange,
  items,
  placeholder = 'Search entities, commands, workspaces...',
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.label} ${item.description ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, CommandPaletteItem[]>();
    for (const item of filtered) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runItem = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.onSelect();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[activeIndex]);
    }
  };

  let flatCursor = -1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="ol-animate-fade-in fixed inset-0 z-50 bg-ol-bg-scrim backdrop-blur-[6px]" />
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 pointer-events-none">
          <DialogPrimitive.Content
            aria-label="Command Palette"
            className={cn(
              'ol-command-palette ol-animate-dialog-in pointer-events-auto w-[min(540px,100%)]',
              'rounded-ol-16 border border-ol-border-l2 bg-ol-bg-float-glass-strong backdrop-blur-2xl backdrop-saturate-150',
              'text-ol-text-default shadow-ol-400 overflow-hidden outline-none',
            )}
          >
            <DialogPrimitive.Title className="sr-only">Command Palette</DialogPrimitive.Title>
            <div className="flex items-center gap-2.5 px-4 h-12 border-b border-ol-border-l1">
              <SearchIcon size={16} className="text-ol-icon-tertiary shrink-0" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-ol-body-md text-ol-text-default placeholder:text-ol-text-tertiary"
              />
              <Kbd>Esc</Kbd>
            </div>

            <div className="max-h-[340px] overflow-y-auto p-1.5 space-y-1.5">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-ol-body-sm text-ol-text-tertiary">
                  No matching commands for “{query}”
                </div>
              ) : (
                grouped.map(([group, groupItems]) => (
                  <div key={group} className="space-y-0.5">
                    <div className="px-2.5 pt-1.5 pb-1 text-ol-body-xs font-semibold uppercase tracking-wider text-ol-text-tertiary select-none">
                      {group}
                    </div>
                    {groupItems.map((item) => {
                      flatCursor += 1;
                      const idx = flatCursor;
                      const active = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => runItem(item)}
                          className={cn(
                            'w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-ol-8 text-left transition-colors cursor-pointer',
                            active
                              ? 'bg-ol-bg-overlay-active text-ol-text-default'
                              : 'text-ol-text-secondary hover:bg-ol-bg-overlay-hover',
                          )}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            {item.icon && (
                              <span
                                className={cn(
                                  'size-4 shrink-0 flex items-center justify-center [&>svg]:size-4',
                                  active ? 'text-ol-text-highlight' : 'text-ol-icon-tertiary',
                                )}
                              >
                                {item.icon}
                              </span>
                            )}
                            <span className="min-w-0">
                              <span className="block text-ol-body-sm font-medium text-ol-text-default truncate">
                                {item.label}
                              </span>
                              {item.description && (
                                <span className="block text-ol-body-xs text-ol-text-tertiary truncate">
                                  {item.description}
                                </span>
                              )}
                            </span>
                          </span>
                          {item.shortcut && <Kbd>{formatShortcut(item.shortcut)}</Kbd>}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between px-3.5 py-2 border-t border-ol-border-l1 bg-ol-bg-overlay text-ol-body-sm text-ol-text-tertiary">
              <span className="inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd> Navigate
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>↵</Kbd> Run
                </span>
              </span>
              <span>OrbisLoom CommandBus</span>
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
});
