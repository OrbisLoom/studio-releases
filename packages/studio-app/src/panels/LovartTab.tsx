import { ExternalLinkIcon, PlugIcon, RefreshIcon, SparklesIcon } from '@orbisloom/icons';
import type { MediaJobRecord, MediaModelInfo, MediaProviderStatus } from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  IconButton,
  Input,
  InspectorSection,
  type ModelPickerItem,
  PromptComposer,
  PropertyRow,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useEffect, useMemo, useState } from 'react';

import type { PendingOpInfo } from '../state/studioController';

export interface LovartTabProps {
  status: MediaProviderStatus;
  models: MediaModelInfo[];
  jobs: MediaJobRecord[];
  daemonOnline: boolean;
  pendingOps?: Record<string, PendingOpInfo>;
  onStartOAuth: () => void;
  onRefresh: () => void;
  onDisconnect: () => void;
  onSaveAkSk: (ak: string, sk: string) => void;
  onGenerate: (opts: {
    kind: 'image' | 'video';
    prompt: string;
    model: string;
    aspectRatio: string;
    useViewportRef: boolean;
  }) => Promise<void>;
}

export const LovartTab = memo(function LovartTab({
  status,
  models,
  jobs,
  daemonOnline,
  pendingOps = {},
  onStartOAuth,
  onRefresh,
  onDisconnect,
  onSaveAkSk,
  onGenerate,
}: LovartTabProps) {
  const [kind, setKind] = useState<'image' | 'video'>('image');
  const [modelId, setModelId] = useState('openai/gpt-image-2');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [prompt, setPrompt] = useState('');
  const [useViewportRef, setUseViewportRef] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ak, setAk] = useState('');
  const [sk, setSk] = useState('');

  const pickerModels = useMemo<ModelPickerItem[]>(
    () =>
      models.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.kind,
        description: m.description,
        isDefault: m.isDefault,
        membersOnly: m.membersOnly,
      })),
    [models],
  );

  const activePool = useMemo(
    () =>
      pickerModels.filter((m) =>
        kind === 'video' ? m.type === 'video' || m.type === 'video-modify' : m.type === 'image' || m.type === 'image-modify',
      ),
    [pickerModels, kind],
  );

  useEffect(() => {
    if (activePool.length > 0 && !activePool.some((m) => m.id === modelId)) {
      const def = activePool.find((m) => m.isDefault) ?? activePool[0];
      setModelId(def.id);
    }
  }, [activePool, modelId]);

  const handleSubmit = async () => {
    if (!prompt.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onGenerate({
        kind,
        prompt: prompt.trim(),
        model: modelId,
        aspectRatio,
        useViewportRef,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <InspectorSection
        title="Lovart Official MCP"
        defaultOpen={!status.connected}
        actions={
          <div className="flex items-center gap-1">
            {status.connected ? (
              <Badge tone="success" dot>
                {status.credits ? `${status.credits.credits} cr` : status.authMode.toUpperCase()}
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                Disconnected
              </Badge>
            )}
            <Tooltip content="Refresh status & models">
              <IconButton
                size="xs"
                variant="ghost"
                disabled={!daemonOnline}
                loading={Boolean(pendingOps['media.refresh'])}
                onClick={onRefresh}
              >
                <RefreshIcon />
              </IconButton>
            </Tooltip>
          </div>
        }
      >
        <p className="text-ol-body-xs text-ol-text-tertiary m-0 leading-relaxed">
          Runs locally through OrbisLoom Daemon (zero CORS; tokens stored in <code className="font-mono">~/.orbisloom/</code>).
        </p>
        <div className="flex items-center gap-1.5 pt-1">
          <Button
            size="sm"
            variant={status.connected ? 'outline' : 'invert'}
            disabled={!daemonOnline}
            loading={Boolean(pendingOps['media.oauth'])}
            leadIcon={<ExternalLinkIcon />}
            onClick={onStartOAuth}
          >
            OAuth 2.1 Sign In
          </Button>
          {status.connected && (
            <Button
              size="sm"
              variant="dangerSubtle"
              disabled={!daemonOnline}
              loading={Boolean(pendingOps['media.disconnect'])}
              onClick={onDisconnect}
            >
              Disconnect
            </Button>
          )}
        </div>

        <details className="pt-1.5 border-t border-ol-border-l1">
          <summary className="text-ol-body-xs text-ol-text-secondary cursor-pointer select-none">
            Advanced: Permanent AK / SK Key
          </summary>
          <div className="space-y-2 pt-2">
            <PropertyRow label="Access Key" stacked>
              <Input size="sm" placeholder="ak_..." value={ak} onChange={(e) => setAk(e.target.value)} />
            </PropertyRow>
            <PropertyRow label="Secret Key" stacked>
              <Input
                size="sm"
                type="password"
                placeholder="sk_..."
                value={sk}
                onChange={(e) => setSk(e.target.value)}
              />
            </PropertyRow>
            <Button
              size="xs"
              variant="outline"
              disabled={!daemonOnline || !ak.trim() || !sk.trim()}
              loading={Boolean(pendingOps['media.aksk'])}
              leadIcon={<PlugIcon />}
              onClick={() => onSaveAkSk(ak, sk)}
            >
              Save Local AK:SK
            </Button>
          </div>
        </details>
      </InspectorSection>

      <PromptComposer
        prompt={prompt}
        onPromptChange={setPrompt}
        kind={kind}
        onKindChange={setKind}
        models={pickerModels}
        modelId={modelId}
        onModelChange={setModelId}
        aspectRatio={aspectRatio}
        onAspectRatioChange={setAspectRatio}
        useViewportRef={useViewportRef}
        onUseViewportRefChange={setUseViewportRef}
        onSubmit={handleSubmit}
        submitting={submitting}
        disabled={!daemonOnline}
      />

      <InspectorSection title="Generation Queue" badge={jobs.length}>
        {jobs.length === 0 ? (
          <div className="py-3 text-center text-ol-body-xs text-ol-text-tertiary flex items-center justify-center gap-1.5">
            <SparklesIcon size={13} />
            <span>No Lovart jobs submitted yet.</span>
          </div>
        ) : (
          <div className="divide-y divide-ol-border-l1">
            {jobs.slice(0, 8).map((job) => (
              <div key={job.jobId} className="py-2 first:pt-0.5 last:pb-0.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ol-body-xs font-medium text-ol-text-default truncate">
                    {job.prompt}
                  </span>
                  <Badge
                    tone={
                      job.status === 'completed'
                        ? 'success'
                        : job.status === 'failed'
                          ? 'danger'
                          : 'ai'
                    }
                    size="sm"
                  >
                    {job.status}
                  </Badge>
                </div>
                {job.error && (
                  <div className="text-ol-body-xs text-ol-status-danger break-words">{job.error}</div>
                )}
                {job.savedAssets.length > 0 && (
                  <div className="text-ol-body-xs text-ol-text-tertiary">
                    Saved {job.savedAssets.length} file(s) to local CAS
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </InspectorSection>
    </div>
  );
});
