import {
  CheckCircleIcon,
  CloseIcon,
  PackageIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  WorkflowIcon,
} from '@orbisloom/icons';
import type {
  BlobRef,
  CustomEditorPipeline,
  EditorCapability,
  HubItem,
  HubItemKind,
  PipelineRunRecord,
  SceneEntityDef,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  IconButton,
  Input,
  NumberScrubInput,
  PropertyRow,
  SegmentedControl,
  Switch,
} from '@orbisloom/ui';
import { memo, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { PendingOpInfo } from '../state/studioController';

export interface HubWorkspaceProps {
  connected: boolean;
  initialTab?: 'library' | 'workshops';
  hubItems: HubItem[];
  customEditors: CustomEditorPipeline[];
  editorCapabilities: EditorCapability[];
  editorRuns: PipelineRunRecord[];
  selectedEntity: SceneEntityDef | null;
  pendingOps?: Record<string, PendingOpInfo>;
  resolveHubBlobUrl: (ref: BlobRef) => string | null;
  onRefreshHub: () => void;
  onSaveSelectedEntity: () => void;
  onInstallHubItem: (id: string) => void;
  onDeleteHubItem: (id: string) => void;
  onRefreshEditors: () => void;
  onCreateSampleEditor: () => void;
  onRunEditor: (editorId: string, inputs: Record<string, unknown>) => void;
  onResumeRun: (runId: string, approved: boolean) => void;
}

type HubViewTab = 'library' | 'workshops';

export const HubWorkspace = memo(function HubWorkspace({
  connected,
  initialTab = 'library',
  hubItems,
  customEditors,
  editorCapabilities,
  editorRuns,
  selectedEntity,
  pendingOps = {},
  resolveHubBlobUrl,
  onRefreshHub,
  onSaveSelectedEntity,
  onInstallHubItem,
  onDeleteHubItem,
  onRefreshEditors,
  onCreateSampleEditor,
  onRunEditor,
  onResumeRun,
}: HubWorkspaceProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<HubViewTab>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<HubItemKind | 'all'>('all');
  const [selectedEditorId, setSelectedEditorId] = useState<string | null>(null);
  const [inputDrafts, setInputDrafts] = useState<Record<string, Record<string, unknown>>>({});

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hubItems.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [hubItems, query, kindFilter]);

  const activeEditor =
    customEditors.find((e) => e.id === selectedEditorId) ?? customEditors[0] ?? null;

  const activeInputs = useMemo(() => {
    if (!activeEditor) return {};
    const base: Record<string, unknown> = {};
    for (const inp of activeEditor.exposedInputs) {
      base[inp.key] = inp.defaultValue ?? '';
    }
    return { ...base, ...(inputDrafts[activeEditor.id] ?? {}) };
  }, [activeEditor, inputDrafts]);

  const updateEditorInput = (editorId: string, key: string, value: unknown) => {
    setInputDrafts((prev) => ({
      ...prev,
      [editorId]: { ...(prev[editorId] ?? {}), [key]: value },
    }));
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Header */}
      <div className="px-4 py-3 border-b border-ol-border-l1 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <PackageIcon size={16} className="text-ol-text-highlight" />
          <div>
            <h2 className="text-ol-heading-sm text-ol-text-default m-0">{t('hub.title')}</h2>
            <p className="text-ol-body-xs text-ol-text-tertiary m-0">{t('hub.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl<HubViewTab>
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'library', label: t('hub.tabLibrary', { count: hubItems.length }), icon: <PackageIcon size={12} /> },
              { value: 'workshops', label: t('hub.tabWorkshops', { count: customEditors.length }), icon: <WorkflowIcon size={12} /> },
            ]}
          />
          <IconButton
            size="xs"
            variant="ghost"
            aria-label="Refresh"
            loading={Boolean(pendingOps['hub.refresh'] || pendingOps['editors.refresh'])}
            onClick={() => {
              onRefreshHub();
              onRefreshEditors();
            }}
          >
            <RefreshIcon />
          </IconButton>
        </div>
      </div>

      {tab === 'library' ? (
        <div style={{ scrollbarGutter: 'stable' }} className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 max-w-[320px]">
                <Input
                  size="sm"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search personal library..."
                  leadIcon={<SearchIcon size={13} />}
                />
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {(['all', 'asset', 'entity-template', 'editor-pipeline', 'script'] as const).map((k) => (
                  <Button
                    key={k}
                    size="xs"
                    variant={kindFilter === k ? 'invert' : 'ghost'}
                    onClick={() => setKindFilter(k)}
                  >
                    {k === 'all' ? 'All' : k}
                  </Button>
                ))}
              </div>
            </div>

            {selectedEntity && (
              <Button
                size="xs"
                variant="outline"
                disabled={!connected}
                loading={Boolean(pendingOps[`hub.save:${selectedEntity.id}`])}
                leadIcon={<PlusIcon size={12} />}
                onClick={onSaveSelectedEntity}
              >
                Save “{selectedEntity.name}” to Hub
              </Button>
            )}
          </div>

          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<PackageIcon />}
              title="Your Personal Hub is empty"
              description="Save assets, entities, scripts, or custom editors from any project to reuse across games or let AI Agents discover them via hub_search."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredItems.map((item) => {
                const thumbUrl = item.blobRef ? resolveHubBlobUrl(item.blobRef) : null;
                return (
                  <div
                    key={item.id}
                    className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/60 p-3 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-2">
                      {thumbUrl && item.assetKind === 'image' && (
                        <img
                          src={thumbUrl}
                          alt={item.name}
                          className="w-full h-28 object-cover rounded-ol-8 border border-ol-border-l1 bg-ol-bg-canvas"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-ol-body-sm font-semibold text-ol-text-default truncate">{item.name}</div>
                          <div className="text-ol-body-sm text-ol-text-tertiary truncate">
                            From {item.sourceProjectName || 'local project'}
                          </div>
                        </div>
                        <Badge tone="neutral" size="sm">
                          {item.kind}
                        </Badge>
                      </div>
                      {item.description && (
                        <p className="text-ol-body-xs text-ol-text-secondary line-clamp-2 m-0">{item.description}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-ol-border-l1">
                      <Button
                        size="xs"
                        variant="invert"
                        disabled={!connected}
                        loading={Boolean(pendingOps[`hub.install:${item.id}`])}
                        onClick={() => onInstallHubItem(item.id)}
                      >
                        {t('hub.install')}
                      </Button>
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label="Remove from Hub"
                        loading={Boolean(pendingOps[`hub.delete:${item.id}`])}
                        onClick={() => onDeleteHubItem(item.id)}
                        className="hover:text-ol-status-danger"
                      >
                        <TrashIcon />
                      </IconButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[240px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-ol-border-l1">
          {/* Left: Custom Editor List */}
          <div style={{ scrollbarGutter: 'stable' }} className="p-3 space-y-2 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ol-body-xs font-semibold text-ol-text-secondary">Custom Editors</span>
              <Button
                size="xs"
                variant="subtle"
                loading={Boolean(pendingOps['editors.createSample'])}
                leadIcon={<PlusIcon size={11} />}
                onClick={onCreateSampleEditor}
              >
                Sample
              </Button>
            </div>

            {customEditors.length === 0 ? (
              <EmptyState
                icon={<WorkflowIcon />}
                title="No custom editors"
                description="Create a sample typed-IO pipeline or ask Director to author one in editors/*.editor.json."
              />
            ) : (
              <div className="space-y-1">
                {customEditors.map((ed) => {
                  const selected = activeEditor?.id === ed.id;
                  return (
                    <button
                      key={ed.id}
                      type="button"
                      onClick={() => setSelectedEditorId(ed.id)}
                      className={cn(
                        'w-full text-left px-2.5 py-2 rounded-ol-8 border transition-colors cursor-pointer',
                        selected
                          ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-default'
                          : 'bg-ol-bg-overlay/40 border-transparent text-ol-text-secondary hover:bg-ol-bg-overlay-hover',
                      )}
                    >
                      <div className="text-ol-body-sm font-medium truncate">{ed.name}</div>
                      <div className="text-ol-body-sm text-ol-text-tertiary">
                        {ed.nodes.length} nodes · {ed.exposedInputs.length} inputs
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-ol-border-l1 space-y-1">
              <div className="text-ol-body-sm font-medium text-ol-text-tertiary">
                Registered Capabilities ({editorCapabilities.length})
              </div>
              {editorCapabilities.map((cap) => (
                <div key={cap.id} className="flex items-center justify-between gap-1 text-ol-body-sm text-ol-text-secondary">
                  <span className="truncate font-mono">{cap.id}</span>
                  <Badge tone={cap.trusted ? 'success' : 'warning'} size="sm">
                    {cap.executor}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Active Custom Editor Surface & Node Run Review */}
          <div style={{ scrollbarGutter: 'stable' }} className="p-4 space-y-4 overflow-y-auto">
            {activeEditor ? (
              <>
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/50 p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-ol-heading-sm text-ol-text-default m-0">{activeEditor.name}</h3>
                      <p className="text-ol-body-xs text-ol-text-secondary m-0 mt-0.5">{activeEditor.description}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ai"
                      disabled={!connected}
                      loading={Boolean(pendingOps[`editors.run:${activeEditor.id}`])}
                      leadIcon={<PlayIcon size={12} />}
                      onClick={() => onRunEditor(activeEditor.id, activeInputs)}
                    >
                      Run Pipeline
                    </Button>
                  </div>

                  {/* Auto-generated surface form from exposedInputs */}
                  <div className="space-y-2 pt-2 border-t border-ol-border-l1">
                    {activeEditor.exposedInputs.map((inp) => {
                      const val = activeInputs[inp.key];
                      if (inp.type === 'boolean') {
                        return (
                          <PropertyRow key={inp.key} label={inp.label}>
                            <Switch
                              checked={Boolean(val)}
                              onCheckedChange={(v) => updateEditorInput(activeEditor.id, inp.key, v)}
                            />
                          </PropertyRow>
                        );
                      }
                      if (inp.type === 'number') {
                        return (
                          <PropertyRow key={inp.key} label={inp.label}>
                            <NumberScrubInput
                              value={Number(val ?? 0)}
                              onChange={(v) => updateEditorInput(activeEditor.id, inp.key, v)}
                            />
                          </PropertyRow>
                        );
                      }
                      return (
                        <PropertyRow key={inp.key} label={inp.label}>
                          <Input
                            size="sm"
                            value={String(val ?? '')}
                            placeholder={inp.placeholder}
                            onChange={(e) => updateEditorInput(activeEditor.id, inp.key, e.target.value)}
                          />
                        </PropertyRow>
                      );
                    })}
                  </div>
                </div>

                {/* Recent Runs & Manual Gate Review */}
                <div className="space-y-2">
                  <div className="text-ol-body-xs font-semibold text-ol-text-secondary">
                    Pipeline Runs &amp; Node Review ({editorRuns.length})
                  </div>
                  {editorRuns.length === 0 ? (
                    <div className="text-ol-body-xs text-ol-text-tertiary">
                      Run this pipeline to inspect each node’s outputs, cache hits, and manual review gates.
                    </div>
                  ) : (
                    editorRuns.slice(0, 6).map((run) => (
                      <div
                        key={run.runId}
                        className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/40 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-ol-body-xs font-semibold text-ol-text-default">
                            {run.editorName} <span className="font-mono text-ol-text-tertiary">#{run.runId.slice(-6)}</span>
                          </span>
                          <Badge
                            tone={
                              run.status === 'completed'
                                ? 'success'
                                : run.status === 'waiting_review'
                                  ? 'ai'
                                  : run.status === 'failed' || run.status === 'rejected'
                                    ? 'danger'
                                    : 'neutral'
                            }
                            size="sm"
                          >
                            {run.status}
                          </Badge>
                        </div>

                        <div className="space-y-1.5">
                          {run.nodes.map((node) => (
                            <div
                              key={node.nodeId}
                              className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-float/70 px-2.5 py-1.5 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-ol-body-xs">
                                <span className="font-medium text-ol-text-default">{node.label}</span>
                                <div className="flex items-center gap-1.5">
                                  {typeof node.durationMs === 'number' && (
                                    <span className="font-mono text-ol-body-xs text-ol-text-tertiary">
                                      {node.durationMs}ms
                                    </span>
                                  )}
                                  <Badge
                                    tone={
                                      node.status === 'completed' || node.status === 'cached'
                                        ? 'success'
                                        : node.status === 'waiting_review'
                                          ? 'ai'
                                          : node.status === 'failed'
                                            ? 'danger'
                                            : 'neutral'
                                    }
                                    size="sm"
                                  >
                                    {node.status}
                                  </Badge>
                                </div>
                              </div>
                              {node.outputs && (
                                <pre className="text-ol-body-xs font-mono text-ol-text-secondary bg-ol-bg-overlay rounded-ol-6 p-1.5 overflow-x-auto m-0">
                                  {JSON.stringify(node.outputs, null, 2)}
                                </pre>
                              )}
                              {node.status === 'waiting_review' && (
                                <div className="flex items-center justify-end gap-1.5 pt-1">
                                  <Button
                                    size="xs"
                                    variant="dangerSubtle"
                                    loading={Boolean(pendingOps[`editors.resume:${run.runId}`])}
                                    leadIcon={<CloseIcon size={11} />}
                                    onClick={() => onResumeRun(run.runId, false)}
                                  >
                                    Reject
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="invert"
                                    loading={Boolean(pendingOps[`editors.resume:${run.runId}`])}
                                    leadIcon={<CheckCircleIcon size={11} />}
                                    onClick={() => onResumeRun(run.runId, true)}
                                  >
                                    Approve &amp; Continue
                                  </Button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <EmptyState
                icon={<WorkflowIcon />}
                title="Select or create a Custom Editor"
                description="Package repeatable multi-step AI + tool pipelines into a clean creator UI."
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
});
