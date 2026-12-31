import { CheckIcon, GitBranchIcon, HistoryIcon, PlusIcon, RefreshIcon, UndoIcon } from '@orbisloom/icons';
import type { VersionHistoryResponse } from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  IconButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useState } from 'react';
import { useI18n } from '../i18n';
import type { PendingOpInfo } from '../state/studioController';

export interface TimelinePopoverProps {
  connected: boolean;
  history: VersionHistoryResponse | null;
  pendingOps?: Record<string, PendingOpInfo>;
  onRefresh: () => void;
  onCreateSnapshot: (message: string) => void;
  onRestore: (ref: string) => void;
  onCreateBranch: (name: string) => void;
  onSwitchBranch: (name: string) => void;
}

type TimelineTab = 'snapshots' | 'variants';

export const TimelinePopover = memo(function TimelinePopover({
  connected,
  history,
  pendingOps = {},
  onRefresh,
  onCreateSnapshot,
  onRestore,
  onCreateBranch,
  onSwitchBranch,
}: TimelinePopoverProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TimelineTab>('snapshots');
  const [snapshotMsg, setSnapshotMsg] = useState('');
  const [variantName, setVariantName] = useState('');

  const handleSaveSnapshot = () => {
    const msg = snapshotMsg.trim() || `${t('nav.history')} ${new Date().toLocaleTimeString()}`;
    onCreateSnapshot(msg);
    setSnapshotMsg('');
  };

  const handleCreateVariant = () => {
    if (!variantName.trim()) return;
    onCreateBranch(variantName.trim());
    setVariantName('');
  };

  const snapshots = history?.snapshots ?? [];
  const branches = history?.branches ?? [];

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && connected) onRefresh();
      }}
    >
      <Tooltip content={t('timeline.tooltip')}>
        <PopoverTrigger asChild>
          <Button
            size="xs"
            variant="ghost"
            disabled={!connected}
            leadIcon={<HistoryIcon size={13} />}
            className="relative gap-1.5"
          >
            <span className="hidden sm:inline">{t('nav.history')}</span>
            {history?.dirty && (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-ol-status-warning pointer-events-none" />
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>

      <PopoverContent align="end" className="w-[332px] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <HistoryIcon size={14} className="text-ol-text-highlight shrink-0" />
            <span className="text-ol-heading-xs text-ol-text-default">{t('timeline.title')}</span>
            {history?.dirty && (
              <Badge tone="warning" size="sm">
                {t('timeline.unsaved')}
              </Badge>
            )}
          </div>
          <IconButton
            size="xs"
            variant="ghost"
            aria-label="Refresh"
            loading={Boolean(pendingOps['version.refresh'])}
            onClick={onRefresh}
          >
            <RefreshIcon />
          </IconButton>
        </div>

        <SegmentedControl<TimelineTab>
          size="sm"
          value={tab}
          onChange={setTab}
          className="w-full"
          options={[
            {
              value: 'snapshots',
              label: t('timeline.snapshots', { count: snapshots.length }),
              icon: <HistoryIcon size={12} />,
            },
            {
              value: 'variants',
              label: t('timeline.variants', { count: branches.length }),
              icon: <GitBranchIcon size={12} />,
            },
          ]}
        />

        {tab === 'snapshots' ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                value={snapshotMsg}
                onChange={(e) => setSnapshotMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveSnapshot();
                }}
                placeholder={t('timeline.snapshotPlaceholder')}
                className="flex-1"
              />
              <Button
                size="sm"
                variant="invert"
                loading={Boolean(pendingOps['version.snapshot'])}
                onClick={handleSaveSnapshot}
              >
                {t('timeline.save')}
              </Button>
            </div>

            <div style={{ scrollbarGutter: 'stable' }} className="max-h-[240px] overflow-y-auto space-y-1 pr-0.5">
              {snapshots.length === 0 ? (
                <EmptyState
                  icon={<HistoryIcon />}
                  title={t('timeline.empty')}
                  description={t('timeline.emptyDesc')}
                />
              ) : (
                snapshots.map((snap, idx) => (
                  <div
                    key={snap.hash}
                    className={cn(
                      'flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-8 border text-left',
                      idx === 0
                        ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle/40'
                        : 'border-ol-border-l1 bg-ol-bg-overlay/50',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-ol-body-xs font-medium text-ol-text-default truncate" title={snap.message}>
                        {snap.message}
                      </div>
                      <div className="text-ol-body-xs font-mono text-ol-text-tertiary">
                        {snap.shortHash} · {new Date(snap.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                    {idx === 0 ? (
                      <Badge tone="highlight" size="sm">
                        {t('timeline.current')}
                      </Badge>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        loading={Boolean(pendingOps[`version.restore:${snap.hash}`])}
                        leadIcon={<UndoIcon size={11} />}
                        onClick={() => onRestore(snap.hash)}
                      >
                        {t('timeline.restore')}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                value={variantName}
                onChange={(e) => setVariantName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateVariant();
                }}
                placeholder={t('timeline.variantPlaceholder')}
                className="flex-1"
              />
              <Button
                size="sm"
                variant="invert"
                loading={Boolean(pendingOps['version.branch.create'])}
                leadIcon={<PlusIcon size={12} />}
                disabled={!variantName.trim()}
                onClick={handleCreateVariant}
              >
                {t('timeline.newVariant')}
              </Button>
            </div>

            <div style={{ scrollbarGutter: 'stable' }} className="max-h-[220px] overflow-y-auto space-y-1">
              {branches.map((br) => (
                <div
                  key={br.name}
                  className={cn(
                    'flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-8 border',
                    br.current
                      ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle/40'
                      : 'border-ol-border-l1 bg-ol-bg-overlay/50',
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GitBranchIcon size={12} className="text-ol-text-tertiary shrink-0" />
                    <span className="text-ol-body-xs font-medium text-ol-text-default truncate">{br.name}</span>
                    <span className="text-ol-body-xs font-mono text-ol-text-tertiary">{br.headHash}</span>
                  </div>
                  {br.current ? (
                    <Badge tone="success" size="sm">
                      <CheckIcon size={10} />
                      {t('timeline.active')}
                    </Badge>
                  ) : (
                    <Button
                      size="xs"
                      variant="subtle"
                      loading={Boolean(pendingOps[`version.branch.switch:${br.name}`])}
                      onClick={() => onSwitchBranch(br.name)}
                    >
                      {t('timeline.switch')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
});
